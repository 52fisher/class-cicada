/**
 * 表格排序状态（Vue composable）
 *
 * 与 shared/utils/tableSort 配合，把「点表头 → 升序 → 降序 → 取消」这套交互
 * 从各页面里抽出来，页面只负责声明：某个字段怎么取值、按什么类型比较。
 *
 * 用法（成绩录入为例）：
 *   const sort = useTableSort<ScoreRecord>({
 *     storageKey: 'sort_grade_scores',
 *     defaultSort: { key: 'seq', dir: 'asc' },
 *     typeOf: key => key === 'total' ? 'number' : 'text',
 *     valueOf: (row, key) => row[key] ?? ''
 *   })
 *   const rows = computed(() => sort.apply(store.filteredRecords))
 *   表头：<FrozenTh sortable :index="i" :sortDir="sort.dirOf('total')" @sort="sort.toggle('total')">
 */
import { ref } from 'vue'
import { sortByState, type TableSortState, type TableSortType } from '../utils/tableSort'

export interface UseTableSortOptions<T> {
  /** localStorage 键：记住该表格上次的排序（不传则只在本页面生命周期内有效） */
  storageKey?: string
  /** 无历史记忆时的默认排序（null = 原始顺序） */
  defaultSort?: TableSortState | null
  /** 字段 → 比较类型 */
  typeOf: (key: string) => TableSortType
  /** 行 → 该字段的取值（空值返回 null/undefined/''，会固定排最后） */
  valueOf: (row: T, key: string) => unknown
}

export function useTableSort<T>(options: UseTableSortOptions<T>) {
  const sort = ref<TableSortState | null>(readSaved())

  function readSaved(): TableSortState | null {
    const fallback = options.defaultSort || null
    if (!options.storageKey) return fallback ? { ...fallback } : null
    try {
      const raw = localStorage.getItem(options.storageKey)
      if (!raw) return fallback ? { ...fallback } : null
      const parsed = JSON.parse(raw) as Partial<TableSortState> | null
      if (parsed && typeof parsed.key === 'string' && (parsed.dir === 'asc' || parsed.dir === 'desc')) {
        return { key: parsed.key, dir: parsed.dir }
      }
    } catch {
      /* 存储不可用或内容损坏时退回默认排序 */
    }
    return fallback ? { ...fallback } : null
  }

  function persist() {
    if (!options.storageKey) return
    try {
      if (sort.value) localStorage.setItem(options.storageKey, JSON.stringify(sort.value))
      else localStorage.removeItem(options.storageKey)
    } catch {
      /* 隐私模式等场景忽略持久化失败 */
    }
  }

  /** 点击表头：未排序 → 升序 → 降序 → 取消（恢复原始顺序） */
  function toggle(key: string) {
    const cur = sort.value
    if (!cur || cur.key !== key) sort.value = { key, dir: 'asc' }
    else if (cur.dir === 'asc') sort.value = { key, dir: 'desc' }
    else sort.value = null
    persist()
  }

  function setSort(key: string, dir: 'asc' | 'desc') {
    sort.value = { key, dir }
    persist()
  }

  function clear() {
    sort.value = null
    persist()
  }

  function isActive(key: string): boolean {
    return !!sort.value && sort.value.key === key
  }

  /** 当前字段的排序方向（未选中该字段时为 null） */
  function dirOf(key: string): 'asc' | 'desc' | null {
    return sort.value && sort.value.key === key ? sort.value.dir : null
  }

  /** 对行数组排序（返回新数组；未排序时仅浅拷贝，保持原始顺序） */
  function apply(rows: T[]): T[] {
    const cur = sort.value
    if (!cur) return rows.slice()
    return sortByState(rows, function(row) { return options.valueOf(row, cur.key) }, cur, options.typeOf(cur.key))
  }

  return { sort, toggle, setSort, clear, isActive, dirOf, apply }
}
