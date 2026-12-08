import { pinyinInitials } from '../../../shared/utils/pinyinSearch'
import type { SortType } from '../types'

/** 空值统一判定（null/undefined/空串/NaN） */
export function isEmptyCell(v: unknown): boolean {
  if (v === null || v === undefined) return true
  const s = String(v).trim()
  if (s === '') return true
  if (typeof v === 'number' && isNaN(v)) return true
  return false
}

/** 单元格比较（按排序类型；空值始终排最后，与 Excel 一致） */
export function compareCell(a: unknown, b: unknown, sortType: SortType): number {
  const aEmpty = isEmptyCell(a)
  const bEmpty = isEmptyCell(b)
  if (aEmpty && bEmpty) return 0
  if (aEmpty) return 1 // 空值排后
  if (bEmpty) return -1

  if (sortType === 'number') {
    const na = typeof a === 'number' ? a : parseFloat(String(a))
    const nb = typeof b === 'number' ? b : parseFloat(String(b))
    if (isNaN(na) && isNaN(nb)) return 0
    if (isNaN(na)) return 1
    if (isNaN(nb)) return -1
    return na - nb
  }

  if (sortType === 'pinyin') {
    // 中文拼音首字母音序（仅姓名表头使用）：按拼音首字母串排序，相同时按原文字典序兜底
    const pa = pinyinInitials(String(a))
    const pb = pinyinInitials(String(b))
    if (pa !== pb) return pa < pb ? -1 : 1
    return String(a).localeCompare(String(b), 'zh-Hans-CN')
  }

  // text：字典序（locale 比较，中文按拼音字典序，数字/字母在前）
  return String(a).localeCompare(String(b), 'zh-Hans-CN')
}

/** 排序状态 */
export interface SortState {
  key: string
  dir: 'asc' | 'desc'
}

/** 行数组按某字段排序（返回新数组；仅影响展示，不修改报表数据） */
export function sortRows<T>(rows: T[], getValue: (row: T) => unknown, sort: SortState): T[] {
  const copy = rows.slice()
  const dir = sort.dir === 'desc' ? -1 : 1
  copy.sort(function(a, b) {
    return compareCell(getValue(a), getValue(b), inferSortType(sort.key)) * dir
  })
  return copy
}

/** 由字段 key 推断排序类型（basic:序号/family:人均年收入/grade: 为数值，basic:姓名 为拼音，其余字典序） */
export function inferSortType(key: string): SortType {
  if (key === 'basic:序号' || key === 'basic:姓名') {
    return key === 'basic:姓名' ? 'pinyin' : 'number'
  }
  if (key.startsWith('family:') && (key === 'family:人均年收入' || key === 'family:家庭成员数')) return 'number'
  if (key.startsWith('grade:')) return 'number'
  if (key === 'dorm:楼层') return 'number'
  return 'text'
}
