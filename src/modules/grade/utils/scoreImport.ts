/**
 * 成绩导入解析器（支持两种来源）
 *
 * 1) 「在线阅卷系统」导出的成绩榜（多 sheet、两行表头）：
 *    - 通常含「总分」sheet（第 1 行学科名跨多列，第 2 行为「得分/班级排名/年级排名」子列）
 *      + 各单科 sheet（得分/班级排名/年级排名）
 *    - 学籍号列常为空，只能按「姓名 + 班级」匹配
 *    - 每个 sheet 末行是「班级在学校排名」统计行，需要剔除
 * 2) 「标准导入模板」（单行表头）：
 *    序号 | 姓名 | 学籍号 | 语文 | 数学 | 英语 | 道德与法治 | 历史 | 物理 | 生物 | 地理
 *
 * 学科名称统一经 subjectAlias.normalizeSubjectName 归一（道法/政治/思想品德 => 道德与法治）。
 */
import { normalizeSubjectName } from './subjectAlias'

/** 解析出的单行成绩（已归一到系统标准学科名） */
export interface ImportedScoreRow {
  name: string
  /** 学籍号（榜单里可能为空） */
  idNumber: string
  /** 班级原始文本（如 "07" / "7班"） */
  classNo: string
  scores: Record<string, number>
}

export interface ScoreImportResult {
  source: 'ranklist' | 'template'
  rows: ImportedScoreRow[]
  /** 识别到的学科（标准名） */
  subjects: string[]
  warnings: string[]
}

/** 把单元格转成去空白的文本 */
function cellText(v: unknown): string {
  if (v == null) return ''
  return String(v).replace(/[\s\u3000]+/g, '').trim()
}

/** 把单元格转成分数；缺考/空/非数字返回 null */
function toScore(v: unknown): number | null {
  if (v == null) return null
  if (typeof v === 'number') return isFinite(v) ? v : null
  const s = cellText(v)
  if (!s) return null
  if (/^(缺考|缺|--|-|—|无|未考)$/.test(s)) return null
  const n = parseFloat(s.replace(/[^\d.\-]/g, ''))
  return isNaN(n) ? null : n
}

/** 判断是否统计行（合计/平均/班级排名等） */
function isSummaryRow(name: string): boolean {
  return /班级在学校排名|年级在学校排名|合计|总计|平均|统计|小计/.test(name)
}

/** 在表头行里定位关键列下标 */
interface ColLayout {
  nameCol: number
  idCol: number
  classCol: number
  subjectCols: { subject: string; col: number }[]
}

function layoutOf(headRow: string[], subjectHeaderRow: string[] | null, maxCol: number): ColLayout {
  const layout: ColLayout = { nameCol: -1, idCol: -1, classCol: -1, subjectCols: [] }
  // 非空表头列（用于确定学科列区间）
  const nonEmptyCols: number[] = []
  for (let c = 0; c <= maxCol; c++) {
    if (headRow[c]) nonEmptyCols.push(c)
  }
  for (let i = 0; i < nonEmptyCols.length; i++) {
    const c = nonEmptyCols[i]
    const label = headRow[c]
    if (label === '姓名' || label === '学生姓名') { layout.nameCol = c; continue }
    if (label === '学籍号' || label === '学籍号/身份证号' || label === '身份证号') { layout.idCol = c; continue }
    if (label === '班级' || label === '班级名称') { layout.classCol = c; continue }
    const subject = normalizeSubjectName(label)
    if (subject) {
      // 该学科占列区间 = 本列到下一个非空表头列之前
      const endCol = (i + 1 < nonEmptyCols.length) ? nonEmptyCols[i + 1] - 1 : maxCol
      let scoreCol = c
      if (subjectHeaderRow) {
        for (let k = c; k <= endCol; k++) {
          const sub = cellText(subjectHeaderRow[k])
          if (sub === '得分' || sub === '成绩' || sub === '分数') { scoreCol = k; break }
        }
      }
      layout.subjectCols.push({ subject, col: scoreCol })
    }
  }
  return layout
}

/** 解析一个「阅卷榜单」风格 sheet（两行或单行表头） */
function parseRankSheet(data: unknown[][], maxCol: number): { rows: ImportedScoreRow[]; subjects: string[]; warnings: string[] } {
  // 找表头行：前 8 行内，含「姓名」且含「班级」或「考号」
  let headRow = -1
  for (let i = 0; i < Math.min(8, data.length); i++) {
    const row = (data[i] || []).map(cellText)
    if (row.some(function(t) { return t === '姓名' || t === '学生姓名' }) &&
        row.some(function(t) { return t === '班级' || t === '考号' || t === '学籍号' })) {
      headRow = i
      break
    }
  }
  if (headRow < 0) return { rows: [], subjects: [], warnings: ['未找到表头行'] }

  const headText = (data[headRow] || []).map(cellText)
  const nextRow = data[headRow + 1] || []
  const nextText = nextRow.map(cellText)
  const hasSubHeader = nextText.some(function(t) { return t === '得分' || t === '成绩' || t === '分数' })
  const subHeader = hasSubHeader ? nextText : null
  const layout = layoutOf(headText, subHeader, maxCol)

  if (layout.nameCol < 0) return { rows: [], subjects: [], warnings: ['未找到姓名列'] }

  const subjects: string[] = []
  for (const sc of layout.subjectCols) {
    if (subjects.indexOf(sc.subject) < 0) subjects.push(sc.subject)
  }

  const rows: ImportedScoreRow[] = []
  const warnings: string[] = []
  for (let r = headRow + (hasSubHeader ? 2 : 1); r < data.length; r++) {
    const row = data[r] || []
    const name = cellText(row[layout.nameCol])
    if (!name) continue
    if (isSummaryRow(name)) continue

    const scores: Record<string, number> = {}
    for (const sc of layout.subjectCols) {
      const v = toScore(row[sc.col])
      if (v != null) scores[sc.subject] = v
    }
    if (Object.keys(scores).length === 0) continue

    rows.push({
      name,
      idNumber: layout.idCol >= 0 ? cellText(row[layout.idCol]) : '',
      classNo: layout.classCol >= 0 ? cellText(row[layout.classCol]) : '',
      scores
    })
  }
  return { rows, subjects, warnings }
}

/** 解析一个「标准模板」风格 sheet（单行表头：序号 姓名 学籍号 学科...） */
function parseTemplateSheet(data: unknown[][], maxCol: number): { rows: ImportedScoreRow[]; subjects: string[]; warnings: string[] } {
  let headRow = -1
  for (let i = 0; i < Math.min(8, data.length); i++) {
    const row = (data[i] || []).map(cellText)
    if (row.some(function(t) { return t === '姓名' || t === '学生姓名' }) &&
        row.some(function(t) { return normalizeSubjectName(t) != null }) &&
        !row.some(function(t) { return t === '得分' })) {
      headRow = i
      break
    }
  }
  if (headRow < 0) return { rows: [], subjects: [], warnings: ['未识别到表头（需包含 姓名 与至少一个学科列）'] }

  const headText = (data[headRow] || []).map(cellText)
  const layout = layoutOf(headText, null, maxCol)
  if (layout.nameCol < 0) return { rows: [], subjects: [], warnings: ['未找到姓名列'] }

  const subjects: string[] = []
  for (const sc of layout.subjectCols) {
    if (subjects.indexOf(sc.subject) < 0) subjects.push(sc.subject)
  }

  const rows: ImportedScoreRow[] = []
  const warnings: string[] = []
  for (let r = headRow + 1; r < data.length; r++) {
    const row = data[r] || []
    const name = cellText(row[layout.nameCol])
    if (!name || isSummaryRow(name)) continue
    const scores: Record<string, number> = {}
    for (const sc of layout.subjectCols) {
      const v = toScore(row[sc.col])
      if (v != null) scores[sc.subject] = v
    }
    if (Object.keys(scores).length === 0) continue
    rows.push({
      name,
      idNumber: layout.idCol >= 0 ? cellText(row[layout.idCol]) : '',
      classNo: layout.classCol >= 0 ? cellText(row[layout.classCol]) : '',
      scores
    })
  }
  return { rows, subjects, warnings }
}

/** 学生合并键：姓名 + 归一化班级（同一榜单内同名不同班要分开） */
function mergeKey(name: string, classNo: string): string {
  return name + '|' + (classNo || '').replace(/\D/g, '')
}

/**
 * 解析成绩 Excel（自动识别「在线阅卷榜单」或「标准模板」）
 * @param file 用户选择的文件
 * @param examSubjects 本场考试的科目（标准名）；识别到的其他科目会被忽略并提示
 */
export async function parseScoreWorkbook(file: File, examSubjects: string[]): Promise<ScoreImportResult> {
  const XLSX = await import('xlsx')
  const buf = await file.arrayBuffer()
  const wb = XLSX.read(buf, { type: 'array' })

  const sheetNames: string[] = wb.SheetNames.slice()
  const warnings: string[] = []

  // 逐个 sheet 解析成二维数组（raw 保留数字类型）
  const sheets: { name: string; data: unknown[][]; maxCol: number }[] = []
  for (const name of sheetNames) {
    const ws = wb.Sheets[name]
    if (!ws) continue
    const data = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true }) as unknown[][]
    let maxCol = 0
    for (const row of data) {
      const arr = row as unknown[]
      if (arr && arr.length - 1 > maxCol) maxCol = arr.length - 1
    }
    sheets.push({ name, data, maxCol })
  }
  if (sheets.length === 0) return { source: 'template', rows: [], subjects: [], warnings: ['文件为空'] }

  // 识别榜单风格：任一 sheet 同时出现「姓名」「班级/考号」，且存在「得分」子表头
  const isRanklist = sheets.some(function(sh) {
    const texts = sh.data.slice(0, 8).map(function(row) { return (row as unknown[] || []).map(cellText) })
    return texts.some(function(t) { return t.indexOf('姓名') >= 0 && (t.indexOf('班级') >= 0 || t.indexOf('考号') >= 0) })
  })

  let allRows: ImportedScoreRow[] = []
  let source: 'ranklist' | 'template' = 'template'

  if (isRanklist) {
    source = 'ranklist'
    // 总分 sheet 优先，其次其余 sheet 补缺科目
    const ordered = sheets.slice().sort(function(a, b) {
      const aw = a.name.indexOf('总分') >= 0 ? 0 : 1
      const bw = b.name.indexOf('总分') >= 0 ? 0 : 1
      return aw - bw
    })
    const merged = new Map<string, ImportedScoreRow>()
    for (const sh of ordered) {
      const parsed = parseRankSheet(sh.data, sh.maxCol)
      if (parsed.rows.length === 0) continue
      for (const row of parsed.rows) {
        const key = mergeKey(row.name, row.classNo)
        const exist = merged.get(key)
        if (!exist) {
          merged.set(key, { name: row.name, idNumber: row.idNumber || '', classNo: row.classNo, scores: Object.assign({}, row.scores) })
        } else {
          if (!exist.idNumber && row.idNumber) exist.idNumber = row.idNumber
          for (const s of Object.keys(row.scores)) {
            if (exist.scores[s] == null) exist.scores[s] = row.scores[s]
          }
        }
      }
    }
    allRows = Array.from(merged.values())
  } else {
    const parsed = parseTemplateSheet(sheets[0].data, sheets[0].maxCol)
    if (parsed.rows.length === 0) {
      // 回退：逐一尝试所有 sheet（防止首个 sheet 是说明页）
      for (let i = 1; i < sheets.length; i++) {
        const p = parseTemplateSheet(sheets[i].data, sheets[i].maxCol)
        if (p.rows.length > 0) { allRows = p.rows; break }
      }
    } else {
      allRows = parsed.rows
    }
  }

  if (allRows.length === 0) {
    return { source, rows: [], subjects: [], warnings: warnings.concat(['未读取到任何成绩行，请检查文件是否为阅卷系统成绩榜或标准模板']) }
  }

  // 科目过滤：只保留本场考试科目
  const subjectSet = new Set<string>()
  const filtered: ImportedScoreRow[] = []
  const ignoredSubjects = new Set<string>()
  for (const row of allRows) {
    const scores: Record<string, number> = {}
    for (const s of Object.keys(row.scores)) {
      if (examSubjects.length === 0 || examSubjects.indexOf(s) >= 0) {
        scores[s] = row.scores[s]
        subjectSet.add(s)
      } else {
        ignoredSubjects.add(s)
      }
    }
    if (Object.keys(scores).length > 0) {
      filtered.push({ name: row.name, idNumber: row.idNumber, classNo: row.classNo, scores })
    }
  }
  if (ignoredSubjects.size > 0) {
    warnings.push('以下科目不在本场考试科目内，已忽略：' + Array.from(ignoredSubjects).join('、'))
  }

  return { source, rows: filtered, subjects: Array.from(subjectSet), warnings }
}
