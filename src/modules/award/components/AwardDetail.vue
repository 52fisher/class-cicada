<script setup lang="ts">
/**
 * 奖状批次详情：名单管理（学生/家长/手填）、批量填词、打印管理与 PDF 导出
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useAwardStore, DEFAULT_ISSUER, chineseToday, studentClassLabel } from '../store/useAwardStore'
import { useStudentStore } from '../../../shared/store/useStudentStore'
import { useUIStore } from '../../../shared/store/useUIStore'
import { matchQuery } from '../../../shared/utils/pinyinSearch'
import { toLocalDateTimeString } from '../../../shared/utils/formatHelper'
import { AWARD_FIELDS, AWARD_TITLES } from '../types'
import type { AwardItem, AwardFieldKey, AwardRecipientType, AwardPrintRangeMode } from '../types'
import type { Student } from '../../../shared/types/student'
import { itemProgress, textOfItem, renderPrintDocument } from '../utils/awardRender'
import { printAwards, previewAwards, exportAwardsPDF } from '../utils/awardPrint'
import { exportAwardListExcel } from '../utils/awardExcel'
import { isAndroidShell, pushBackHandler } from '../../../shared/utils/nativeShell'
import { parseHonorImportText, matchHonorImport } from '../utils/honorImport'
import AwardCard from './AwardCard.vue'
import AwardModal from './AwardModal.vue'

const props = defineProps<{ batchId: string }>()
const emit = defineEmits<{
  (e: 'back'): void
  (e: 'edit-template', id: string): void
}>()

const store = useAwardStore()
const studentStore = useStudentStore()
const ui = useUIStore()

const batch = computed(function() { return store.batchById(props.batchId) })
if (!batch.value) {
  ui.showToast('批次不存在或已删除', 'error')
  emit('back')
}

let unregisterBack: (() => void) | null = null

onMounted(function() {
  store.ensureStudents()
  // 安卓返回键：弹窗优先——有弹窗先关弹窗，再谈返回上一级
  unregisterBack = pushBackHandler(function() {
    if (pdfGuide.value) { pdfGuide.value = false; return true }
    if (printOpen.value) { printOpen.value = false; return true }
    if (bulkOpen.value) { bulkOpen.value = false; return true }
    if (customOpen.value) { customOpen.value = false; return true }
    if (addOpen.value) { addOpen.value = false; return true }
    if (importOpen.value) { importOpen.value = false; return true }
    if (single.value) { single.value = null; return true }
    return false
  })
})

onBeforeUnmount(function() {
  if (unregisterBack) { unregisterBack(); unregisterBack = null }
})

const template = computed(function() {
  const b = batch.value
  if (!b) return store.templates[0] || null
  return store.templateById(b.templateId) || store.templates[0] || null
})

const templateOptions = computed(function() { return store.templates })

// ===== 统计 =====
const total = computed(function() { return batch.value ? batch.value.items.length : 0 })
const printedTotal = computed(function() {
  return batch.value ? batch.value.items.filter(function(it) { return (it.printedCount || 0) > 0 }).length : 0
})
const missingRecipientCount = computed(function() {
  return batch.value ? batch.value.items.filter(function(it) { return !String(it.recipient || '').trim() }).length : 0
})
const lastPrintText = computed(function() {
  const lp = batch.value && batch.value.lastPrint
  if (!lp) return '尚未打印'
  if (lp.mode === 'unprinted') return '上次补打 ' + lp.to + ' 张（仅未打印）'
  return '上次打印 ' + (lp.at || '') + '（' + rangeLabel(lp.mode) + ' ' + lp.from + '-' + lp.to + '）'
})

function rangeLabel(mode: AwardPrintRangeMode): string {
  if (mode === 'all') return '全部'
  if (mode === 'page') return '当前页'
  if (mode === 'unprinted') return '仅未打印'
  return '指定范围'
}

// ===== 搜索与排序（不分页：名单通常几十条，一次看全） =====
const query = ref('')
type SortKey = 'recipient' | 'type' | 'className' | 'honor' | 'rank' | 'progress' | 'printCount'
const sortKey = ref<SortKey | ''>('')
const sortDir = ref<1 | -1>(1)
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

/** 点表头循环：升序 → 降序 → 取消（取消即回到名单原始顺序） */
function toggleSort(k: SortKey) {
  if (sortKey.value !== k) { sortKey.value = k; sortDir.value = 1; return }
  if (sortDir.value === 1) { sortDir.value = -1; return }
  sortKey.value = ''
  sortDir.value = 1
}

function sortIcon(k: SortKey): string {
  if (sortKey.value !== k) return '⇅'
  return sortDir.value === 1 ? '▲' : '▼'
}

function sortLabel(k: SortKey): string {
  if (k === 'recipient') return '获奖人'
  if (k === 'type') return '类型'
  if (k === 'className') return '班级'
  if (k === 'honor') return '荣誉称号'
  if (k === 'rank') return '名次'
  if (k === 'progress') return '完整度'
  return '打印'
}

const filteredItems = computed(function() {
  const items = batch.value ? batch.value.items : []
  if (!query.value.trim()) return items
  return items.filter(function(it) {
    return matchQuery(query.value, it.recipient, textOfItem(it, 'className'), textOfItem(it, 'honor'), it.remark)
  })
})

/** 按当前排序设置给列表排序（不改变名单原始顺序，仅显示顺序） */
function sortList(list: AwardItem[]): AwardItem[] {
  const k = sortKey.value
  if (!k) return list
  const dir = sortDir.value
  const copy = list.slice()
  copy.sort(function(a, b) {
    let x: number | string = ''
    let y: number | string = ''
    if (k === 'type') { x = typeLabel(a.recipientType); y = typeLabel(b.recipientType) }
    else if (k === 'progress') { x = itemProgress(a).filled; y = itemProgress(b).filled }
    else if (k === 'printCount') { x = a.printedCount || 0; y = b.printedCount || 0 }
    else if (k === 'recipient') { x = a.recipient || ''; y = b.recipient || '' }
    else if (k === 'className') { x = textOfItem(a, 'className'); y = textOfItem(b, 'className') }
    else if (k === 'honor') { x = textOfItem(a, 'honor'); y = textOfItem(b, 'honor') }
    else { x = textOfItem(a, 'rank'); y = textOfItem(b, 'rank') }
    const c = (typeof x === 'number' && typeof y === 'number') ? x - y : collator.compare(String(x), String(y))
    return c * dir
  })
  return copy
}

/** 表格显示（搜索 + 排序） */
const displayItems = computed(function() {
  return sortList(filteredItems.value)
})

/** 打印用：全部条目按当前排序（不受搜索影响） */
const orderedAll = computed(function() {
  return sortList(batch.value ? batch.value.items : [])
})

function typeLabel(t: AwardRecipientType | string): string {
  if (t === 'parent') return '家长'
  if (t === 'other') return '其他'
  return '学生'
}

function progressOf(it: AwardItem) {
  return itemProgress(it)
}

function indexOf(itemId: string): number {
  if (!batch.value) return -1
  return batch.value.items.findIndex(function(x) { return x.id === itemId })
}

// ===== 荣誉称号行内快速编辑 =====
const editingHonorId = ref('')
const honorDraft = ref('')

function startEditHonor(it: AwardItem) {
  editingHonorId.value = it.id
  honorDraft.value = textOfItem(it, 'honor')
  nextTick(function() {
    const el = document.querySelector('.aw-inline-input') as HTMLInputElement | null
    if (el) { el.focus(); el.select() }
  })
}

function commitHonor(it: AwardItem) {
  if (editingHonorId.value !== it.id) return
  editingHonorId.value = ''
  const b = batch.value
  if (!b) return
  const v = honorDraft.value.trim()
  if (v === textOfItem(it, 'honor')) return
  store.updateItem(b.id, it.id, { values: { ...(it.values || {}), honor: v } })
  ui.showToast(v ? '荣誉称号已更新：' + v : '已清空荣誉称号', 'success')
}

function cancelHonor() {
  editingHonorId.value = ''
}

// ===== 批量导入荣誉称号（粘贴「姓名 称号」逐行匹配） =====
const importOpen = ref(false)
const importText = ref('')
/** 名单外姓名新建奖状时的默认类型 */
const importNewType = ref<'auto' | AwardRecipientType>('auto')
/** 新建为家长/其他时的称谓（空=不写，只印姓名） */
const importNewTitle = ref('')

const importRows = computed(function() { return parseHonorImportText(importText.value) })

const importMatch = computed(function() {
  const b = batch.value
  if (!b) return { updates: [], creates: [], newNames: [], parseErrors: [] }
  return matchHonorImport(
    b.items.map(function(it) { return { id: it.id, recipient: it.recipient } }),
    importRows.value
  )
})

const importSummary = computed(function() {
  const r = importMatch.value
  return {
    rows: importRows.value.length,
    update: r.updates.length,
    create: r.creates.length,
    ok: r.updates.length + r.creates.length,
    newNames: r.newNames.length,
    errors: r.parseErrors.length
  }
})

const importIssues = computed(function() {
  const r = importMatch.value
  return {
    newNames: r.newNames.slice(0, 8).join('、') + (r.newNames.length > 8 ? '…' : ''),
    errorText: r.parseErrors.length
      ? '第 ' + r.parseErrors.map(function(x) { return x.line }).join('、') + ' 行（' + (r.parseErrors[0].error || '格式无法识别') + '）'
      : ''
  }
})

/** 名单外姓名新建奖状的默认类型选项 */
const NEW_TYPE_OPTIONS: Array<{ v: 'auto' | AwardRecipientType; label: string; hint: string }> = [
  { v: 'auto', label: '自动', hint: '学生库里有同名就按学生（带班级），否则按其他' },
  { v: 'student', label: '学生', hint: '一律按学生，学生库同名带班级' },
  { v: 'parent', label: '家长', hint: '一律按家长，班级留空' },
  { v: 'other', label: '其他', hint: '一律按其他（老师、来宾等），班级留空' }
]
/** 家长/其他可选的称谓（空=只印姓名） */
const NEW_TITLE_OPTIONS = [
  { v: '', label: '不写称谓' },
  { v: '家长', label: '家长' },
  { v: '先生', label: '先生' },
  { v: '女士', label: '女士' }
]
const importNewTypeLabel = computed(function() {
  const o = NEW_TYPE_OPTIONS.find(function(x) { return x.v === importNewType.value })
  return o ? o.label : '其他'
})
const importNewTypeHint = computed(function() {
  const o = NEW_TYPE_OPTIONS.find(function(x) { return x.v === importNewType.value })
  return o ? o.hint : ''
})

function openImport() {
  importText.value = ''
  importNewType.value = 'auto'
  importNewTitle.value = ''
  importOpen.value = true
}

function doImportHonor() {
  const b = batch.value
  if (!b) return
  const r = importMatch.value
  if (!r.updates.length && !r.creates.length) {
    ui.showToast('没有可导入的行，请检查格式是否正确', 'error')
    return
  }
  const changed = r.updates.length
    ? store.bulkSetHonor(b.id, r.updates.map(function(a) {
        return { itemId: a.itemId as string, honor: a.honor }
      }))
    : 0
  const created = r.creates.length
    ? store.bulkAddHonorItems(b.id, r.creates.map(function(a) {
        return { name: a.name, honor: a.honor }
      }), { type: importNewType.value, title: importNewTitle.value })
    : 0
  const parts: string[] = []
  if (changed) parts.push('更新 ' + changed + ' 条称号')
  if (created) parts.push('新增 ' + created + ' 张奖状')
  let msg = '已' + parts.join('、')
  if (r.newNames.length) {
    msg += '（名单外 ' + r.newNames.length + ' 人）'
  }
  if (r.parseErrors.length) msg += '；' + r.parseErrors.length + ' 行格式无法识别'
  ui.showToast(msg, 'success')
  importOpen.value = false
}

// ===== 长按「#」列拖动行排序 =====
const rowDrag = reactive({ active: false, from: -1, id: '', target: -1 })
let dragTimer: number | null = null
let dragStartY = 0
/** 拖动被 Esc / 窗口失焦中止时置 true，松手不再落盘 */
let dragAborted = false

function clearDrag() {
  if (dragTimer) { clearTimeout(dragTimer); dragTimer = null }
  window.removeEventListener('pointermove', onRowDragMove)
  window.removeEventListener('pointerup', onRowDragEnd)
  window.removeEventListener('pointercancel', onRowDragEnd)
  window.removeEventListener('keydown', onDragKey)
  window.removeEventListener('blur', onDragBlur)
  rowDrag.active = false
  rowDrag.from = -1
  rowDrag.id = ''
  rowDrag.target = -1
}

/** 中止拖动（Esc / 拖到窗口外失焦）：不写盘，避免留下半透明行或 body 的 grabbing 光标 */
function abortDrag() {
  dragAborted = true
  document.body.classList.remove('aw-row-dragging')
  clearDrag()
}

function onDragKey(e: KeyboardEvent) {
  if (e.key === 'Escape') abortDrag()
}

function onDragBlur() {
  if (rowDrag.active) abortDrag()
}

/** 按下「#」序号：按住约 300ms 进入拖动；期间移动超过 8px 视为普通滚动/点选，取消 */
function onNoDown(e: PointerEvent, it: AwardItem) {
  if (e.button !== 0) return
  if (sortKey.value) { ui.showToast('已按表头排序，拖动前请再点一次表头取消排序', 'info'); return }
  if (query.value.trim()) { ui.showToast('搜索结果中无法拖动排序，请先清空搜索', 'info'); return }
  const from = indexOf(it.id)
  if (from < 0) return
  e.preventDefault()
  dragStartY = e.clientY
  dragAborted = false
  rowDrag.from = from
  rowDrag.id = it.id
  rowDrag.target = from
  rowDrag.active = false
  window.addEventListener('pointermove', onRowDragMove)
  window.addEventListener('pointerup', onRowDragEnd)
  window.addEventListener('pointercancel', onRowDragEnd)
  window.addEventListener('keydown', onDragKey)
  window.addEventListener('blur', onDragBlur)
  dragTimer = window.setTimeout(function() {
    dragTimer = null
    rowDrag.active = true
    document.body.classList.add('aw-row-dragging')
  }, 300)
}

function dropIndexAt(y: number): number {
  const rows = Array.prototype.slice.call(document.querySelectorAll('.aw-table tbody tr.aw-row'))
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i].getBoundingClientRect()
    if (y < r.top + r.height / 2) return i
  }
  return rows.length
}

function onRowDragMove(e: PointerEvent) {
  if (!rowDrag.active) {
    if (Math.abs(e.clientY - dragStartY) > 8) clearDrag()
    return
  }
  e.preventDefault()
  rowDrag.target = dropIndexAt(e.clientY)
}

function onRowDragEnd() {
  const b = batch.value
  const from = rowDrag.from
  const target = rowDrag.target
  if (rowDrag.active && !dragAborted && b && from >= 0) {
    // 插到「第 target 行之前」：落在原位置前/后就等于没动，不必写盘也不必提示
    const moved = !(target === from || target === from + 1)
    if (moved) {
      store.reorderItems(b.id, from, target)
      const to = target > from ? target : target + 1
      ui.showToast('顺序已调整：第 ' + (from + 1) + ' 条 → 第 ' + Math.min(to, b.items.length) + ' 条', 'success')
    }
  }
  document.body.classList.remove('aw-row-dragging')
  clearDrag()
}

// ===== 批次基础信息 =====
function renameBatch(e: Event) {
  if (!batch.value) return
  const v = (e.target as HTMLInputElement).value.trim()
  if (!v) return
  store.updateBatch(batch.value.id, { title: v })
}

function switchTemplate(e: Event) {
  if (!batch.value) return
  const id = (e.target as HTMLSelectElement).value
  store.updateBatch(batch.value.id, { templateId: id })
  ui.showToast('已切换模板，名单与填词保持不变', 'success')
}

/** 统计名单中每个学籍号出现的条数（同一学生可凭不同奖项占多条） */
function listCounts(items: { studentId?: string }[]) {
  const map = new Map<string, number>()
  items.forEach(function(it) {
    const sid = it.studentId || ''
    if (sid) map.set(sid, (map.get(sid) || 0) + 1)
  })
  return map
}

const itemCounts = computed(function() {
  return listCounts(batch.value ? batch.value.items : [])
})

/** 同一学生在本批次的奖状张数（0=非学生/未匹配） */
function samePersonCount(it: AwardItem): number {
  const sid = it.studentId || ''
  return sid ? (itemCounts.value.get(sid) || 0) : 0
}

// ===== 快速添加学生 =====
const quickQuery = ref('')
const quickResults = computed(function() {
  const q = quickQuery.value.trim()
  if (!q || !batch.value) return []
  const counts = listCounts(batch.value.items)
  return studentStore.students.filter(function(s) {
    return matchQuery(q, s.name, s.idNumber, s.grade, s.classNo)
  }).slice(0, 8).map(function(s) {
    const count = counts.get(s.idNumber || '') || 0
    return { student: s, added: count > 0, count }
  })
})

function quickAdd(s: { student: Student; added: boolean; count: number }) {
  if (!batch.value) return
  const n = store.addStudents(batch.value.id, [s.student])
  if (n > 0) {
    const total = (s.count || 0) + n
    ui.showToast('已添加 ' + s.student.name + (total > 1 ? '（该生第 ' + total + ' 条）' : ''), 'success')
  } else {
    ui.showToast('添加失败', 'error')
  }
  quickQuery.value = ''
}

// ===== 批量添加对话框 =====
const addOpen = ref(false)
const addGrade = ref('')
const addClass = ref('')
const addQuery = ref('')
const addSelected = ref<string[]>([])
const addHonor = ref('')
const addRank = ref('')

const grades = computed(function() {
  const set = new Set<string>()
  studentStore.students.forEach(function(s) { if (s.grade) set.add(s.grade) })
  return Array.from(set).sort(function(a, b) { return a.localeCompare(b, 'zh-CN') })
})

const classesOfGrade = computed(function() {
  const set = new Set<string>()
  studentStore.students.forEach(function(s) {
    if (addGrade.value && s.grade !== addGrade.value) return
    if (s.classNo) set.add(s.classNo)
  })
  return Array.from(set).sort(function(a, b) { return a.localeCompare(b, 'zh-CN', { numeric: true }) })
})

const addCandidates = computed(function() {
  const counts = listCounts(batch.value ? batch.value.items : [])
  return studentStore.students.filter(function(s) {
    if (addGrade.value && s.grade !== addGrade.value) return false
    if (addClass.value && s.classNo !== addClass.value) return false
    if (addQuery.value.trim() && !matchQuery(addQuery.value, s.name, s.idNumber, s.classNo)) return false
    return true
  }).map(function(s) {
    const count = counts.get(s.idNumber || '') || 0
    return { student: s, added: count > 0, count }
  })
})

const addSelectedCount = computed(function() { return addSelected.value.length })

function openAdd() {
  addOpen.value = true
  addSelected.value = []
  addQuery.value = ''
  addHonor.value = ''
  addRank.value = ''
  if (studentStore.students.length === 0) studentStore.init()
}

function toggleAdd(idNumber: string) {
  const key = idNumber || ''
  if (!key) return
  const i = addSelected.value.indexOf(key)
  if (i >= 0) addSelected.value.splice(i, 1)
  else addSelected.value.push(key)
}

function selectAllCandidates() {
  addSelected.value = addCandidates.value
    .filter(function(c) { return c.student.idNumber })
    .map(function(c) { return c.student.idNumber })
}

function clearSelection() { addSelected.value = [] }

function confirmAdd() {
  if (!batch.value) return
  const chosen = addCandidates.value
    .filter(function(c) { return addSelected.value.indexOf(c.student.idNumber || '') >= 0 })
    .map(function(c) { return c.student })
  if (chosen.length === 0) { ui.showToast('请先选择学生', 'error'); return }
  const overrides: Record<string, string> = {}
  if (addHonor.value.trim()) overrides.honor = addHonor.value.trim()
  if (addRank.value.trim()) overrides.rank = addRank.value.trim()
  const before = listCounts(batch.value.items)
  const repeated = chosen.filter(function(s) {
    const sid = s.idNumber || ''
    return sid && (before.get(sid) || 0) > 0
  }).length
  const n = store.addStudents(batch.value.id, chosen, Object.keys(overrides).length ? overrides : undefined)
  addOpen.value = false
  let msg = '已添加 ' + n + ' 条'
  if (repeated > 0) {
    msg += '（其中 ' + repeated + ' 人此前已在名单，已追加为新条目'
    msg += !overrides.honor ? '；建议填写「本次添加的荣誉称号」以区分同人多张' : ''
    msg += '）'
  }
  ui.showToast(msg, 'success')
}

// ===== 添加家长/其他 =====
const customOpen = ref(false)
const customName = ref('')
const customType = ref<AwardRecipientType>('parent')
const customTitle = ref('')

function openCustom() {
  customOpen.value = true
  customName.value = ''
  customType.value = 'parent'
  customTitle.value = ''
}

function confirmCustom() {
  if (!batch.value) return
  if (!customName.value.trim()) { ui.showToast('请填写获奖人姓名', 'error'); return }
  const it = store.addCustomItem(batch.value.id, customName.value.trim(), customType.value, customTitle.value)
  customOpen.value = false
  if (it) ui.showToast('已添加：' + it.recipient, 'success')
}

// ===== 编辑单张 =====
const editing = ref<AwardItem | null>(null)
const editDraft = reactive<{ recipient: string; recipientType: AwardRecipientType; recipientTitle: string; values: Record<string, string>; remark: string; studentId: string }>({
  recipient: '', recipientType: 'student', recipientTitle: '', values: {}, remark: '', studentId: ''
})
const editStuQuery = ref('')
const editStuResults = computed(function() {
  const q = editStuQuery.value.trim()
  if (!q) return []
  return studentStore.students.filter(function(s) { return matchQuery(q, s.name, s.idNumber, s.classNo) }).slice(0, 6)
})

function openEdit(it: AwardItem) {
  editing.value = it
  editDraft.recipient = it.recipient
  editDraft.recipientType = it.recipientType
  editDraft.recipientTitle = it.recipientTitle || ''
  editDraft.remark = it.remark || ''
  editDraft.studentId = it.studentId || ''
  editDraft.values = {}
  AWARD_FIELDS.forEach(function(m) {
    if (m.key === 'recipient') return
    editDraft.values[m.key] = (it.values && it.values[m.key]) || ''
  })
  editStuQuery.value = ''
}

function pickEditStudent(s: Student) {
  editDraft.recipient = s.name || ''
  editDraft.recipientType = 'student'
  editDraft.recipientTitle = ''
  editDraft.studentId = s.idNumber || ''
  editDraft.values.className = studentClassLabel(s)
  editStuQuery.value = ''
}

/** 类型变化时清掉明显不合适的称谓（避免「张三同学」出现在家长行，或「张三女士」出现在学生行） */
function onEditTypeChange() {
  const t = String(editDraft.recipientTitle || '')
  if (editDraft.recipientType === 'student' && t && t !== '同学' && t !== '老师') editDraft.recipientTitle = ''
  if (editDraft.recipientType === 'parent' && t === '同学') editDraft.recipientTitle = ''
}

function saveEdit() {
  if (!batch.value || !editing.value) return
  if (!editDraft.recipient.trim()) { ui.showToast('获奖人不能为空', 'error'); return }
  store.updateItem(batch.value.id, editing.value.id, {
    recipient: editDraft.recipient.trim(),
    recipientType: editDraft.recipientType,
    recipientTitle: editDraft.recipientTitle,
    studentId: editDraft.studentId,
    remark: editDraft.remark,
    values: editDraft.values
  })
  editing.value = null
  ui.showToast('已保存', 'success')
}

function removeItem(it: AwardItem) {
  if (!batch.value) return
  store.removeItems(batch.value.id, [it.id])
  ui.showToast('已删除', 'success')
}

function clearAll() {
  if (!batch.value) return
  store.clearItems(batch.value.id)
  ui.showToast('名单已清空', 'success')
}

// ===== 批量填充 =====
const bulkOpen = ref(false)
const bulkOnlyEmpty = ref(true)
const bulkAsDefault = ref(true)
const bulk = reactive<Record<string, string>>({})

function openBulk() {
  const d = batch.value ? batch.value.defaults : {}
  ;(['honor', 'rank', 'comment', 'encouragement', 'issuer', 'date'] as AwardFieldKey[]).forEach(function(k) {
    bulk[k] = (d && d[k]) || ''
  })
  bulkOpen.value = true
}

function confirmBulk() {
  if (!batch.value) return
  const values: Record<string, string> = {}
  Object.keys(bulk).forEach(function(k) {
    if (bulk[k] !== undefined && bulk[k] !== '') values[k] = bulk[k]
  })
  if (Object.keys(values).length === 0) { ui.showToast('没有填写任何要批量填充的内容', 'error'); return }
  const n = store.applyValues(batch.value.id, values, bulkOnlyEmpty.value)
  if (bulkAsDefault.value) store.updateBatch(batch.value.id, { defaults: values })
  bulkOpen.value = false
  ui.showToast('已批量填充 ' + n + ' 张' + (bulkOnlyEmpty.value ? '（仅补空）' : ''), 'success')
}

// ===== 打印 =====
const printOpen = ref(false)
const printMode = ref<AwardPrintRangeMode>('all')
const printFrom = ref(1)
const printTo = ref(1)
/** 是否运行在安卓客户端（决定按钮文案与可用能力，打开面板时求值） */
const androidShell = ref(false)

function openPrint() {
  if (!batch.value) return
  printMode.value = 'all'
  printFrom.value = 1
  printTo.value = Math.max(1, batch.value.items.length)
  androidShell.value = isAndroidShell()
  printOpen.value = true
}

const printItems = computed(function() {
  if (!batch.value) return []
  const items = orderedAll.value
  if (printMode.value === 'unprinted') return items.filter(function(it) { return !(it.printedCount > 0) })
  if (printMode.value === 'range') {
    const from = Math.max(1, Math.min(items.length, printFrom.value || 1))
    const to = Math.max(from, Math.min(items.length, printTo.value || from))
    return items.slice(from - 1, to)
  }
  return items
})

const unprintedCount = computed(function() {
  return batch.value ? batch.value.items.filter(function(it) { return !(it.printedCount > 0) }).length : 0
})

const printMissing = computed(function() {
  return printItems.value.filter(function(it) { return !String(it.recipient || '').trim() }).length
})

function recordPrint(items: AwardItem[], mode: AwardPrintRangeMode) {
  if (!batch.value) return
  const ids = items.map(function(it) { return it.id })
  store.markPrinted(batch.value.id, ids)
  let from = 1
  let to = items.length
  if (mode === 'range') { from = printFrom.value; to = printTo.value }
  store.updateBatch(batch.value.id, { lastPrint: { mode, from, to, at: toLocalDateTimeString() } })
}

function doPreview() {
  if (!template.value || printItems.value.length === 0) { ui.showToast('没有可打印的奖状', 'error'); return }
  const ok = previewAwards(template.value, printItems.value, batch.value ? batch.value.title : '奖状')
  if (!ok) ui.showToast('浏览器拦截了新窗口，请允许弹窗后重试', 'error')
}

/** 打印窗口顶部的说明（仅屏幕显示，不打印）：告诉老师怎么打成满版 */
const PRINT_NOTICE =
  '打印设置：在打印对话框里把「边距」选成「无」、缩放保持 100%、勾选「背景图形」，即可铺满整张纸。' +
  '边距用默认值也能一页一张，不会再出现空白页。'

function doPrint() {
  if (!template.value || printItems.value.length === 0) { ui.showToast('没有可打印的奖状', 'error'); return }
  const ok = printAwards(template.value, printItems.value, batch.value ? batch.value.title : '奖状', true, PRINT_NOTICE)
  if (!ok) { ui.showToast('浏览器拦截了新窗口，请允许弹窗后重试', 'error'); return }
  recordPrint(printItems.value, printMode.value)
  ui.showToast('已打开打印窗口，已记录本次打印 ' + printItems.value.length + ' 张', 'success')
}

/** 导出方式说明弹窗（网页版无法直接生成矢量 PDF 时使用） */
const pdfGuide = ref(false)

/** 文件大小展示：1.2 MB / 386 KB */
function fmtSize(n?: number): string {
  const v = Number(n) || 0
  if (!v) return ''
  return v >= 1024 * 1024 ? (v / 1024 / 1024).toFixed(2) + ' MB' : Math.max(1, Math.round(v / 1024)) + ' KB'
}

/** 浏览器打印窗口的提示：告诉用户在打印对话框里选「另存为 PDF」即可得到矢量 PDF */
const PDF_NOTICE =
  '导出可选中文字的矢量 PDF：在打印对话框的「目标 / 打印机」里选择「另存为 PDF」或「Microsoft Print to PDF」，' +
  '再点保存。本页面本身是矢量排版（一页一张、尺寸与模板一致），导出的 PDF 文字可选中、可搜索，打印边缘清晰，体积也小很多。'

async function doExportPDF() {
  if (!template.value || printItems.value.length === 0) { ui.showToast('没有可导出的奖状', 'error'); return }
  const tpl = template.value
  const items = printItems.value
  const title = batch.value ? batch.value.title : '奖状'
  const desk = typeof window !== 'undefined' ? window.csmsDesktop : undefined
  if (desk && typeof desk.exportAwardPdf === 'function') {
    ui.showToast('正在生成矢量 PDF（文字可选中、体积小）…', 'info')
    try {
      const r = await desk.exportAwardPdf({
        html: renderPrintDocument(tpl, items, title),
        widthMm: tpl.widthMm,
        heightMm: tpl.heightMm,
        defaultFileName: title + '.pdf'
      })
      if (r && r.ok) {
        ui.showToast('已导出矢量 PDF（' + fmtSize(r.size) + '），在刚才选定的位置可直接打开', 'success')
      } else if (r && r.reason === 'canceled') {
        ui.showToast('已取消导出', 'info')
      } else {
        ui.showToast('导出失败：' + ((r && r.reason) || '未知原因'), 'error')
      }
    } catch {
      ui.showToast('导出失败，请重试', 'error')
    }
    return
  }
  // 安卓客户端：网页无法直接写 PDF，直接交给系统打印服务（其中可选「另存为 PDF」）
  if (isAndroidShell()) {
    exportViaPrintWindow()
    return
  }
  // 网页版：浏览器不允许网页直接写矢量 PDF，改为引导走打印对话框（另存为 PDF）
  pdfGuide.value = true
}

/** 网页版路径一：打开打印窗口，引导用户在打印对话框选「另存为 PDF」 */
function exportViaPrintWindow() {
  if (!template.value || !batch.value) return
  const ok = printAwards(template.value, printItems.value, batch.value.title, true, PDF_NOTICE)
  if (!ok) { ui.showToast('浏览器拦截了新窗口，请允许弹窗后重试', 'error'); return }
  pdfGuide.value = false
  if (isAndroidShell()) {
    ui.showToast('已打开系统打印，在「目标 / 打印机」里选「另存为 PDF」即可保存', 'success')
  }
}

/** 网页版路径二：一键下载图片版 PDF（兜底，打印放大后会略虚） */
async function downloadImagePdf() {
  if (!template.value || !batch.value) return
  pdfGuide.value = false
  ui.showToast('正在生成图片版 PDF，张数较多时请稍等…', 'info')
  try {
    await exportAwardsPDF(template.value, printItems.value, batch.value.title + '.pdf')
    ui.showToast('图片版 PDF 已下载（如需清晰打印，请改用「另存为 PDF」）', 'success')
  } catch {
    ui.showToast('PDF 导出失败，请重试或改用打印另存为 PDF', 'error')
  }
}

// ===== 单张预览 =====
const single = ref<AwardItem | null>(null)

/** 单张预览缩放：随窗口宽度自适应，避免手机上横向滚动 */
const singleScale = computed(function() {
  const w = template.value ? Number(template.value.widthMm) || 297 : 297
  const avail = Math.min(Math.max(240, window.innerWidth - 64), 900)
  return Math.min(0.62, avail / (w * 3.7795275591))
})

function printSingle() {
  if (!template.value || !single.value || !batch.value) return
  const ok = printAwards(template.value, [single.value], batch.value.title, true, PRINT_NOTICE)
  if (!ok) { ui.showToast('浏览器拦截了新窗口', 'error'); return }
  store.markPrinted(batch.value.id, [single.value.id])
  ui.showToast('已打开打印窗口', 'success')
}

// ===== 导出名单 =====
async function doExportExcel() {
  if (!batch.value) return
  try {
    await exportAwardListExcel(batch.value, template.value ? template.value.name : '')
    ui.showToast('名单已导出', 'success')
  } catch {
    ui.showToast('导出失败', 'error')
  }
}

// ===== 打印面板中的预览缩放 =====
const printScale = computed(function() {
  const w = template.value ? Number(template.value.widthMm) || 297 : 297
  const winW = typeof window !== 'undefined' ? window.innerWidth : 1200
  const avail = winW > 1100 ? 480 : (winW > 760 ? 390 : Math.max(240, winW - 96))
  return Math.min(0.58, Math.max(0.14, avail / (w * 3.7795)))
})

const fieldOrder = computed(function() {
  return AWARD_FIELDS.filter(function(m) { return m.key !== 'recipient' })
})
</script>

<template>
  <div v-if="batch" class="aw-detail">
    <!-- 顶部 -->
    <div class="aw-top">
      <button class="btn btn-sm" @click="emit('back')">← 返回列表</button>
      <input class="aw-title-input" :value="batch.title" @change="renameBatch" />
      <span class="spacer"></span>
      <span class="aw-tpl-label">模板</span>
      <select class="aw-select" :value="batch.templateId" @change="switchTemplate">
        <option v-for="t in templateOptions" :key="t.id" :value="t.id">{{ t.name }}（{{ t.widthMm }}×{{ t.heightMm }}mm）</option>
      </select>
      <button v-if="template" class="btn btn-sm" @click="emit('edit-template', template.id)">编辑模板</button>
    </div>

    <!-- 统计 -->
    <div class="aw-stats">
      <span class="aw-stat"><b>{{ total }}</b> 张</span>
      <span class="aw-stat"><b>{{ printedTotal }}</b> 已打印</span>
      <span class="aw-stat" :class="{ warn: missingRecipientCount > 0 }"><b>{{ missingRecipientCount }}</b> 缺获奖人</span>
      <span class="aw-stat dim">{{ lastPrintText }}</span>
      <span class="spacer"></span>
      <span class="aw-stat dim" v-if="template">纸张 {{ template.widthMm }}×{{ template.heightMm }}mm · 底图 {{ template.background ? '已设（不打印）' : '无' }}</span>
    </div>

    <!-- 工具条 -->
    <div class="aw-toolbar">
      <div class="aw-quick">
        <input v-model="quickQuery" class="aw-input" type="text" placeholder="输入姓名/首字母/学籍号，快速添加学生" />
        <div v-if="quickResults.length" class="aw-quick-list">
          <div
            v-for="r in quickResults"
            :key="r.student.idNumber || r.student.name"
            class="aw-quick-item"
            :class="{ added: r.added }"
            @click="quickAdd(r)"
          >
            <span class="aw-quick-name">{{ r.student.name }}</span>
            <span class="aw-quick-cls">{{ studentClassLabel(r.student) }}</span>
            <span class="aw-quick-tag">{{ r.added ? '已在名单 ' + r.count + ' 条 · 可再添加' : '＋ 添加' }}</span>
          </div>
        </div>
      </div>
      <input v-model="query" class="aw-input aw-search" type="text" placeholder="搜索名单（姓名/班级/称号）" />
      <button class="btn btn-sm" @click="openAdd">按班级添加</button>
      <button class="btn btn-sm" @click="openCustom">添加家长/其他</button>
      <button class="btn btn-sm" @click="openBulk">批量填充</button>
      <button class="btn btn-sm" @click="openImport">批量导入称号</button>
      <button class="btn btn-sm" @click="doExportExcel">导出名单</button>
      <span class="spacer"></span>
      <button class="btn btn-primary btn-sm" @click="openPrint">🖨 打印 / PDF</button>
    </div>

    <!-- 名单表 -->
    <div class="aw-table-wrap">
      <table class="aw-table">
        <thead>
          <tr>
            <th class="c-no" title="长按序号后拖动整行，可调整名单顺序">#<span class="aw-drag-hint">↕</span></th>
            <th class="sortable" :class="{ active: sortKey === 'recipient' }" title="点击排序：升序 → 降序 → 取消" @click="toggleSort('recipient')">获奖人<span class="aw-sort">{{ sortIcon('recipient') }}</span></th>
            <th class="c-type sortable" :class="{ active: sortKey === 'type' }" title="点击排序：升序 → 降序 → 取消" @click="toggleSort('type')">类型<span class="aw-sort">{{ sortIcon('type') }}</span></th>
            <th class="sortable" :class="{ active: sortKey === 'className' }" title="点击排序：升序 → 降序 → 取消" @click="toggleSort('className')">班级<span class="aw-sort">{{ sortIcon('className') }}</span></th>
            <th class="sortable" :class="{ active: sortKey === 'honor' }" title="点击排序：升序 → 降序 → 取消" @click="toggleSort('honor')">荣誉称号<span class="aw-sort">{{ sortIcon('honor') }}</span></th>
            <th class="sortable" :class="{ active: sortKey === 'rank' }" title="点击排序：升序 → 降序 → 取消" @click="toggleSort('rank')">名次<span class="aw-sort">{{ sortIcon('rank') }}</span></th>
            <th class="c-prog sortable" :class="{ active: sortKey === 'progress' }" title="点击排序：升序 → 降序 → 取消" @click="toggleSort('progress')">完整度<span class="aw-sort">{{ sortIcon('progress') }}</span></th>
            <th class="c-print sortable" :class="{ active: sortKey === 'printCount' }" title="点击排序：升序 → 降序 → 取消" @click="toggleSort('printCount')">打印<span class="aw-sort">{{ sortIcon('printCount') }}</span></th>
            <th class="c-act">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(it, i) in displayItems"
            :key="it.id"
            class="aw-row"
            :class="{
              'row-warn': !it.recipient,
              'row-drag-src': rowDrag.active && rowDrag.id === it.id,
              'row-drop-top': rowDrag.active && rowDrag.target === i
            }"
          >
            <td class="c-no aw-drag-handle" title="长按拖动可调整顺序" @pointerdown.stop="onNoDown($event, it)">{{ i + 1 }}</td>
            <td>
              <span class="aw-recipient">{{ it.recipient || '（未填）' }}</span>
              <span
                v-if="samePersonCount(it) > 1"
                class="aw-same-flag"
                :title="'该生在本批次共 ' + samePersonCount(it) + ' 张，请用称号/名次区分'"
              >{{ samePersonCount(it) }}张</span>
              <span v-if="it.remark" class="aw-remark" :title="it.remark">※</span>
            </td>
            <td class="c-type"><span class="aw-type" :class="it.recipientType">{{ typeLabel(it.recipientType) }}</span></td>
            <td>{{ textOfItem(it, 'className') || '—' }}</td>
            <td class="c-honor aw-inline-cell">
              <!-- 编辑态：先用一个不可见的同尺寸占位撑住原宽度，输入框绝对定位覆盖在上面，
                   这样点击前后列宽与其它列位置都不会移动 -->
              <template v-if="editingHonorId === it.id">
                <span class="aw-inline-text aw-inline-ghost" aria-hidden="true">{{ textOfItem(it, 'honor') || '—' }}</span>
                <input
                  v-model="honorDraft"
                  class="aw-inline-input"
                  type="text"
                  placeholder="如 优秀学生"
                  @keydown.enter.prevent="commitHonor(it)"
                  @keydown.esc.prevent="cancelHonor"
                  @blur="commitHonor(it)"
                />
              </template>
              <span v-else class="aw-inline-text" :class="{ 'is-empty': !textOfItem(it, 'honor') }" title="点击直接修改" @click="startEditHonor(it)">{{ textOfItem(it, 'honor') || '—' }}</span>
            </td>
            <td>{{ textOfItem(it, 'rank') || '—' }}</td>
            <td class="c-prog">
              <span class="aw-prog" :class="{ done: progressOf(it).filled === progressOf(it).total }">
                {{ progressOf(it).filled }}/{{ progressOf(it).total }}
              </span>
            </td>
            <td class="c-print">
              <span v-if="it.printedCount">{{ it.printedCount }} 次</span>
              <span v-else class="dim">—</span>
            </td>
            <td class="c-act">
              <button class="aw-link" @click="openEdit(it)">编辑</button>
              <button class="aw-link" @click="single = it">预览</button>
              <button class="aw-link" @click="store.moveItem(batch.id, it.id, -1)">↑</button>
              <button class="aw-link" @click="store.moveItem(batch.id, it.id, 1)">↓</button>
              <button class="aw-link danger" @click="removeItem(it)">删除</button>
            </td>
          </tr>
          <tr v-if="rowDrag.active && rowDrag.target >= displayItems.length" class="aw-drop-last">
            <td colspan="9"></td>
          </tr>
          <tr v-if="displayItems.length === 0">
            <td colspan="9" class="aw-empty-cell">
              名单为空：用上方「快速添加」「按班级添加」，或添加家长/其他
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 统计条（名单全量显示，不分页） -->
    <div class="aw-pager">
      <span class="dim">
        {{ query.trim() ? '筛选出 ' + displayItems.length + ' 条 / ' : '' }}共 {{ total }} 条
        <template v-if="sortKey">・按「{{ sortLabel(sortKey) }}」{{ sortDir === 1 ? '升序' : '降序' }}排列</template>
        <template v-else>・可点表头排序，或长按 # 序号拖动整行</template>
      </span>
      <span class="spacer"></span>
      <button v-if="total > 0" class="btn btn-sm danger" @click="clearAll">清空名单</button>
    </div>

    <!-- 按班级添加 -->
    <AwardModal v-if="addOpen" title="按班级添加学生" width="min(760px, 94vw)" @close="addOpen = false">
      <div class="aw-add-filter">
        <select v-model="addGrade" class="aw-select">
          <option value="">全部年级</option>
          <option v-for="g in grades" :key="g" :value="g">{{ g }}</option>
        </select>
        <select v-model="addClass" class="aw-select">
          <option value="">全部班级</option>
          <option v-for="c in classesOfGrade" :key="c" :value="c">{{ c }}</option>
        </select>
        <input v-model="addQuery" class="aw-input" type="text" placeholder="姓名/首字母" />
        <button class="btn btn-sm" @click="selectAllCandidates">全选</button>
        <button class="btn btn-sm" @click="clearSelection">清空选择</button>
        <span class="dim">已选 {{ addSelectedCount }} 人</span>
      </div>
      <div class="aw-cand-tip">
        同一学生可重复添加（如同时获「班委」「优秀学生」「体育」「艺术」等奖项）：已在名单的学生仍可勾选，会追加为新的一条。
      </div>
      <div class="aw-cand-list">
        <div
          v-for="c in addCandidates"
          :key="c.student.idNumber || c.student.name"
          class="aw-cand"
          :class="{ added: c.added, selected: addSelected.indexOf(c.student.idNumber || '') >= 0 }"
          @click="toggleAdd(c.student.idNumber)"
        >
          <span class="aw-cand-check" :class="{ on: addSelected.indexOf(c.student.idNumber || '') >= 0 }">{{ addSelected.indexOf(c.student.idNumber || '') >= 0 ? '✓' : '' }}</span>
          <span class="aw-cand-name">{{ c.student.name }}</span>
          <span class="aw-cand-cls">{{ studentClassLabel(c.student) }}</span>
          <span v-if="c.student.idNumber" class="aw-cand-id dim">{{ c.student.idNumber }}</span>
          <span v-if="c.added" class="aw-cand-flag">已在本批次 {{ c.count }} 条</span>
        </div>
        <div v-if="addCandidates.length === 0" class="aw-empty-cell">
          没有符合条件的学生。若系统还没有学生名单，请先在「基础信息」导入。
        </div>
      </div>
      <div class="aw-add-override">
        <label>本次添加的荣誉称号</label>
        <input v-model="addHonor" class="aw-input" type="text" placeholder="留空则用批次默认值" />
        <label>名次</label>
        <input v-model="addRank" class="aw-input" type="text" placeholder="留空则用批次默认值" />
      </div>
      <template #footer>
        <button class="btn" @click="addOpen = false">取消</button>
        <button class="btn btn-primary" @click="confirmAdd">添加 {{ addSelectedCount }} 人</button>
      </template>
    </AwardModal>

    <!-- 添加家长/其他 -->
    <AwardModal v-if="customOpen" title="添加家长 / 其他获奖人" width="440px" @close="customOpen = false">
      <label class="aw-form-label">获奖人姓名</label>
      <input v-model="customName" class="aw-form-input" type="text" placeholder="如 张某某（家长）" />
      <label class="aw-form-label">类型</label>
      <select v-model="customType" class="aw-form-input">
        <option value="parent">家长</option>
        <option value="other">其他（嘉宾、教师、社会人士等）</option>
      </select>
      <label class="aw-form-label">称谓（印在姓名后）</label>
      <select v-model="customTitle" class="aw-form-input">
        <option v-for="t in AWARD_TITLES" :key="t.value" :value="t.value">{{ t.label }}</option>
      </select>
      <p class="aw-tip">家长需称「先生 / 女士」请在此选择，默认按类型显示为「姓名家长」；学生自动为「姓名同学」。</p>
      <p class="aw-tip">手填行不关联学生名单，班级为空，其余字段取批次默认值，可在列表里继续编辑。</p>
      <template #footer>
        <button class="btn" @click="customOpen = false">取消</button>
        <button class="btn btn-primary" @click="confirmCustom">添加</button>
      </template>
    </AwardModal>

    <!-- 编辑单张 -->
    <AwardModal v-if="editing" title="编辑奖状内容" width="min(780px, 94vw)" @close="editing = null">
      <div class="aw-edit-top">
        <div class="aw-edit-recipient">
          <label class="aw-form-label">获奖人</label>
          <input v-model="editDraft.recipient" class="aw-form-input" type="text" />
        </div>
        <div>
          <label class="aw-form-label">类型</label>
          <select v-model="editDraft.recipientType" class="aw-form-input" @change="onEditTypeChange">
            <option value="student">学生</option>
            <option value="parent">家长</option>
            <option value="other">其他</option>
          </select>
        </div>
        <div>
          <label class="aw-form-label">称谓</label>
          <select v-model="editDraft.recipientTitle" class="aw-form-input">
            <option v-for="t in AWARD_TITLES" :key="t.value" :value="t.value">{{ t.label }}</option>
          </select>
        </div>
        <div class="aw-edit-search">
          <label class="aw-form-label">从学生名单选取（可选）</label>
          <input v-model="editStuQuery" class="aw-form-input" type="text" placeholder="姓名或首字母" />
          <div v-if="editStuResults.length" class="aw-quick-list inline">
            <div v-for="s in editStuResults" :key="s.idNumber || s.name" class="aw-quick-item" @click="pickEditStudent(s)">
              <span class="aw-quick-name">{{ s.name }}</span>
              <span class="aw-quick-cls">{{ studentClassLabel(s) }}</span>
            </div>
          </div>
        </div>
      </div>
      <div class="aw-edit-grid">
        <div v-for="m in fieldOrder" :key="m.key" class="aw-edit-field" :class="{ wide: m.multiline }">
          <label class="aw-form-label">{{ m.label }}</label>
          <textarea v-if="m.multiline" v-model="editDraft.values[m.key]" class="aw-form-input" rows="2" :placeholder="m.placeholder"></textarea>
          <input v-else v-model="editDraft.values[m.key]" class="aw-form-input" type="text" :placeholder="m.placeholder" />
        </div>
        <div class="aw-edit-field wide">
          <label class="aw-form-label">备注（仅内部记录，不打印）</label>
          <input v-model="editDraft.remark" class="aw-form-input" type="text" placeholder="如 补发、家长代领" />
        </div>
      </div>
      <template #footer>
        <button class="btn" @click="editing = null">取消</button>
        <button class="btn btn-primary" @click="saveEdit">保存</button>
      </template>
    </AwardModal>

    <!-- 批量填充 -->
    <AwardModal v-if="bulkOpen" title="批量填充占位词" width="min(720px, 94vw)" @close="bulkOpen = false">
      <p class="aw-tip">对全部 {{ total }} 张生效。评语、鼓励语支持换行；留空表示该字段不参与填充。</p>
      <div class="aw-edit-grid">
        <div v-for="m in fieldOrder" :key="m.key" class="aw-edit-field" :class="{ wide: m.multiline }">
          <label class="aw-form-label">{{ m.label }}</label>
          <textarea v-if="m.multiline" v-model="bulk[m.key]" class="aw-form-input" rows="2" :placeholder="m.placeholder"></textarea>
          <input v-else v-model="bulk[m.key]" class="aw-form-input" type="text" :placeholder="m.placeholder" />
        </div>
      </div>
      <div class="aw-bulk-opts">
        <label class="aw-check"><input v-model="bulkOnlyEmpty" type="checkbox" /> 只填充空字段（不覆盖已填写内容）</label>
        <label class="aw-check"><input v-model="bulkAsDefault" type="checkbox" /> 同时保存为批次默认值（后续加人自动带上）</label>
      </div>
      <template #footer>
        <button class="btn" @click="bulkOpen = false">取消</button>
        <button class="btn btn-primary" @click="confirmBulk">批量填充</button>
      </template>
    </AwardModal>

    <!-- 批量导入荣誉称号 -->
    <AwardModal v-if="importOpen" title="批量导入荣誉称号" width="min(700px, 94vw)" @close="importOpen = false">
      <div class="aw-import">
        <p class="aw-import-lead">
          每行一条，写成「<b>姓名 荣誉称号</b>」。姓名和称号之间用空格、Tab、逗号（, ，）、顿号、冒号、竖线都行；
          行首的序号（如 <b>1.</b>）和 Excel 复制带出的引号会自动忽略，空行与 <b>#</b> 开头的行会跳过。
        </p>
        <textarea
          v-model="importText"
          class="aw-input aw-import-text"
          rows="10"
          spellcheck="false"
          placeholder="张三 优秀学生&#10;李四，学习标兵&#10;王五	劳动之星&#10;1. 赵六、体育之星&#10;张建国先生 优秀家长"
        ></textarea>

        <!-- 名单外姓名的默认类型（导入家长/来宾时不用逐条改） -->
        <div class="aw-import-newtype">
          <span class="aw-import-newtype-label">名单外的姓名按</span>
          <div class="aw-seg">
            <button
              v-for="o in NEW_TYPE_OPTIONS"
              :key="o.v"
              type="button"
              class="aw-seg-btn"
              :class="{ active: importNewType === o.v }"
              :title="o.hint"
              @click="importNewType = o.v"
            >{{ o.label }}</button>
          </div>
          <span v-if="importNewType === 'parent' || importNewType === 'other'" class="aw-import-title">
            称谓
            <select v-model="importNewTitle" class="aw-form-input aw-import-title-select">
              <option v-for="t in NEW_TITLE_OPTIONS" :key="t.v" :value="t.v">{{ t.label }}</option>
            </select>
          </span>
          <span class="aw-import-newtype-hint">{{ importNewTypeHint }}</span>
        </div>

        <div class="aw-import-stat">
          <span>识别 <b>{{ importSummary.rows }}</b> 行</span>
          <span class="ok">可导入 <b>{{ importSummary.ok }}</b> 条</span>
          <span v-if="importSummary.update" class="ok">更新 <b>{{ importSummary.update }}</b> 条</span>
          <span v-if="importSummary.create" class="ok">新增 <b>{{ importSummary.create }}</b> 张（按{{ importNewTypeLabel }}）</span>
          <span v-if="importSummary.errors" class="warn">格式问题 <b>{{ importSummary.errors }}</b> 行</span>
        </div>
        <div v-if="importSummary.newNames || importSummary.errors" class="aw-import-issues">
          <p v-if="importSummary.newNames"><b>名单外新增（{{ importSummary.newNames }} 人，按{{ importNewTypeLabel }}类型）：</b>{{ importIssues.newNames }}</p>
          <p v-if="importSummary.errors"><b>格式无法识别：</b>{{ importIssues.errorText }}</p>
          <p class="dim">命中名单的行只改荣誉称号，其它字段（评语、名次等）保持不动；同名多张按名单顺序依次分配，超出张数的会追加新奖状。</p>
        </div>
      </div>
      <template #footer>
        <button class="btn btn-sm" @click="importOpen = false">取消</button>
        <button class="btn btn-primary btn-sm" :disabled="!importSummary.ok" @click="doImportHonor">导入 {{ importSummary.ok }} 条</button>
      </template>
    </AwardModal>

    <!-- 打印面板 -->
    <AwardModal v-if="printOpen" title="打印 / 导出 PDF" width="min(1040px, 96vw)" @close="printOpen = false">
      <div class="aw-print-bar">
        <label class="aw-radio"><input v-model="printMode" type="radio" value="all" /> 全部（{{ total }} 张）</label>
        <label class="aw-radio"><input v-model="printMode" type="radio" value="unprinted" :disabled="unprintedCount === 0" /> 仅未打印（{{ unprintedCount }} 张）</label>
        <label class="aw-radio"><input v-model="printMode" type="radio" value="range" /> 指定范围</label>
        <input v-if="printMode === 'range'" v-model.number="printFrom" type="number" min="1" :max="total" class="aw-num" />
        <span v-if="printMode === 'range'">至</span>
        <input v-if="printMode === 'range'" v-model.number="printTo" type="number" min="1" :max="total" class="aw-num" />
        <span class="spacer"></span>
        <span class="aw-print-count">将输出 <b>{{ printItems.length }}</b> 张</span>
        <span v-if="printMissing > 0" class="aw-warn-tip">其中 {{ printMissing }} 张缺获奖人</span>
      </div>

      <div class="aw-print-preview">
        <div v-for="(it, i) in printItems" :key="it.id" class="aw-print-cell">
          <div class="aw-print-no">{{ (printMode === 'range' ? (printFrom || 1) - 1 : 0) + i + 1 }}</div>
          <AwardCard v-if="template" :template="template" :item="it" :scale="printScale" :show-background="true" :show-placeholder="false" />
        </div>
        <div v-if="printItems.length === 0" class="aw-empty-cell">没有可打印的奖状</div>
      </div>

      <p class="aw-tip">
        打印与 PDF 均<b>不输出底图</b>（白底黑字），纸张尺寸 {{ template ? template.widthMm + '×' + template.heightMm + 'mm' : '' }}，一张一页。
        {{ androidShell
          ? '安卓版点「存为 PDF」会打开系统打印服务，在「目标 / 打印机」里选「另存为 PDF」即可保存。'
          : '桌面版导出的是矢量 PDF：文字可选中、边缘清晰、体积小；网页版请在弹窗里按提示选「另存为 PDF」。' }}
        预览中的底图仅用于核对位置。
      </p>

      <template #footer>
        <button class="btn" @click="printOpen = false">关闭</button>
        <button v-if="!androidShell" class="btn" @click="doPreview">在新窗口预览</button>
        <button class="btn" @click="doExportPDF">{{ androidShell ? '存为 PDF' : '导出 PDF（矢量）' }}</button>
        <button class="btn btn-primary" @click="doPrint">直接打印</button>
      </template>
    </AwardModal>

    <!-- 网页版导出 PDF：说明 + 两条路径 -->
    <AwardModal v-if="pdfGuide" title="导出 PDF" width="min(620px, 94vw)" @close="pdfGuide = false">
      <div class="aw-pdf-guide">
        <p class="aw-pdf-guide-lead">
          建议导出<b>矢量 PDF</b>：文字是可选中的文本，不是图片，打印时按打印机分辨率重新渲染，边缘清晰不发虚；
          20 页奖状通常只有几百 KB（图片版往往几 MB）。
        </p>
        <p>当前是在浏览器里打开本系统：浏览器不允许网页直接生成 PDF，可以借打印对话框的「另存为 PDF」得到矢量 PDF：</p>
        <ol class="aw-pdf-guide-steps">
          <li>点下面的「打开打印窗口」；</li>
          <li>在打印对话框的「目标 / 打印机」里选 <b>另存为 PDF</b>（Windows 上也有「Microsoft Print to PDF」）；</li>
          <li>点「保存」，选好位置即可。</li>
        </ol>
        <p class="dim">
          用桌面版（安装版 / 便携版 exe）打开本系统，点「导出 PDF（矢量）」则会直接弹出保存框，一步生成矢量 PDF，无需这些小步骤。
        </p>
      </div>
      <template #footer>
        <button class="btn btn-sm" @click="downloadImagePdf">下载图片版 PDF（备用）</button>
        <button class="btn btn-sm" @click="pdfGuide = false">取消</button>
        <button class="btn btn-primary btn-sm" @click="exportViaPrintWindow">打开打印窗口</button>
      </template>
    </AwardModal>

    <!-- 单张预览 -->
    <AwardModal v-if="single" title="单张预览" width="min(900px, 94vw)" @close="single = null">
      <div class="aw-single-box">
        <AwardCard v-if="template" :template="template" :item="single" :scale="singleScale" :show-background="true" :show-placeholder="false" />
      </div>
      <p class="aw-tip">底图仅预览显示。正式打印会去掉底图。</p>
      <template #footer>
        <button class="btn" @click="single = null">关闭</button>
        <button class="btn btn-primary" @click="printSingle">打印这一张</button>
      </template>
    </AwardModal>
  </div>
</template>

<style scoped>
.aw-detail { display: flex; flex-direction: column; height: 100%; min-height: 0; padding: 12px 16px; overflow: hidden; }
.aw-top { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.aw-title-input { font-size: 17px; font-weight: 600; padding: 4px 8px; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--text); min-width: 220px; max-width: 420px; font-family: inherit; }
.aw-title-input:hover, .aw-title-input:focus { border-color: var(--border); background: var(--bg-card); }
.aw-tpl-label { font-size: 12px; color: var(--text-light); }
.aw-select { padding: 5px 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg-card); color: var(--text); font-size: 12px; max-width: 320px; }
.spacer { flex: 1; }
.aw-stats { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; font-size: 12px; color: var(--text-light); padding: 8px 2px; }
.aw-stat b { font-size: 15px; color: var(--text); }
.aw-stat.warn b { color: var(--danger); }
.aw-stat.dim { color: var(--text-light); }
.aw-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-bottom: 10px; }
.aw-input { padding: 5px 9px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg-card); color: var(--text); font-size: 12px; font-family: inherit; }
.aw-quick { position: relative; width: 260px; }
.aw-quick .aw-input { width: 100%; box-sizing: border-box; }
.aw-quick-list { position: absolute; z-index: 30; left: 0; right: 0; top: 100%; margin-top: 2px; background: var(--bg-card); border: 1px solid var(--border); border-radius: 8px; box-shadow: var(--shadow-lg); overflow: hidden; }
.aw-quick-list.inline { position: static; margin-top: 4px; box-shadow: none; }
.aw-quick-item { display: flex; align-items: center; gap: 8px; padding: 6px 10px; font-size: 12px; cursor: pointer; }
.aw-quick-item:hover { background: var(--primary-light); }
.aw-quick-item.added { opacity: .85; cursor: pointer; }
.aw-quick-name { font-weight: 600; }
.aw-quick-cls { color: var(--text-light); }
.aw-quick-tag { margin-left: auto; font-size: 11px; color: var(--primary); }
.aw-search { width: 200px; }
.aw-table-wrap { flex: 0 1 auto; min-height: 0; overflow: auto; border: 1px solid var(--border); border-radius: 8px; background: var(--bg-card); }
.aw-table { width: 100%; border-collapse: collapse; font-size: 12px; min-width: 900px; }
.aw-table th { position: sticky; top: 0; z-index: 2; background: var(--bg-page); color: var(--text-light); font-weight: 600; text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); white-space: nowrap; user-select: none; }
.aw-table th.sortable { cursor: pointer; transition: background .15s, color .15s; }
.aw-table th.sortable:hover { background: var(--gray-100); color: var(--text); }
.aw-table th.sortable.active { color: var(--primary, #2563eb); background: rgba(37,99,235,.06); }
/* 排序按钮：每个可排序列表头右侧一个小方块按钮，点击循环 升序→降序→取消 */
.aw-sort {
  display: inline-flex; align-items: center; justify-content: center;
  width: 16px; height: 16px; margin-left: 5px;
  border: 1px solid var(--border); border-radius: 4px;
  font-size: 10px; line-height: 1; color: var(--text-light);
  background: var(--bg-card); vertical-align: middle;
}
.aw-table th.sortable:hover .aw-sort { border-color: var(--text-light); color: var(--text); }
.aw-table th.sortable.active .aw-sort { border-color: var(--primary, #2563eb); color: #fff; background: var(--primary, #2563eb); }
.aw-table td { padding: 8px 10px 4px; border-bottom: 1px solid var(--border); vertical-align: middle; line-height: 1.5; }
.aw-table tr:hover td { background: var(--gray-100); }
.row-warn td { background: rgba(220,38,38,.04); }
.c-no { width: 44px; color: var(--text-light); }
.aw-drag-hint { margin-left: 3px; font-size: 10px; opacity: .45; }
.aw-drag-handle { cursor: grab; touch-action: none; -webkit-user-select: none; user-select: none; font-variant-numeric: tabular-nums; }
.aw-drag-handle:active { cursor: grabbing; }
.aw-row.row-drag-src td { background: rgba(37,99,235,.10); opacity: .75; }
.aw-row.row-drop-top td { box-shadow: inset 0 2px 0 0 var(--primary, #2563eb); }
.aw-drop-last td { padding: 0; border-bottom: 0; height: 3px; background: var(--primary, #2563eb); }
body.aw-row-dragging { cursor: grabbing; -webkit-user-select: none; user-select: none; }
body.aw-row-dragging .aw-table tr:hover td { background: transparent; }
.aw-inline-text { display: inline-block; min-width: 84px; padding: 2px 6px; margin: -2px -6px; border-radius: 4px; border: 1px dashed transparent; cursor: text; transition: border-color .15s, background .15s; }
.aw-inline-text:hover { border-color: var(--border); background: var(--bg-page); }
.aw-inline-text.is-empty { color: var(--text-light); }
.aw-inline-cell { position: relative; }
.aw-inline-ghost { visibility: hidden; pointer-events: none; }
/* 编辑框绝对定位在单元格内：不参与表格列宽计算，点击前后布局零位移 */
.aw-inline-input { position: absolute; left: 4px; right: 4px; top: 3px; bottom: 3px; width: auto; min-width: 0; height: auto; box-sizing: border-box; padding: 2px 5px; border: 1px solid var(--primary, #2563eb); border-radius: 4px; background: var(--bg-page); color: var(--text); font-size: 12px; font-family: inherit; line-height: 1.3; outline: none; }
/* 批量导入弹窗 */
.aw-import { display: flex; flex-direction: column; gap: 10px; }
.aw-import-lead { margin: 0; font-size: 13px; line-height: 1.8; color: var(--text-light); }
.aw-import-lead b { color: var(--text); }
.aw-import-text { width: 100%; min-height: 190px; resize: vertical; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 13px; line-height: 1.7; white-space: pre; }
.aw-import-stat { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 12px; color: var(--text-light); }
.aw-import-stat b { color: var(--text); }
.aw-import-stat .ok b { color: var(--success, #16a34a); }
.aw-import-stat .warn b { color: var(--warning); }
.aw-import-issues { padding: 10px 12px; border-radius: 8px; background: var(--warning-light); border: 1px solid var(--warning); font-size: 12px; line-height: 1.75; }
.aw-import-issues p { margin: 2px 0; }
.aw-import-newtype { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px; font-size: 12px; color: var(--text-light); }
.aw-import-newtype-label { color: var(--text); font-weight: 600; white-space: nowrap; }
.aw-seg { display: inline-flex; padding: 2px; border-radius: 8px; background: var(--bg-page); border: 1px solid var(--border); }
.aw-seg-btn {
  border: none; background: none; color: var(--text-light); cursor: pointer;
  font-size: 12px; line-height: 1; padding: 6px 12px; border-radius: 6px; white-space: nowrap;
}
.aw-seg-btn:hover { color: var(--text); }
.aw-seg-btn.active { background: var(--primary, #2563eb); color: #fff; }
.aw-import-title { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.aw-import-title-select { height: 26px; padding: 0 6px; font-size: 12px; }
.aw-import-newtype-hint { flex: 1 0 100%; color: var(--text-light); }
.c-type { width: 62px; }
.c-prog { width: 76px; }
.c-print { width: 62px; }
.c-act { width: 190px; white-space: nowrap; }
.aw-recipient { font-weight: 600; }
.aw-remark { color: var(--warning); margin-left: 3px; font-size: 11px; }
.aw-type { font-size: 10px; padding: 1px 6px; border-radius: 8px; background: var(--gray-100); color: var(--text-light); vertical-align: middle; }
.aw-type.parent { background: var(--warning-light); color: var(--warning); }
.aw-type.other { background: var(--primary-light); color: var(--primary); }
.aw-prog { font-variant-numeric: tabular-nums; color: var(--text-light); }
.aw-prog.done { color: var(--success); }
.dim { color: var(--text-light); }
.aw-link { border: none; background: none; padding: 2px 4px; font-size: 12px; color: var(--primary); cursor: pointer; vertical-align: middle; line-height: 1.2; }
.aw-link.danger { color: var(--danger); }
.aw-link:hover { text-decoration: underline; }
.aw-empty-cell { text-align: center; color: var(--text-light); padding: 28px 10px !important; }
.aw-pager { display: flex; align-items: center; gap: 6px; padding-top: 8px; font-size: 12px; flex-wrap: wrap; }
.aw-form-label { display: block; font-size: 12px; color: var(--text-light); margin: 8px 0 4px; }
.aw-form-input { width: 100%; box-sizing: border-box; padding: 6px 9px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg-page); color: var(--text); font-size: 13px; font-family: inherit; resize: vertical; }
.aw-tip { font-size: 11px; color: var(--text-light); line-height: 1.7; margin: 8px 0 0; }
.aw-pdf-guide { font-size: 13px; line-height: 1.8; color: var(--text); }
.aw-pdf-guide p { margin: 0 0 8px; }
.aw-pdf-guide-lead { padding: 10px 12px; border-radius: 8px; background: rgba(37,99,235,.06); border: 1px solid rgba(37,99,235,.18); }
.aw-pdf-guide-steps { margin: 0 0 8px; padding-left: 20px; }
.aw-pdf-guide-steps li { margin: 4px 0; }
.aw-pdf-guide b { color: var(--primary, #2563eb); }
.aw-add-filter { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
.aw-cand-list { max-height: 320px; overflow: auto; border: 1px solid var(--border); border-radius: 8px; }
.aw-cand { display: flex; align-items: center; gap: 10px; padding: 5px 10px; font-size: 12px; cursor: pointer; border-bottom: 1px solid var(--border); }
.aw-cand:hover { background: var(--gray-100); }
.aw-cand.selected { background: var(--primary-light); }
.aw-cand.added { cursor: pointer; }
.aw-cand-tip { margin: 6px 0; font-size: 11px; color: var(--text-light); line-height: 1.5; }
.aw-cand-check {
  flex: 0 0 15px; width: 15px; height: 15px; line-height: 13px; text-align: center;
  border: 1px solid var(--border); border-radius: 3px; font-size: 12px; color: transparent;
}
.aw-cand-check.on { background: var(--primary); border-color: var(--primary); color: #fff; }
.aw-cand-name { font-weight: 600; width: 90px; }
.aw-cand-cls { width: 110px; color: var(--text-light); }
.aw-cand-id { font-size: 11px; }
.aw-cand-flag { margin-left: auto; font-size: 11px; color: var(--text-light); }
.aw-cand.added .aw-cand-flag { color: var(--primary); font-weight: 600; }
.aw-same-flag { margin-left: 4px; padding: 0 4px; font-size: 10px; border-radius: 3px; background: var(--primary-light); color: var(--primary); white-space: nowrap; }
.aw-add-override { display: grid; grid-template-columns: 130px 1fr 60px 1fr; gap: 8px; align-items: center; margin-top: 10px; }
.aw-add-override label { font-size: 12px; color: var(--text-light); }
.aw-edit-top { display: grid; grid-template-columns: 1.2fr .7fr 1.4fr; gap: 10px; }
.aw-edit-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 12px; margin-top: 4px; }
.aw-edit-field.wide { grid-column: 1 / -1; }
.aw-bulk-opts { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
.aw-check { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--text-light); }
.aw-print-bar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; font-size: 12px; margin-bottom: 10px; }
.aw-radio { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
.aw-num { width: 64px; padding: 4px 6px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg-page); color: var(--text); }
.aw-print-count b { color: var(--primary); font-size: 14px; }
.aw-warn-tip { color: var(--danger); }
.aw-print-preview { display: flex; flex-wrap: wrap; gap: 14px; max-height: 52vh; overflow: auto; padding: 10px; background: var(--bg-page); border-radius: 8px; }
.aw-print-cell { display: flex; flex-direction: column; align-items: center; gap: 4px; }
.aw-print-no { font-size: 10px; color: var(--text-light); }
.aw-single-box { display: flex; justify-content: center; overflow: auto; padding: 6px; }
.btn.small, .btn.btn-sm { padding: 3px 10px; font-size: 12px; }
.btn.danger { color: var(--danger); border-color: var(--danger); }

@media (max-width: 900px) {
  .aw-detail { padding: 8px 10px; }
  .aw-title-input { min-width: 0; flex: 1 1 140px; font-size: 15px; }
  .aw-tpl-label, .aw-top .spacer { display: none; }
  .aw-select { flex: 1 1 200px; max-width: 100%; }
  .aw-quick { width: 100%; }
  .aw-search { width: 100%; }
  .aw-edit-top { grid-template-columns: 1fr; }
  .aw-edit-grid { grid-template-columns: 1fr; }
  .aw-add-override { grid-template-columns: 1fr; }
  .aw-table { min-width: 760px; }
  .aw-print-preview { max-height: 46vh; }
}
</style>
