import type { SocialSecurityCard } from '../../../shared/types/common'
import type * as JSZipNS from 'jszip'
import { getPhoto, savePhoto } from './photoStorage'
import { buildDispImgWorkbook, measureImage, stripDataUrl, type DispImgPhoto } from './dispimgXlsx'
import { toLocalDateString } from '../../../shared/utils/formatHelper'

/** 按需加载 xlsx 与 jszip（切页不加载大库，导出/导入时才加载） */
async function loadLibs(): Promise<{ XLSX: typeof import('xlsx'); JSZip: typeof import('jszip') }> {
  const [XLSX, jszip] = await Promise.all([import('xlsx'), import('jszip')])
  // jszip 为 CJS export= 模块，esbuild interop 下 default 即模块本体
  return { XLSX: XLSX, JSZip: jszip.default as typeof import('jszip') }
}

/**
 * 从xlsx文件中提取DISPIMG图片映射
 * 解析cellimages.xml和cellimages.xml.rels建立 DISPIMG_ID -> 图片base64 的映射
 */
async function extractImagesFromXlsx(buf: ArrayBuffer): Promise<Map<string, string>> {
  const JSZip = (await import('jszip')).default
  const result = new Map<string, string>() // DISPIMG_ID -> base64
  try {
    const zip = await JSZip.loadAsync(buf)
    // 读取 cellimages.xml
    const cellImagesXml = await zip.file('xl/cellimages.xml')?.async('string')
    if (!cellImagesXml) return result

    // 解析 name -> rId 映射
    const nameToRid = new Map<string, string>()
    const blockRegex = /<etc:cellImage>([\s\S]*?)<\/etc:cellImage>/g
    let blockMatch: RegExpExecArray | null
    while ((blockMatch = blockRegex.exec(cellImagesXml)) !== null) {
      const block = blockMatch[1]
      const nameMatch = /name="(ID_[^"]+)"/.exec(block)
      const embedMatch = /r:embed="(rId\d+)"/.exec(block)
      if (nameMatch && embedMatch) {
        nameToRid.set(nameMatch[1], embedMatch[1])
      }
    }

    // 读取 cellimages.xml.rels
    const relsXml = await zip.file('xl/_rels/cellimages.xml.rels')?.async('string')
    if (!relsXml) return result

    // 解析 rId -> media文件路径 映射
    const ridToMedia = new Map<string, string>()
    const relRegex = /<Relationship[^>]*Id="(rId\d+)"[^>]*Target="([^"]+)"/g
    let relMatch: RegExpExecArray | null
    while ((relMatch = relRegex.exec(relsXml)) !== null) {
      ridToMedia.set(relMatch[1], relMatch[2])
    }

    // 提取每张图片
    for (const [dispId, rId] of nameToRid) {
      const mediaPath = ridToMedia.get(rId)
      if (!mediaPath) continue
      const fullPath = 'xl/' + mediaPath
      const imgFile = zip.file(fullPath)
      if (!imgFile) continue
      const imgBase64 = await imgFile.async('base64')
      // 确定MIME类型
      const ext = mediaPath.split('.').pop()?.toLowerCase() || 'jpeg'
      const mime = ext === 'png' ? 'image/png' : 'image/jpeg'
      result.set(dispId, 'data:' + mime + ';base64,' + imgBase64)
    }
  } catch (e) {
    console.error('extractImagesFromXlsx error:', e)
  }
  return result
}

/** 从DISPIMG公式中提取ID，如 =DISPIMG("ID_XXX",1) -> ID_XXX */
function extractDispId(cellValue: string): string | null {
  if (!cellValue || !cellValue.includes('DISPIMG')) return null
  const match = /DISPIMG\(["']?(ID_[^"',)]+)/.exec(cellValue)
  return match ? match[1] : null
}

/** 解析表格行 → 社保卡数据（表头自动检测，兼容标题行），并返回与卡片一一对应的照片单元格原始值 */
function buildCardsFromRows(data: unknown[][], photoCol: string): { cards: SocialSecurityCard[]; photoCells: string[] } {
  if (data.length < 2) return { cards: [], photoCells: [] }

  let headerRowIndex = 0
  if (String((data[0] as unknown[])[0] || '').trim() !== '序号') {
    for (let i = 0; i < Math.min(data.length, 3); i++) {
      if (String((data[i] as unknown[])[0] || '').trim() === '序号') {
        headerRowIndex = i
        break
      }
    }
  }

  const headers = (data[headerRowIndex] as unknown[]).map(function(h) { return String(h).trim() })
  const colMap: Record<string, number> = {}
  headers.forEach(function(h, i) { if (h) colMap[h] = i })

  const cards: SocialSecurityCard[] = []
  const photoCells: string[] = []
  for (let i = headerRowIndex + 1; i < data.length; i++) {
    const row = data[i] as unknown[]
    if (!row || !row.length) continue
    const seq = parseInt(String(row[colMap.seq || 0] || i - headerRowIndex)) || (i - headerRowIndex)
    const photoCellValue = String(row[colMap[photoCol] || 6] || '')
    const dispId = extractDispId(photoCellValue)
    const hasPhoto = !!dispId || photoCellValue.length > 100 || /\.(jpg|jpeg|png)$/i.test(photoCellValue)

    const card: SocialSecurityCard = {
      seq: seq,
      studentName: String(row[colMap.studentName || 1] || ''),
      gender: String(row[colMap.gender || 2] || ''),
      ethnicity: String(row[colMap.ethnicity || 3] || ''),
      idNumber: String(row[colMap.idNumber || 4] || ''),
      gradeClass: String(row[colMap.gradeClass || 5] || ''),
      hasPhoto: hasPhoto,
      account: String(row[colMap.account || 7] || ''),
      bank: String(row[colMap.bank || 8] || ''),
      bankBranch: String(row[colMap.bankBranch || 9] || ''),
      bankCode: String(row[colMap.bankCode || 10] || ''),
      remark: String(row[colMap.remark || 11] || '')
    }
    if (card.studentName || card.idNumber) {
      cards.push(card)
      photoCells.push(photoCellValue)
    }
  }
  return { cards: cards, photoCells: photoCells }
}

/**
 * 导出社保卡信息 — ZIP 压缩包（社保卡信息.xlsx + 社保卡照片/ 文件夹）
 * SheetJS 社区版无法向 xlsx 写入内嵌图片，故照片以真实图片文件一并打包，保证照片不丢失
 */
export async function exportCardsExcel(cards: SocialSecurityCard[]): Promise<void> {
  if (cards.length === 0) return
  const { XLSX, JSZip } = await loadLibs()

  const headers = ['序号', '学生姓名', '性别', '民族', '学籍号', '所在年级班级', '照片文件名', '收款人账户', '收款人银行', '开户行名称', '开户行行号', '备注']
  const rows: (string | number)[][] = cards.map(function(c) {
    return [
      c.seq, c.studentName, c.gender, c.ethnicity,
      c.idNumber, c.gradeClass,
      c['hasPhoto'] ? (c.seq + '_' + (c.studentName || '') + '.jpg') : '',
      c.account, c.bank, c.bankBranch, c.bankCode, c.remark
    ]
  })

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
  ws['!cols'] = [
    { wch: 6 }, { wch: 12 }, { wch: 4 }, { wch: 8 }, { wch: 20 },
    { wch: 14 }, { wch: 24 }, { wch: 20 }, { wch: 16 }, { wch: 36 },
    { wch: 14 }, { wch: 20 }
  ]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '社保卡信息')
  const xlsxBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer

  const zip = new JSZip()
  zip.file('社保卡信息.xlsx', xlsxBuf)
  const photoFolder = zip.folder('社保卡照片')

  let photoCount = 0
  if (photoFolder) {
    for (const c of cards) {
      if (!c['hasPhoto']) continue
      const photo = await getPhoto(c.seq)
      if (!photo) continue
      const comma = photo.indexOf(',')
      const meta = comma > 0 ? photo.slice(0, comma) : ''
      const b64 = comma > 0 ? photo.slice(comma + 1) : photo
      const ext = /png/i.test(meta) ? 'png' : 'jpg'
      photoFolder.file((c.seq + '_' + (c.studentName || '') + '.' + ext), b64, { base64: true })
      photoCount++
    }
  }

  const blob = await zip.generateAsync({ type: 'blob' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = '社保卡信息_' + toLocalDateString() + '.zip'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(function() { URL.revokeObjectURL(url) }, 1000)
}

/**
 * 导出社保卡信息 — 单个 Excel（照片用 WPS 的 DISPIMG 嵌入单元格）
 * 返回实际嵌入的照片张数。Excel（微软）打开会显示 #NAME?，需用 WPS 查看/打印。
 */
export async function exportCardsEmbeddedExcel(cards: SocialSecurityCard[]): Promise<number> {
  if (cards.length === 0) return 0

  const headers = ['序号', '学生姓名', '性别', '民族', '学籍号', '所在年级班级', '社保卡照片', '收款人账户', '收款人银行', '开户行名称', '开户行行号', '备注']
  const rows = cards.map(function(c) {
    return [
      c.seq, c.studentName, c.gender, c.ethnicity,
      c.idNumber, c.gradeClass,
      '', // 照片列由 DISPIMG 公式填充
      c.account, c.bank, c.bankBranch, c.bankCode, c.remark
    ] as (string | number | null)[]
  })

  const photos: (DispImgPhoto | null)[] = []
  let photoCount = 0
  for (const c of cards) {
    if (!c['hasPhoto']) { photos.push(null); continue }
    const raw = await getPhoto(c.seq)
    if (!raw) { photos.push(null); continue }
    const mimeMatch = /^data:([^;,]+)/.exec(raw)
    const dim = await measureImage(raw)
    photos.push({
      base64: stripDataUrl(raw),
      mime: mimeMatch ? mimeMatch[1] : 'image/jpeg',
      widthPx: dim.widthPx,
      heightPx: dim.heightPx,
      desc: c.studentName || ('序号' + c.seq)
    })
    photoCount++
  }

  const buf = await buildDispImgWorkbook({
    sheetName: '社保卡信息',
    headers: headers,
    rows: rows,
    photoColIndex: 6,
    photos: photos,
    colWidths: [6, 12, 4, 8, 20, 14, 18, 20, 16, 36, 14, 20],
    rowHeightPt: 80
  })

  const blob = new Blob([buf as unknown as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = '社保卡信息_嵌入照片_' + toLocalDateString() + '.xlsx'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(function() { URL.revokeObjectURL(url) }, 1000)
  return photoCount
}

/**
 * 批量导入社保卡数据
 * 支持：①ZIP压缩包（社保卡信息.xlsx + 社保卡照片/文件夹，照片自动恢复至IndexedDB）
 *      ②.xlsx/.xls（自动提取DISPIMG内嵌照片，兼容WPS导出的社保卡表）
 */
export async function importCardsExcel(file: File): Promise<SocialSecurityCard[]> {
  const { XLSX, JSZip } = await loadLibs()
  const buf = await file.arrayBuffer()
  const isZip = file.name.toLowerCase().endsWith('.zip') ||
    file.type === 'application/zip' || file.type === 'application/x-zip-compressed'

  // ===== ZIP：xlsx + 照片文件夹 =====
  if (isZip) {
    const zip = await JSZip.loadAsync(buf)
    const xlsxPath = Object.keys(zip.files).find(function(p) {
      return /\.xlsx$/i.test(p) && !zip.files[p].dir
    })
    if (!xlsxPath) return []

    const wb = XLSX.read(await zip.file(xlsxPath)!.async('arraybuffer'), { type: 'array' })
    const ws = wb.Sheets[wb.SheetNames[0]]
    const data: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
    const { cards } = buildCardsFromRows(data, '照片文件名')

    // 恢复照片：文件名格式 "序号_姓名.jpg"
    const photoEntries: { entry: JSZipNS.JSZipObject; seq: number; mime: string }[] = []
    zip.forEach(function(path, entry) {
      if (entry.dir) return
      const name = path.split('/').pop() || ''
      const match = /^(\d+)_/.exec(name)
      if (!match) return
      const seq = parseInt(match[1])
      if (!seq) return
      const ext = (name.split('.').pop() || 'jpg').toLowerCase()
      const mime = ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : 'image/jpeg'
      photoEntries.push({ entry: entry, seq: seq, mime: mime })
    })

    const photoSavePromises = photoEntries.map(async function(pe) {
      const b64 = await pe.entry.async('base64')
      await savePhoto(pe.seq, 'data:' + pe.mime + ';base64,' + b64)
    })
    await Promise.all(photoSavePromises)

    // 同步hasPhoto标记
    const photoSeqs = new Set(photoEntries.map(function(pe) { return pe.seq }))
    cards.forEach(function(c) { if (photoSeqs.has(c.seq)) c['hasPhoto'] = true })
    return cards
  }

  // ===== 普通Excel：DISPIMG内嵌照片 =====
  const wb = XLSX.read(buf, { type: 'array' })
  const ws = wb.Sheets[wb.SheetNames[0]]
  const data: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
  const { cards, photoCells } = buildCardsFromRows(data, '社保卡照片')

  const imageMap = await extractImagesFromXlsx(buf)
  const photoSavePromises: Promise<void>[] = []
  for (let i = 0; i < cards.length; i++) {
    const card = cards[i]
    if (!card['hasPhoto']) continue
    const photoCellValue = photoCells[i] || ''
    const dispId = extractDispId(photoCellValue)
    if (dispId && imageMap.has(dispId)) {
      photoSavePromises.push(savePhoto(card.seq, imageMap.get(dispId)!))
    } else if (photoCellValue.startsWith('data:')) {
      photoSavePromises.push(savePhoto(card.seq, photoCellValue))
    }
  }
  await Promise.all(photoSavePromises)
  return cards
}
