/**
 * 报表查看状态持久化（2026-10-24 新增）
 *
 * 每个报表的查看状态（排序 + 列筛选 + 搜索词）按报表 id 独立保存到 localStorage，
 * 切换页面/刷新后自动恢复；删除报表时对应状态一并清理（useReportStore.deleteReport 调用）。
 *
 * key：csms_report_view_<reportId>
 * 结构：{ sort: { key, dir, type } | null, filters: Record<string, string[]>, search: string, savedAt }
 */
import { toLocalDateTimeString } from '../../../shared/utils/formatHelper'

const PREFIX = 'csms_report_view_'

export interface ReportSortState {
  key: string
  dir: 'asc' | 'desc'
  type: 'number' | 'text' | 'pinyin'
}

export interface ReportViewState {
  sort: ReportSortState | null
  filters: Record<string, string[]>
  search: string
  savedAt: string
}

function keyOf(reportId: string): string {
  return PREFIX + reportId
}

/** 读取报表查看状态（无或损坏返回 null） */
export function loadReportViewState(reportId: string): ReportViewState | null {
  try {
    const raw = localStorage.getItem(keyOf(reportId))
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    return {
      sort: parsed.sort && typeof parsed.sort === 'object' ? parsed.sort : null,
      filters: parsed.filters && typeof parsed.filters === 'object' ? parsed.filters : {},
      search: typeof parsed.search === 'string' ? parsed.search : '',
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : ''
    }
  } catch { return null }
}

/** 保存报表查看状态（原子：先 JSON 再 setItem；savedAt 由内部生成，调用方无需传入） */
export function saveReportViewState(reportId: string, state: Omit<ReportViewState, 'savedAt'>): void {
  try {
    localStorage.setItem(keyOf(reportId), JSON.stringify({
      sort: state.sort,
      filters: state.filters,
      search: state.search,
      savedAt: toLocalDateTimeString()
    }))
  } catch { /* 存储满等异常静默（查看状态丢失不影响业务数据） */ }
}

/** 删除报表查看状态（删除报表时调用，避免孤儿数据） */
export function clearReportViewState(reportId: string): void {
  try { localStorage.removeItem(keyOf(reportId)) } catch { /* ignore */ }
}
