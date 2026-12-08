/**
 * 荣誉称号批量导入：解析「姓名 + 荣誉称号」文本并按名单匹配
 *
 * 支持一行一条，姓名与称号之间可用：空格、全角空格、Tab、逗号（, ，）、顿号（、）、
 * 分号（; ；）、冒号（: ：）、竖线（| ｜）。容错处理：
 *  - 行首序号（"1. 张三 优秀学生" / "1 张三 优秀学生"）自动忽略；
 *  - Excel 复制出的引号（"张三"	"优秀学生"）自动去掉；
 *  - 空行、以 # 开头的注释行跳过；
 *  - 同名多张：按名单原有顺序依次分配；
 *  - **名单里没有的姓名（家长、其他颁奖对象、还没加进批次的学生）也照常导入**，
 *    作为新奖状追加；同名多行超出该生已有张数时同样追加新奖状，不丢行。
 */

/** 姓名与称号的分隔符（单个字符即可，用于定位第一个分隔位置） */
const SEP_CHAR = /[\s\u3000,，、;；:：|｜]/

/** 行首序号：1. / 1、 / 1) / 1） / 1 + 空格 */
const LEADING_INDEX = /^\d{1,3}\s*[.、)）]\s+|^\d{1,3}\s+/

/** 去掉首尾空白与引号，内部连续空白压成一个空格 */
function cleanCell(s: string): string {
  return s
    .replace(/^[\s\u3000]+|[\s\u3000]+$/g, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .replace(/[\s\u3000]+/g, ' ')
}

/** 剥掉开头的分隔符（用于称号部分） */
function stripLeadingSep(s: string): string {
  return s.replace(/^[\s\u3000,，、;；:：|｜·•]+/, '')
}

export interface HonorImportRow {
  /** 源文本行号（从 1 开始，便于用户在原文里定位） */
  line: number
  name: string
  honor: string
  /** 解析失败原因；有值时 name/honor 可能不完整 */
  error?: string
}

/** 解析粘贴文本 */
export function parseHonorImportText(text: string): HonorImportRow[] {
  const rows: HonorImportRow[] = []
  const lines = String(text || '').split(/\r\n|\n|\r/)
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/\u3000/g, ' ').trim()
    if (!line) continue
    if (/^#/.test(line)) continue
    // 行首序号（"1. 张三 优秀" / "1 张三 优秀"）
    if (LEADING_INDEX.test(line)) {
      const rest = line.replace(LEADING_INDEX, '').trim()
      if (rest) line = rest
    }
    const at = line.search(SEP_CHAR)
    if (at < 0) {
      rows.push({ line: i + 1, name: cleanCell(line), honor: '', error: '缺少分隔符（姓名与荣誉称号之间要有空格或逗号）' })
      continue
    }
    const name = cleanCell(line.slice(0, at))
    const honor = cleanCell(stripLeadingSep(line.slice(at)))
    if (!name) {
      rows.push({ line: i + 1, name: '', honor, error: '姓名为空' })
      continue
    }
    if (!honor) {
      rows.push({ line: i + 1, name, honor: '', error: '荣誉称号为空' })
      continue
    }
    if (name.length > 12) {
      rows.push({ line: i + 1, name, honor, error: '姓名过长，可能把称号也读进了姓名列' })
      continue
    }
    rows.push({ line: i + 1, name, honor })
  }
  return rows
}

export interface HonorTarget {
  id: string
  recipient: string
}

export interface HonorAssignment {
  itemId?: string
  name: string
  honor: string
  line: number
}

export interface HonorMatchResult {
  /** 名单里有该人：更新已有奖状的荣誉称号 */
  updates: HonorAssignment[]
  /** 名单外（家长/其他/未加入批次的学生）或该生原有张数已用完：新增奖状 */
  creates: HonorAssignment[]
  /** creates 中「名单里完全没有」的姓名（去重，按首次出现顺序），用于提示 */
  newNames: string[]
  parseErrors: HonorImportRow[]
}

/** 按名单匹配：先更新已有奖状，名额外的行生成新奖状 */
export function matchHonorImport(items: HonorTarget[], rows: HonorImportRow[]): HonorMatchResult {
  const byName = new Map<string, string[]>()
  for (let i = 0; i < items.length; i++) {
    const key = String(items[i].recipient || '').trim()
    if (!key) continue
    const list = byName.get(key)
    if (list) list.push(items[i].id)
    else byName.set(key, [items[i].id])
  }

  const updates: HonorAssignment[] = []
  const creates: HonorAssignment[] = []
  const newNames: string[] = []
  const parseErrors: HonorImportRow[] = []
  const seenNew = new Set<string>()

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (r.error) { parseErrors.push(r); continue }
    const queue = byName.get(r.name)
    if (queue && queue.length > 0) {
      const itemId = queue.shift() as string
      updates.push({ itemId, name: r.name, honor: r.honor, line: r.line })
      continue
    }
    // 名单里没有这个人（家长/其他）或该生原有张数已用完：追加一张新奖状
    creates.push({ name: r.name, honor: r.honor, line: r.line })
    if (!queue && !seenNew.has(r.name)) { seenNew.add(r.name); newNames.push(r.name) }
  }

  return { updates, creates, newNames, parseErrors }
}
