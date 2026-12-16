import { compareValues, isEmptyCell } from '../../../shared/utils/tableSort'
import type { SortType } from '../types'

// 比较规则统一收敛到 shared/utils/tableSort（全站表格共用），此处保留原有导出名供报表页调用
export { isEmptyCell }

/** 单元格比较（按排序类型；空值始终排最后，与 Excel 一致） */
export function compareCell(a: unknown, b: unknown, sortType: SortType): number {
  const aEmpty = isEmptyCell(a)
  const bEmpty = isEmptyCell(b)
  if (aEmpty && bEmpty) return 0
  if (aEmpty) return 1 // 空值排后
  if (bEmpty) return -1
  return compareValues(a, b, sortType)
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
