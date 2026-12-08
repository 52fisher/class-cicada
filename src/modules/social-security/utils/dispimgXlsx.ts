/**
 * WPS「嵌入单元格」图片（DISPIMG）导出
 *
 * 原理（对照 WPS 保存出来的 xlsx 源码）：
 *  1. 图片本体放在 xl/media/ 下，正常图片部件；
 *  2. 新增 xl/cellimages.xml（根节点 etc:cellImages），每个 <etc:cellImage> 里是一个
 *     xdr:pic，其中 <xdr:cNvPr name="ID_xxxx"> 的 name 就是 DISPIMG 用的图片 ID；
 *  3. xl/_rels/cellimages.xml.rels 把 rIdN 指向 media 图片；
 *  4. xl/_rels/workbook.xml.rels 里加一条
 *     Type="http://www.wps.cn/officeDocument/2020/cellImage" Target="cellimages.xml" 的关系；
 *  5. [Content_Types].xml 里给 cellimages.xml 加 Override
 *     ContentType="application/vnd.wps-officedocument.cellimage+xml"；
 *  6. 单元格写成 <c r="E2" t="str"><f>_xlfn.DISPIMG("ID_xxxx",1)</f><v>=DISPIMG("ID_xxxx",1)</v></c>。
 *
 * SheetJS 社区版不支持写图片，所以先用 SheetJS 生成普通工作簿，再用 JSZip 做上述补丁。
 * 注意：DISPIMG 是 WPS 私有函数，Microsoft Excel 打开会显示 #NAME?（导出时需在界面上说明）。
 */

export interface DispImgPhoto {
  /** 图片二进制（不含 data: 前缀的 base64） */
  base64: string
  /** image/jpeg、image/png … */
  mime: string
  /** 图片原始像素尺寸（用于 a:ext，WPS 会按单元格再缩放） */
  widthPx: number
  heightPx: number
  /** 图片描述（一般填学生姓名，便于在 WPS「图片」面板里辨认） */
  desc?: string
}

export interface DispImgWorkbookOptions {
  sheetName: string
  headers: string[]
  /** 数据行；照片列的单元格请留空，由 photos 对应的位置写入 DISPIMG 公式 */
  rows: (string | number | null)[][]
  /** 照片列下标（0 基） */
  photoColIndex: number
  /** 与 rows 等长；null 表示该行没有照片 */
  photos: (DispImgPhoto | null)[]
  colWidths: number[]
  /** 数据行行高（磅） */
  rowHeightPt?: number
}

const EMU_PER_PX = 9525

const CELL_IMAGES_NS =
  'xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:etc="http://www.wps.cn/officeDocument/2017/etCustomData"'

function escapeXml(s: string): string {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 生成 WPS 格式的图片 ID：ID_ + 32 位大写十六进制 */
export function newDispImgId(): string {
  let s = ''
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16)
  return 'ID_' + s.toUpperCase()
}

/** 去掉 data:image/xxx;base64, 前缀 */
export function stripDataUrl(v: string): string {
  const i = String(v || '').indexOf(',')
  return i >= 0 ? String(v).slice(i + 1) : String(v || '')
}

function mimeFromDataUrl(v: string): string {
  const m = /^data:([^;,]+)/i.exec(String(v || ''))
  return m ? m[1].toLowerCase() : 'image/jpeg'
}

function extOf(mime: string): string {
  if (mime.indexOf('png') >= 0) return 'png'
  if (mime.indexOf('gif') >= 0) return 'gif'
  if (mime.indexOf('webp') >= 0) return 'webp'
  if (mime.indexOf('bmp') >= 0) return 'bmp'
  return 'jpeg'
}

/** base64 → Uint8Array（浏览器/Node 通用） */
function base64ToBytes(b64: string): Uint8Array {
  const clean = stripDataUrl(b64)
  const g = globalThis as unknown as { atob?: (s: string) => string; Buffer?: { from(s: string, e: string): Uint8Array } }
  if (typeof g.atob === 'function') {
    const bin = g.atob(clean)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  }
  if (g.Buffer) return g.Buffer.from(clean, 'base64')
  throw new Error('当前环境不支持 base64 解码')
}

/**
 * 生成「照片嵌入单元格」的 xlsx（Uint8Array）
 */
export async function buildDispImgWorkbook(opts: DispImgWorkbookOptions): Promise<Uint8Array> {
  const [{ default: JSZip }, XLSX] = await Promise.all([import('jszip'), import('xlsx')])

  const headers = opts.headers
  const rows = opts.rows
  const photoCol = opts.photoColIndex
  const rowHeightPt = opts.rowHeightPt || 78

  // 1) 用 SheetJS 建普通表：照片列先放占位文字
  const body: (string | number)[][] = rows.map(function(r, ri) {
    const copy = r.slice()
    copy[photoCol] = opts.photos[ri] ? '〔照片〕' : ''
    return copy.map(function(v) { return v == null ? '' : v })
  })
  const aoa: (string | number)[][] = [headers as (string | number)[]].concat(body)
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = opts.colWidths.map(function(w) { return { wch: w } })
  ws['!rows'] = aoa.map(function(_, i) { return i === 0 ? { hpt: 26 } : { hpt: rowHeightPt } })

  // 2) 把照片列的单元格换成 DISPIMG 公式（保留原有样式索引，居中）
  const ids: string[] = []
  for (let i = 0; i < rows.length; i++) {
    const photo = opts.photos[i]
    if (!photo) continue
    const r = i + 1
    const addr = XLSX.utils.encode_cell({ r: r, c: photoCol })
    const id = newDispImgId()
    ids.push(id)
    const prev = ws[addr] as { s?: number } | undefined
    const cell = { t: 'str', f: '_xlfn.DISPIMG("' + id + '",1)', v: '=DISPIMG("' + id + '",1)', s: prev && prev.s } as unknown as import('xlsx').CellObject
    ws[addr] = cell
  }

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, opts.sheetName || '社保卡信息')
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer

  // 3) JSZip 补 WPS 私有部件
  const zip = await JSZip.loadAsync(buf)

  // 3.1 图片与 cellimages 映射
  const usedPhotos: { rid: string; mediaPath: string; photo: DispImgPhoto; id: string; idx: number; ext: string }[] = []
  let k = 0
  for (let i = 0; i < rows.length; i++) {
    const photo = opts.photos[i]
    if (!photo) continue
    const ext = extOf(photo.mime || mimeFromDataUrl(photo.base64))
    usedPhotos.push({
      rid: 'rId' + (k + 1),
      mediaPath: 'media/image' + (k + 1) + '.' + ext,
      photo: photo,
      id: ids[k],
      idx: k,
      ext: ext
    })
    k++
  }

  // 写入 media
  for (const p of usedPhotos) {
    zip.file('xl/' + p.mediaPath, base64ToBytes(p.photo.base64))
  }

  // 3.2 cellimages.xml
  const pics = usedPhotos.map(function(p) {
    const cx = Math.round((p.photo.widthPx || 600) * EMU_PER_PX)
    const cy = Math.round((p.photo.heightPx || 780) * EMU_PER_PX)
    return '<etc:cellImage><xdr:pic><xdr:nvPicPr>' +
      '<xdr:cNvPr id="' + (p.idx + 2) + '" name="' + p.id + '" descr="' + escapeXml(p.photo.desc || '') + '"/>' +
      '<xdr:cNvPicPr/></xdr:nvPicPr>' +
      '<xdr:blipFill><a:blip r:embed="' + p.rid + '"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>' +
      '<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>' +
      '</xdr:pic></etc:cellImage>'
  }).join('')

  zip.file('xl/cellimages.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
    '<etc:cellImages ' + CELL_IMAGES_NS + '>' + pics + '</etc:cellImages>')

  zip.file('xl/_rels/cellimages.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    usedPhotos.map(function(p) {
      return '<Relationship Id="' + p.rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="' + p.mediaPath + '"/>'
    }).join('') +
    '</Relationships>')

  // 3.3 [Content_Types].xml
  let ct = await zip.file('[Content_Types].xml')!.async('string')
  if (ct.indexOf('/xl/cellimages.xml') < 0) {
    ct = ct.replace('</Types>',
      '<Override PartName="/xl/cellimages.xml" ContentType="application/vnd.wps-officedocument.cellimage+xml"/></Types>')
  }
  for (const p of usedPhotos) {
    const re = new RegExp('Extension="' + p.ext + '"', 'i')
    if (!re.test(ct)) {
      const type = p.ext === 'jpeg' ? 'image/jpeg' : 'image/' + p.ext
      ct = ct.replace('</Types>', '<Default Extension="' + p.ext + '" ContentType="' + type + '"/></Types>')
    }
  }
  zip.file('[Content_Types].xml', ct)

  // 3.4 workbook.xml.rels 增加 cellImage 关系
  let wbRels = await zip.file('xl/_rels/workbook.xml.rels')!.async('string')
  if (wbRels.indexOf('/cellImage') < 0) {
    const used = (wbRels.match(/Id="rId(\d+)"/g) || []).map(function(s) { return parseInt(s.replace(/\D/g, '')) })
    const nextId = (used.length ? Math.max.apply(null, used) : 0) + 1
    wbRels = wbRels.replace('</Relationships>',
      '<Relationship Id="rId' + nextId + '" Type="http://www.wps.cn/officeDocument/2020/cellImage" Target="cellimages.xml"/></Relationships>')
    zip.file('xl/_rels/workbook.xml.rels', wbRels)
  }

  // 3.5 兜底：确保 sheet 里的 DISPIMG 公式用 &quot; 转义（部分 WPS 版本对此敏感）
  const sheetPath = 'xl/worksheets/sheet1.xml'
  const sheetFile = zip.file(sheetPath)
  if (sheetFile) {
    let sheet = await sheetFile.async('string')
    sheet = sheet.replace(/<f>(_xlfn\.DISPIMG\()"([^"]+)"(,1\))<\/f>/g, '<f>$1&quot;$2&quot;$3</f>')
    zip.file(sheetPath, sheet)
  }

  return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

/** 读取 dataURL 图片的像素尺寸（浏览器端；失败时退回社保卡照片的常见比例 5:7） */
export function measureImage(dataUrl: string): Promise<{ widthPx: number; heightPx: number }> {
  return new Promise(function(resolve) {
    if (typeof Image === 'undefined') { resolve({ widthPx: 600, heightPx: 780 }); return }
    const img = new Image()
    img.onload = function() { resolve({ widthPx: img.naturalWidth || 600, heightPx: img.naturalHeight || 780 }) }
    img.onerror = function() { resolve({ widthPx: 600, heightPx: 780 }) }
    img.src = dataUrl
  })
}