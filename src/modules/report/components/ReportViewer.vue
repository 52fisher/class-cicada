<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useReportStore } from '../store/useReportStore'
import { useStudentStore } from '../../../shared/store/useStudentStore'
import { matchQuery } from '../../../shared/utils/pinyinSearch'
import { compareCell, inferSortType } from '../utils/reportSort'
import { exportReportExcel, reportToText } from '../utils/reportExport'
import { loadReportViewState, saveReportViewState } from '../utils/reportViewState'
import FrozenTh from '../../../shared/components/common/FrozenTh.vue'
import { useFrozenColumns } from '../../../shared/composables/useFrozenColumns'
import type { Report, ReportRow } from '../types'

const props = defineProps<{ reportId: string }>()
const emit = defineEmits<{ (e: 'back'): void; (e: 'edit', id: string): void }>()

const reportStore = useReportStore()
const studentStore = useStudentStore()

const report = computed<Report | null>(function() {
  return reportStore.reports.find(function(r) { return r.id === props.reportId }) || null
})

/** 全部行（实时匹配） */
const allRows = computed<ReportRow[]>(function() {
  const r = report.value
  return r ? reportStore.buildRows(r) : []
})

// ===== 搜索 =====
const searchQuery = ref('')

// ===== 排序（点击表头弹出面板：选择排序方式 + 方向） =====
type SortType = 'number' | 'text' | 'pinyin'
const sortState = ref<{ key: string; dir: 'asc' | 'desc'; type: SortType } | null>(null)
const sortKey = ref<string | null>(null)
const sortPanel = ref({ top: 0, left: 0, width: 250 })
const sortTypeChoice = ref<'auto' | SortType>('auto')
const sortDirChoice = ref<'asc' | 'desc'>('asc')

const sortTypeOptions: { val: 'auto' | SortType; label: string }[] = [
  { val: 'auto', label: '自动（按字段类型）' },
  { val: 'number', label: '数值' },
  { val: 'text', label: '字典序' },
  { val: 'pinyin', label: '拼音首字母' }
]

function openSort(key: string, el: HTMLElement) {
  if (sortKey.value === key) { sortKey.value = null; return }
  sortKey.value = key
  // 该列已有排序时预填当前选择
  if (sortState.value && sortState.value.key === key) {
    sortTypeChoice.value = sortState.value.type
    sortDirChoice.value = sortState.value.dir
  } else {
    sortTypeChoice.value = 'auto'
    sortDirChoice.value = 'asc'
  }
  const rect = el.getBoundingClientRect()
  const w = sortPanel.value.width
  const left = Math.min(rect.left, window.innerWidth - w - 8)
  sortPanel.value = { top: rect.bottom + 4, left, width: w }
}
function closeSort() { sortKey.value = null }

function applySort() {
  const key = sortKey.value
  if (!key) return
  let type: SortType
  if (sortTypeChoice.value !== 'auto') {
    type = sortTypeChoice.value
  } else {
    // 自定义列按控件类型推断；普通字段按注册表推断
    const f = report.value?.fields.find(function(x) { return x.key === key })
    if (f?.custom) type = f.custom.type === 'number' ? 'number' : 'text'
    else type = inferSortType(key)
  }
  sortState.value = { key, dir: sortDirChoice.value, type }
  sortKey.value = null
}
function clearSort() {
  sortState.value = null
  sortKey.value = null
}
function sortIcon(key: string): string {
  if (!sortState.value || sortState.value.key !== key) return '⇅'
  return sortState.value.dir === 'asc' ? '▲' : '▼'
}
function sortTypeHint(key: string): string {
  if (!sortState.value || sortState.value.key !== key) return ''
  return sortState.value.type === 'number' ? '数值' : sortState.value.type === 'pinyin' ? '拼音' : '字典序'
}
const activeSortLabel = computed(function() {
  const key = sortKey.value
  if (!key || !report.value) return ''
  const f = report.value.fields.find(function(x) { return x.key === key })
  return f ? f.label : ''
})

// ===== 自定义表头单元格编辑 =====
function onCustomChange(row: ReportRow, key: string, value: string) {
  if (!report.value) return
  reportStore.setCustomValue(report.value.id, row.studentId, key, value)
}
function onTextChange(row: ReportRow, key: string, ev: Event) {
  onCustomChange(row, key, (ev.target as HTMLInputElement).value)
}
function onCheckChange(row: ReportRow, key: string, ev: Event) {
  onCustomChange(row, key, (ev.target as HTMLInputElement).checked ? '是' : '')
}

// ===== 底部汇总（基于当前展示行，随筛选联动） =====
const summary = computed(function() {
  const out: Record<string, string> = {}
  if (!report.value) return out
  const rows = displayRows.value
  const total = rows.length
  for (const f of report.value.fields) {
    if (!f.custom) continue
    const t = f.custom.type
    if (t === 'boolean' || t === 'checkbox') {
      const yes = rows.filter(function(r) { return String(r.values[f.key] ?? '') === '是' }).length
      out[f.key] = '是 ' + yes + ' 人 / 共 ' + total + ' 人'
    } else if (t === 'number') {
      let sum = 0
      let cnt = 0
      for (const r of rows) {
        const v = parseFloat(String(r.values[f.key] ?? ''))
        if (!isNaN(v)) { sum += v; cnt++ }
      }
      out[f.key] = cnt > 0
        ? '合计 ' + sum + ' · 平均 ' + (sum / cnt).toFixed(2) + ' · 有效 ' + cnt + ' 个'
        : '无有效数字'
    }
  }
  return out
})
const hasSummary = computed(function() { return Object.keys(summary.value).length > 0 })

// ===== 筛选（类似 Excel：每列按值勾选） =====
type FilterMap = Record<string, string[]>
const filters = ref<FilterMap>({})
const activeFilterKey = ref<string | null>(null)
const filterSearch = ref('')
const filterPanel = ref({ top: 0, left: 0, width: 280 })

// ===== 查看状态持久化（排序 + 筛选 + 搜索，按报表 id，500ms 防抖） =====
let viewSaveTimer: ReturnType<typeof setTimeout> | null = null
function persistViewState() {
  saveReportViewState(props.reportId, {
    sort: sortState.value,
    filters: filters.value,
    search: searchQuery.value
  })
}
onMounted(function() {
  const saved = loadReportViewState(props.reportId)
  if (saved) {
    if (saved.sort) sortState.value = saved.sort
    filters.value = saved.filters || {}
    searchQuery.value = saved.search || ''
  }
})
onBeforeUnmount(function() {
  if (viewSaveTimer) { clearTimeout(viewSaveTimer); viewSaveTimer = null }
  persistViewState()
})
watch([sortState, filters, searchQuery], function() {
  if (viewSaveTimer) clearTimeout(viewSaveTimer)
  viewSaveTimer = setTimeout(persistViewState, 500)
})

function isFilterActive(key: string): boolean {
  const v = filters.value[key]
  return Array.isArray(v) && v.length > 0
}

function openFilter(key: string, el: HTMLElement) {
  if (activeFilterKey.value === key) { activeFilterKey.value = null; return }
  activeFilterKey.value = key
  filterSearch.value = ''
  const rect = el.getBoundingClientRect()
  const w = 280
  const left = Math.min(rect.left, window.innerWidth - w - 8)
  filterPanel.value = { top: rect.bottom + 4, left, width: w }
}

function closeFilter() { activeFilterKey.value = null }

/** 当前筛选列的标签 */
const activeFilterLabel = computed(function() {
  const key = activeFilterKey.value
  if (!key || !report.value) return ''
  const f = report.value.fields.find(function(x) { return x.key === key })
  return f ? f.label : ''
})

/** 某列全部不同值（按文本排序；空值显示"(空)"并排最后） */
const filterValues = computed<{ display: string; raw: string }[]>(function() {
  const key = activeFilterKey.value
  if (!key || !report.value) return []
  const seen = new Map<string, string>()
  for (const row of allRows.value) {
    const v = row.values[key]
    const raw = String(v ?? '')
    const display = raw.trim() === '' ? '(空)' : raw
    if (!seen.has(display)) seen.set(display, raw)
  }
  const list = Array.from(seen.entries()).sort(function(a, b) {
    if (a[1] === '' ) return 1
    if (b[1] === '') return -1
    return String(a[0]).localeCompare(String(b[0]), 'zh-Hans-CN')
  })
  const q = filterSearch.value.trim()
  if (q) {
    return list.filter(function(e) { return String(e[0]).includes(q) || matchQuery(q, e[0]) }).map(function(e) { return { display: e[0], raw: e[1] } })
  }
  return list.map(function(e) { return { display: e[0], raw: e[1] } })
})

function isFilterChecked(raw: string): boolean {
  const v = filters.value[activeFilterKey.value || '']
  return Array.isArray(v) && v.includes(raw)
}

function toggleFilterValue(raw: string) {
  const key = activeFilterKey.value
  if (!key) return
  const cur = filters.value[key] || []
  if (cur.includes(raw)) {
    filters.value[key] = cur.filter(function(x) { return x !== raw })
  } else {
    filters.value[key] = cur.concat([raw])
  }
}

function setAllFilter(check: boolean) {
  const key = activeFilterKey.value
  if (!key) return
  filters.value[key] = check ? filterValues.value.map(function(x) { return x.raw }) : []
}

// ===== 展示行：搜索 + 列筛选 + 排序 =====
const displayRows = computed(function() {
  let list = allRows.value
  const q = searchQuery.value.trim()
  if (q) {
    list = list.filter(function(row) { return matchQuery(q, row.name) })
  }
  // 列筛选
  const keys = Object.keys(filters.value)
  const activeFilters = keys.filter(function(k) { return isFilterActive(k) })
  if (activeFilters.length > 0) {
    list = list.filter(function(row) {
      return activeFilters.every(function(k) {
        const raw = String(row.values[k] ?? '')
        const set = filters.value[k]
        return set.includes(raw) || (raw.trim() === '' && set.includes(''))
      })
    })
  }
  // 排序（类型由用户在选择面板中指定）
  if (sortState.value) {
    const s = sortState.value
    list = list.slice().sort(function(a, b) {
      return compareCell(a.values[s.key], b.values[s.key], s.type) * (s.dir === 'desc' ? -1 : 1)
    })
  }
  return list
})

// ===== 重名修正 =====
function rebindStudent(row: ReportRow, newId: string) {
  if (!newId || !report.value) return
  const idx = allRows.value.indexOf(row)
  reportStore.setStudentId(report.value.id, idx, newId)
  // 重新构建全部行（buildRows 由 computed 自动重算）
}

// ===== 导出 =====
async function onExport() {
  const r = report.value
  if (!r) return
  await exportReportExcel(r, displayRows.value)
}
function onCopyText() {
  const r = report.value
  if (!r) return
  const text = reportToText(r, displayRows.value)
  navigator.clipboard.writeText(text).then(function() { /* ok */ })
}

const matchedCount = computed(function() {
  return allRows.value.filter(function(x) { return !x.missing }).length
})

/** 表头是否已含"姓名"字段（含则隐藏固定姓名列，避免重复） */
const hasNameField = computed(function() {
  return report.value ? report.value.fields.some(function(f) { return f.key === 'basic:姓名' }) : false
})

/** "姓名"字段在 report.fields 中的下标（无则 -1） */
const nameFieldIdx = computed(function() {
  return report.value ? report.value.fields.findIndex(function(f) { return f.key === 'basic:姓名' }) : -1
})

/** 表格冻结列：默认冻结到姓名列（# + 姓名；姓名在 fields 内时跟随其位置） */
const headRow = ref<HTMLElement | null>(null)
const tableWrap = ref<HTMLElement | null>(null)
const fc = useFrozenColumns({
  storageKey: 'fc_report_viewer',
  defaultCols: function() {
    return hasNameField.value ? 2 + nameFieldIdx.value : 2
  },
})
fc.bind(headRow)

/** 字段列在表头/DOM 中的实际列 index（# 恒为 0；无姓名列时字段从 2 起） */
function fieldColIndex(fi: number): number {
  return (hasNameField.value ? 1 : 2) + fi
}

watch(activeFilterKey, function() {})
</script>

<template>
  <div class="report-viewer" @click="closeFilter">
    <template v-if="report">
      <div class="v-head">
        <div class="v-title" v-if="report.title">{{ report.title }}</div>
        <div class="v-toolbar">
          <input v-model="searchQuery" class="search-input" placeholder="搜索学生姓名（支持拼音首字母，如 abdl→阿不都拉）" />
          <span class="v-info">共 {{ allRows.length }} 人 · 已匹配 {{ matchedCount }} 人 · 名单：{{ report.listMode === 'system' ? '系统名单' : '自定义名单' }}</span>
          <span class="spacer"></span>
          <button class="btn" @click="emit('back')">返回列表</button>
          <button class="btn" @click="emit('edit', report.id)">编辑报表</button>
          <button class="btn" @click="onCopyText">复制文本</button>
          <button class="btn btn-primary" @click="onExport">导出 Excel</button>
        </div>
      </div>

      <div class="table-wrap">
        <table class="rpt-table">
          <thead>
            <tr ref="headRow">
              <FrozenTh :index="0" class="col-no" :frozen="fc.isFrozen(0)" :boundary="fc.isBoundary(0)" :styleObj="fc.colStyle(0)" @toggle="fc.toggle">#</FrozenTh>
              <FrozenTh v-if="!hasNameField" :index="1" class="col-name" :frozen="fc.isFrozen(1)" :boundary="fc.isBoundary(1)" :styleObj="fc.colStyle(1)" @toggle="fc.toggle">
                <span class="th-inner" @click="openSort('basic:姓名', $event.currentTarget as HTMLElement)">
                  <span>姓名</span><span class="sort-icon">{{ sortIcon('basic:姓名') }}</span><span v-if="sortTypeHint('basic:姓名')" class="sort-type-tag">{{ sortTypeHint('basic:姓名') }}</span>
                </span>
              </FrozenTh>
              <FrozenTh v-for="(f, fi) in report.fields" :key="f.key" :index="fieldColIndex(fi)" class="col-field" :frozen="fc.isFrozen(fieldColIndex(fi))" :boundary="fc.isBoundary(fieldColIndex(fi))" :styleObj="fc.colStyle(fieldColIndex(fi))" @toggle="fc.toggle">
                <div class="th-wrap">
                  <span class="th-inner" @click="openSort(f.key, $event.currentTarget as HTMLElement)">
                    <span>{{ f.label }}</span><span class="sort-icon">{{ sortIcon(f.key) }}</span><span v-if="sortTypeHint(f.key)" class="sort-type-tag">{{ sortTypeHint(f.key) }}</span>
                  </span>
                  <button
                    class="filter-btn" :class="{ active: isFilterActive(f.key) }"
                    @click.stop="openFilter(f.key, $event.currentTarget as HTMLElement)"
                    title="筛选">▾</button>
                </div>
              </FrozenTh>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in displayRows" :key="row.studentId + '-' + i" :class="{ 'row-missing': row.missing }">
              <td :class="fc.colClass(0)" :style="fc.colStyle(0)" class="col-no">{{ i + 1 }}</td>
              <td v-if="!hasNameField" :class="fc.colClass(1)" :style="fc.colStyle(1)" class="col-name">
                <span v-if="row.dupCandidates.length > 0" class="warn-dot" title="该姓名在系统内有重名，点击切换绑定">
                  <select class="dup-select" :value="row.studentId" @change="rebindStudent(row, ($event.target as HTMLSelectElement).value)">
                    <option :value="row.studentId">{{ row.name }}（当前）</option>
                    <option v-for="cid in row.dupCandidates" :key="cid" :value="cid">{{ row.name }}（{{ cid }}）</option>
                  </select>
                </span>
                <span v-else-if="row.missing">⚠ 已不在系统</span>
                <span v-else>{{ row.name }}</span>
              </td>
              <td v-for="(f, fi) in report.fields" :key="f.key" :class="[fc.colClass(fieldColIndex(fi)), { 'cell-num': f.custom?.type === 'number' || f.sortType === 'number' }]" :style="fc.colStyle(fieldColIndex(fi))">
                <template v-if="f.custom">
                  <select
                    v-if="f.custom.type === 'select'"
                    class="c-input"
                    :value="String(row.values[f.key] ?? '')"
                    @change="onTextChange(row, f.key, $event)"
                  >
                    <option value=""></option>
                    <option v-for="o in f.custom.options" :key="o" :value="o">{{ o }}</option>
                  </select>
                  <select
                    v-else-if="f.custom.type === 'boolean'"
                    class="c-input"
                    :value="String(row.values[f.key] ?? '')"
                    @change="onTextChange(row, f.key, $event)"
                  >
                    <option value=""></option>
                    <option value="是">是</option>
                    <option value="否">否</option>
                  </select>
                  <input
                    v-else-if="f.custom.type === 'checkbox'"
                    type="checkbox"
                    class="c-check"
                    :checked="String(row.values[f.key] ?? '') === '是'"
                    @change="onCheckChange(row, f.key, $event)"
                  />
                  <input
                    v-else-if="f.custom.type === 'number'"
                    type="number"
                    class="c-input c-num"
                    :value="String(row.values[f.key] ?? '')"
                    @change="onTextChange(row, f.key, $event)"
                  />
                  <input
                    v-else-if="f.custom.type === 'date'"
                    type="date"
                    class="c-input"
                    :value="String(row.values[f.key] ?? '')"
                    @change="onTextChange(row, f.key, $event)"
                  />
                  <input
                    v-else
                    class="c-input"
                    :value="String(row.values[f.key] ?? '')"
                    :title="String(row.values[f.key] ?? '')"
                    placeholder="—"
                    @change="onTextChange(row, f.key, $event)"
                  />
                </template>
                <template v-else>{{ row.values[f.key] ?? '' }}</template>
              </td>
            </tr>
            <tr v-if="displayRows.length === 0">
              <td :colspan="report.fields.length + 2" class="empty-tip">暂无数据（名单为空或筛选无结果）</td>
            </tr>
          </tbody>
          <tfoot v-if="hasSummary">
            <tr class="summary-row">
              <td :class="fc.colClass(0)" :style="fc.colStyle(0)" class="col-no"></td>
              <td v-if="!hasNameField" :class="fc.colClass(1)" :style="fc.colStyle(1)" class="col-name">汇总（展示 {{ displayRows.length }} 人）</td>
              <td v-for="(f, fi) in report.fields" :key="f.key" :class="fc.colClass(fieldColIndex(fi))" :style="fc.colStyle(fieldColIndex(fi))">
                <span v-if="summary[f.key]" class="sum-text" :title="summary[f.key]">{{ summary[f.key] }}</span>
                <span v-else></span>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <!-- 排序面板 -->
      <div v-if="sortKey" class="sort-panel" :style="{ top: sortPanel.top + 'px', left: sortPanel.left + 'px', width: sortPanel.width + 'px' }" @click.stop>
        <div class="fp-head">
          <span>排序「{{ activeSortLabel }}」</span>
          <button class="fp-close" @click="closeSort">✕</button>
        </div>
        <div class="sp-sec">
          <div class="sp-label">排序方式</div>
          <label v-for="t in sortTypeOptions" :key="t.val" class="sp-item">
            <input type="radio" :checked="sortTypeChoice === t.val" @change="sortTypeChoice = t.val" />
            <span>{{ t.label }}</span>
          </label>
        </div>
        <div class="sp-sec">
          <div class="sp-label">排序方向</div>
          <label class="sp-item">
            <input type="radio" :checked="sortDirChoice === 'asc'" @change="sortDirChoice = 'asc'" />
            <span>升序（小 → 大）</span>
          </label>
          <label class="sp-item">
            <input type="radio" :checked="sortDirChoice === 'desc'" @change="sortDirChoice = 'desc'" />
            <span>降序（大 → 小）</span>
          </label>
        </div>
        <div class="sp-foot">
          <button class="btn" @click="clearSort">清除排序</button>
          <button class="btn btn-primary" @click="applySort">应用排序</button>
        </div>
      </div>

      <!-- 筛选面板 -->
      <div v-if="activeFilterKey" class="filter-panel" :style="{ top: filterPanel.top + 'px', left: filterPanel.left + 'px', width: filterPanel.width + 'px' }" @click.stop>
        <div class="fp-head">
          <span>筛选「{{ activeFilterLabel }}」</span>
          <button class="fp-close" @click="closeFilter">✕</button>
        </div>
        <input v-model="filterSearch" class="search-input fp-search" placeholder="搜索值" />
        <div class="fp-list">
          <label v-for="v in filterValues" :key="v.display" class="fp-item">
            <input type="checkbox" :checked="isFilterChecked(v.raw)" @change="toggleFilterValue(v.raw)" />
            <span class="fp-val" :class="{ 'fp-empty': v.raw === '' }">{{ v.display }}</span>
          </label>
          <div v-if="filterValues.length === 0" class="fp-empty-tip">无匹配值</div>
        </div>
        <div class="fp-foot">
          <button class="btn" @click="setAllFilter(true)">全选</button>
          <button class="btn" @click="setAllFilter(false)">清空</button>
          <button class="btn btn-primary" @click="closeFilter">确定</button>
        </div>
      </div>
    </template>
    <div v-else class="empty-tip">报表不存在或已被删除</div>
  </div>
</template>

<style scoped>
.report-viewer { padding: 14px 18px; display: flex; flex-direction: column; height: 100%; position: relative; }
.v-head { background: var(--bg-card); border-radius: 8px; padding: 12px 14px; box-shadow: 0 1px 3px rgba(0,0,0,0.06); }
.v-title { font-size: 20px; font-weight: 700; color: var(--gray-800); text-align: center; margin-bottom: 8px; }
.v-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.search-input { padding: 6px 10px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 13px; width: 260px; font-family: inherit; }
.v-info { font-size: 12px; color: var(--gray-500); }
.spacer { flex: 1; }
.table-wrap { flex: 1; overflow: auto; margin-top: 10px; background: var(--bg-card); border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.06); }
.rpt-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; }
.rpt-table th { position: sticky; top: 0; background: var(--gray-50); border-bottom: 2px solid var(--gray-200); padding: 8px 10px; text-align: left; white-space: nowrap; z-index: 2; }
.rpt-table td { border-bottom: 1px solid var(--gray-100); padding: 6px 10px; white-space: nowrap; }
.rpt-table tbody tr:hover { background: var(--gray-50); }
.col-no { width: 40px; color: var(--gray-400); text-align: center; }
.col-name { min-width: 120px; font-weight: 600; }
.th-wrap { display: flex; align-items: center; gap: 2px; }
.th-inner { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; user-select: none; }
.th-inner:hover { color: var(--primary); }
.sort-icon { font-size: 11px; color: var(--gray-400); }
.sort-type-tag { font-size: 10px; color: var(--primary); background: var(--primary-light); padding: 0 4px; border-radius: 4px; }
.filter-btn { border: none; background: none; cursor: pointer; color: var(--gray-400); font-size: 12px; padding: 2px 4px; border-radius: 4px; }
.filter-btn:hover { background: var(--gray-200); }
.filter-btn.active { background: var(--primary); color: white; }
.sort-panel { position: fixed; background: var(--bg-card); border: 1px solid var(--gray-200); border-radius: 8px; box-shadow: 0 6px 24px rgba(0,0,0,0.14); z-index: 50; padding: 10px; }
.sp-sec { margin-bottom: 8px; }
.sp-label { font-size: 11px; color: var(--gray-400); margin-bottom: 4px; }
.sp-item { display: flex; align-items: center; gap: 6px; padding: 3px 2px; font-size: 13px; cursor: pointer; }
.sp-foot { display: flex; justify-content: space-between; gap: 6px; margin-top: 4px; }
.sp-foot .btn { padding: 4px 10px; font-size: 12px; }
.cell-num { text-align: right; font-variant-numeric: tabular-nums; }
.c-input { border: 1px solid transparent; background: transparent; padding: 2px 4px; font-size: 13px; font-family: inherit; border-radius: 4px; width: 100%; box-sizing: border-box; }
.c-input:hover { border-color: var(--gray-200); background: var(--bg-card); }
.c-input:focus { border-color: var(--primary); background: var(--bg-card); outline: none; }
.c-num { text-align: right; }
.c-check { width: 15px; height: 15px; cursor: pointer; }
.summary-row td { background: var(--gray-50); border-top: 2px solid var(--gray-200); position: sticky; bottom: 0; font-size: 12px; color: var(--gray-600); }
.sum-text { white-space: nowrap; }
.row-missing td { color: var(--gray-400); }
.empty-tip { text-align: center; color: var(--gray-400); padding: 30px 0; }
.warn-dot { display: inline-block; }
.dup-select { font-size: 12px; padding: 2px 4px; border: 1px solid var(--warning); border-radius: 4px; color: var(--warning); background: var(--warning-light); font-family: inherit; }
.filter-panel { position: fixed; background: var(--bg-card); border: 1px solid var(--gray-200); border-radius: 8px; box-shadow: 0 6px 24px rgba(0,0,0,0.14); z-index: 50; padding: 10px; }
.fp-head { display: flex; justify-content: space-between; align-items: center; font-size: 13px; font-weight: 600; margin-bottom: 8px; }
.fp-close { border: none; background: none; cursor: pointer; color: var(--gray-400); font-size: 13px; }
.fp-search { width: 100%; margin-bottom: 6px; }
.fp-list { max-height: 260px; overflow: auto; }
.fp-item { display: flex; align-items: center; gap: 6px; padding: 3px 2px; font-size: 13px; cursor: pointer; }
.fp-val { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fp-empty { color: var(--gray-400); font-style: italic; }
.fp-empty-tip { color: var(--gray-400); padding: 10px 0; text-align: center; font-size: 12px; }
.fp-foot { display: flex; justify-content: space-between; gap: 6px; margin-top: 8px; }
.fp-foot .btn { padding: 4px 10px; font-size: 12px; }
</style>
