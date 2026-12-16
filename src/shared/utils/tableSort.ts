/**
 * 表格排序公共逻辑（纯函数，不依赖 Vue）
 *
 * 全站表格（成绩录入、学生基础信息、报表查看等）共用同一套比较规则：
 *  - number：按数值比较（字符串会尝试转数字）；
 *  - text：按中文拼音字典序比较，数字段按数值大小（"7班" < "10班"）；
 *  - pinyin：按姓名拼音首字母比较（"阿不都" → "abdl"），相同再按原文兜底；
 *  - 空值（null/undefined/空串/NaN）无论升降序都排在最后，与 Excel 一致。
 */
import { pinyinInitials } from './pinyinSearch'

export type TableSortType = 'number' | 'text' | 'pinyin'

/** 排序方向与当前排序键（null 表示未排序，保持原始顺序） */
export interface TableSortState {
  key: string
  dir: 'asc' | 'desc'
}

/** 空值统一判定（null/undefined/空串/NaN） */
export function isEmptyCell(v: unknown): boolean {
  if (v === null || v === undefined) return true
  if (typeof v === 'number') return isNaN(v)
  return String(v).trim() === ''
}

/** 比较两个非空单元格的值（不含空值处理，供上层按需组合） */
export function compareValues(a: unknown, b: unknown, type: TableSortType): number {
  if (type === 'number') {
    const na = typeof a === 'number' ? a : parseFloat(String(a))
    const nb = typeof b === 'number' ? b : parseFloat(String(b))
    if (isNaN(na) && isNaN(nb)) return 0
    if (isNaN(na)) return 1
    if (isNaN(nb)) return -1
    return na - nb
  }

  if (type === 'pinyin') {
    const pa = pinyinInitials(String(a))
    const pb = pinyinInitials(String(b))
    if (pa !== pb) return pa < pb ? -1 : 1
    return String(a).localeCompare(String(b), 'zh-Hans-CN')
  }

  // text：字典序；numeric 让 "7班" 排在 "10班" 前，避免按字符比大小
  return String(a).localeCompare(String(b), 'zh-Hans-CN', { numeric: true })
}

/**
 * 稳定排序（返回新数组，不改动入参）
 * 空值固定排最后，不受升/降序影响；键值相同则保持原有相对顺序，
 * 这样“按班级排序”时同班学生仍按名单顺序排列，不会每次重排都乱跳。
 */
export function sortByState<T>(
  rows: T[],
  getValue: (row: T) => unknown,
  sort: TableSortState | null,
  type: TableSortType
): T[] {
  if (!sort) return rows.slice()
  const dir = sort.dir === 'desc' ? -1 : 1
  const indexed = rows.map(function(row, i) { return { row, i } })
  indexed.sort(function(x, y) {
    const a = getValue(x.row)
    const b = getValue(y.row)
    const aEmpty = isEmptyCell(a)
    const bEmpty = isEmptyCell(b)
    if (aEmpty || bEmpty) {
      if (aEmpty && bEmpty) return x.i - y.i
      return aEmpty ? 1 : -1
    }
    const c = compareValues(a, b, type)
    return c !== 0 ? c * dir : x.i - y.i
  })
  return indexed.map(function(x) { return x.row })
}
