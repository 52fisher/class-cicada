/**
 * 表头列筛选（Vue composable）
 *
 * 把「Excel 风格列筛选」的状态与计数逻辑从页面里抽出来：
 *  - 每列一份勾选值（filters[field]），空数组 = 不过滤；
 *  - options(field) 生成该列全部可选值 + 当前其它条件下的行数（供 ColumnFilter 显示 "(n)"）；
 *  - apply(rows, excludeField) 应用全部列筛选，页面只需把「搜索/下拉筛选」后的行喂进来。
 *
 * 用法（成绩录入为例）：
 *   const cf = useColumnFilters<ScoreRecord>({
 *     baseRows: () => store.filteredRecords,
 *     getRaw: (r, f) => f === 'classNo' ? (r.classNo || '') : ''
 *   })
 *   const rows = computed(() => cf.apply(store.filteredRecords))
 *   表头：<ColumnFilter label="班级" :values="cf.options('classNo')" v-model="cf.filters.classNo" />
 */
import { computed, reactive } from 'vue'

export interface ColumnFilterOption {
  /** 展示文案（空值显示为 emptyLabel） */
  display: string
  /** 实际用于过滤的原始值 */
  raw: string
  /** 当前其它筛选条件下的行数 */
  count: number
}

export interface UseColumnFiltersOptions<T> {
  /** 应用除列筛选之外的全部条件（搜索、下拉筛选等）后的行 */
  baseRows: () => T[]
  /** 读取某列原始值（空值返回空串） */
  getRaw: (row: T, field: string) => string
  /** 空值展示文案，默认 "(空)" */
  emptyLabel?: string
}

export function useColumnFilters<T>(opts: UseColumnFiltersOptions<T>) {
  const filters = reactive<Record<string, string[]>>({})
  const emptyLabel = opts.emptyLabel || '(空)'

  /** 当前生效的列筛选数量 */
  const activeCount = computed(function() {
    return Object.keys(filters).filter(function(f) { return filters[f] && filters[f].length > 0 }).length
  })

  function isActive(field: string): boolean {
    const v = filters[field]
    return Array.isArray(v) && v.length > 0
  }

  function passes(row: T, field: string): boolean {
    const v = filters[field]
    if (!Array.isArray(v) || v.length === 0) return true
    return v.indexOf(opts.getRaw(row, field)) >= 0
  }

  /**
   * 应用列筛选（excludeField 列自己的勾选不参与，用于该列选项计数）
   * 无生效筛选时返回原数组引用，避免多余拷贝。
   */
  function apply(rows: T[], excludeField = ''): T[] {
    const active = Object.keys(filters).filter(function(f) {
      return f !== excludeField && isActive(f)
    })
    if (active.length === 0) return rows
    return rows.filter(function(row) {
      return active.every(function(f) { return passes(row, f) })
    })
  }

  /**
   * 某列的可选值列表：
   * - 选项集合取自全部行，保证筛选后仍能取消勾选或改选其它值；
   * - count 取「其它筛选都生效、但本列不筛选」时的行数，与筛选面板所见一致。
   */
  function options(field: string): ColumnFilterOption[] {
    const counts = new Map<string, number>()
    for (const row of apply(opts.baseRows(), field)) {
      const raw = opts.getRaw(row, field)
      counts.set(raw, (counts.get(raw) || 0) + 1)
    }
    const seen = new Map<string, string>()
    for (const row of opts.baseRows()) {
      const raw = opts.getRaw(row, field)
      const display = raw.trim() === '' ? emptyLabel : raw
      if (!seen.has(display)) seen.set(display, raw)
    }
    return Array.from(seen.entries()).sort(function(a, b) {
      if (a[1] === '') return 1
      if (b[1] === '') return -1
      return String(a[0]).localeCompare(String(b[0]), 'zh-Hans-CN', { numeric: true })
    }).map(function(e) {
      return { display: e[0], raw: e[1], count: counts.get(e[1]) || 0 }
    })
  }

  function clear(field: string) {
    filters[field] = []
  }

  function clearAll() {
    Object.keys(filters).forEach(function(k) { delete filters[k] })
  }

  return { filters, activeCount, isActive, passes, apply, options, clear, clearAll }
}

