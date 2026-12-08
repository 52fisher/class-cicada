import { defineStore } from 'pinia'
import { ref } from 'vue'
import { STORAGE_KEYS, AUTOSAVE_INTERVAL } from '../../../shared/types/constant'
import { saveModuleData, loadModuleData } from '../../../shared/utils/storage'
import { toLocalDateTimeString } from '../../../shared/utils/formatHelper'
import type { Student } from '../../../shared/types/student'
import { useStudentStore } from '../../../shared/store/useStudentStore'
import { genAwardId, FIELD_META } from '../types'
import type {
  AwardTemplate, AwardBatch, AwardItem, AwardData, AwardFieldKey, AwardRecipientType
} from '../types'
import { createDefaultTemplate, cloneTemplate } from '../utils/templateFactory'
import { awardBgKey, putImage, putImageSilent, getImage, removeImage } from '../../../shared/utils/imageStore'

/** 默认颁发单位（留空，由使用者在模板里自行填写） */
export const DEFAULT_ISSUER = ''

/** 中文日期：2026年11月22日 */
export function chineseToday(): string {
  const d = new Date()
  return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日'
}

/** 学生年级班级展示（classNo 已带「班」则不重复） */
export function studentClassLabel(s: Student): string {
  const g = s.grade || ''
  let c = s.classNo || ''
  if (c && !/班/.test(c)) c += '班'
  return g + c
}

/**
 * 新批次的默认值
 *
 * 颁发单位默认留空：奖状单位由用户按批次填写；若预填校名，配合「只填充空字段」会让
 * 颁发单位永远填不进去（默认值占住了空位），也容易把别的单位印错。
 * 落款日期默认今天，批量填充时仍可覆盖（见 applyValues 的「等同于默认值即可覆盖」规则）。
 */
export function defaultBatchValues(): Record<string, string> {
  return {
    honor: '',
    rank: '',
    comment: '',
    encouragement: '',
    issuer: '',
    date: chineseToday()
  }
}

export const useAwardStore = defineStore('award', function() {
  const studentStore = useStudentStore()

  const templates = ref<AwardTemplate[]>([])
  const batches = ref<AwardBatch[]>([])

  /** 初始化（首次使用自动建一个默认模板，避免空白无从下手） */
  function init() {
    const data = loadModuleData<AwardData>(STORAGE_KEYS.award)
    const tpls = data && Array.isArray(data.templates) ? data.templates : []
    const bts = data && Array.isArray(data.batches) ? data.batches : []
    templates.value = tpls.map(function(t) {
      return {
        ...t,
        widthMm: Number(t.widthMm) || 297,
        heightMm: Number(t.heightMm) || 210,
        background: t.background || '',
        backgroundOpacity: typeof t.backgroundOpacity === 'number' ? t.backgroundOpacity : 1,
        fields: Array.isArray(t.fields) ? t.fields : []
      }
    })
    batches.value = bts.map(function(b) {
      return {
        ...b,
        defaults: b.defaults || defaultBatchValues(),
        items: Array.isArray(b.items) ? b.items : []
      }
    })
    if (templates.value.length === 0) {
      templates.value = [createDefaultTemplate()]
      triggerAutoSave()
    }
    void hydrateBackgrounds()
  }

  /**
   * 底图水合：底图已迁 IndexedDB，localStorage 里的模板只剩 backgroundKey。
   * 打开奖状模块时按 key 读回 dataURL 挂到 template.background，
   * 画布、预览、导出链路继续用同一份内存值，不用改渲染层。
   */
  async function hydrateBackgrounds() {
    let legacyMigrated = false
    for (const t of templates.value) {
      if (t.backgroundKey && !t.background) {
        try {
          const dataUrl = await getImage(t.backgroundKey)
          if (dataUrl) t.background = dataUrl
        } catch (err) {
          console.warn('[奖状] 底图读取失败，下次保存会重试', err)
        }
      }
      // 旧版本把 dataURL 直接塞在 background 里：搬到 IDB 并落一次盘
      if (!t.backgroundKey && t.background && t.background.startsWith('data:')) {
        const key = awardBgKey(t.id)
        try {
          await putImage(key, t.background)
          t.backgroundKey = key
          legacyMigrated = true
        } catch (err) {
          // 写入失败就保留内联底图，绝不丢图；下次保存再试
          console.warn('[奖状] 底图迁移 IndexedDB 失败，暂时保留在 localStorage', err)
        }
      }
    }
    if (legacyMigrated) triggerAutoSave()
  }

  // ===== 模板 CRUD =====
  function templateById(id: string): AwardTemplate | null {
    return templates.value.find(function(t) { return t.id === id }) || null
  }

  function createTemplate(name?: string, widthMm?: number, heightMm?: number): AwardTemplate {
    const t = createDefaultTemplate(name, widthMm, heightMm)
    templates.value.push(t)
    triggerAutoSave()
    return t
  }

  function updateTemplate(id: string, patch: Partial<AwardTemplate>) {
    const t = templateById(id)
    if (!t) return
    if ('name' in patch) t.name = patch.name || t.name
    if ('widthMm' in patch) t.widthMm = Math.max(30, Number(patch.widthMm) || t.widthMm)
    if ('heightMm' in patch) t.heightMm = Math.max(30, Number(patch.heightMm) || t.heightMm)
    if ('background' in patch) {
      const v = patch.background || ''
      t.background = v
      if (!v) {
        // 清空底图：连 IDB 里的旧图一起删（并登记待同步删除）
        const oldKey = t.backgroundKey
        t.backgroundKey = ''
        if (oldKey) void removeImage(oldKey)
      } else if (v.startsWith('data:')) {
        const key = awardBgKey(t.id)
        t.backgroundKey = key
        void putImage(key, v)
      }
    }
    if ('backgroundOpacity' in patch) t.backgroundOpacity = Math.min(1, Math.max(0, Number(patch.backgroundOpacity)))
    if (patch.fields) t.fields = patch.fields
    t.updatedAt = toLocalDateTimeString()
    triggerAutoSave()
  }

  function duplicateTemplate(id: string): AwardTemplate | null {
    const src = templateById(id)
    if (!src) return null
    const copy = cloneTemplate(src)
    if (src.background) {
      copy.backgroundKey = awardBgKey(copy.id)
      copy.background = src.background
      void putImage(copy.backgroundKey, src.background)
    }
    templates.value.push(copy)
    triggerAutoSave()
    return copy
  }

  /** 删除模板：被批次引用时拒绝（避免批次打不开） */
  function deleteTemplate(id: string): { ok: boolean; reason?: string } {
    const used = batches.value.filter(function(b) { return b.templateId === id }).length
    if (used > 0) return { ok: false, reason: '还有 ' + used + ' 个批次在用这个模板，请先切换或删除对应批次' }
    const idx = templates.value.findIndex(function(t) { return t.id === id })
    if (idx < 0) return { ok: false, reason: '模板不存在' }
    const bgKey = templates.value[idx].backgroundKey
    templates.value.splice(idx, 1)
    if (bgKey) void removeImage(bgKey)
    if (templates.value.length === 0) templates.value.push(createDefaultTemplate())
    triggerAutoSave()
    return { ok: true }
  }

  // ===== 批次 CRUD =====
  function batchById(id: string): AwardBatch | null {
    return batches.value.find(function(b) { return b.id === id }) || null
  }

  function createBatch(title: string, templateId?: string): AwardBatch {
    const b: AwardBatch = {
      id: genAwardId('awb'),
      title: title || '奖状批次',
      templateId: templateId || (templates.value[0] ? templates.value[0].id : ''),
      createdAt: toLocalDateTimeString(),
      updatedAt: toLocalDateTimeString(),
      defaults: defaultBatchValues(),
      items: []
    }
    batches.value.push(b)
    triggerAutoSave()
    return b
  }

  function updateBatch(id: string, patch: Partial<AwardBatch>) {
    const b = batchById(id)
    if (!b) return
    if ('title' in patch) b.title = patch.title || b.title
    if ('templateId' in patch) b.templateId = patch.templateId || b.templateId
    if (patch.defaults) b.defaults = { ...b.defaults, ...patch.defaults }
    if (patch.lastPrint) b.lastPrint = patch.lastPrint
    b.updatedAt = toLocalDateTimeString()
    triggerAutoSave()
  }

  function deleteBatch(id: string) {
    const idx = batches.value.findIndex(function(b) { return b.id === id })
    if (idx < 0) return
    batches.value.splice(idx, 1)
    triggerAutoSave()
  }

  /** 复制批次：沿用名单、默认值与模板，打印记录清零 */
  function duplicateBatch(id: string): AwardBatch | null {
    const src = batchById(id)
    if (!src) return null
    const copy: AwardBatch = JSON.parse(JSON.stringify(src)) as AwardBatch
    copy.id = genAwardId('awb')
    copy.title = src.title + '（副本）'
    copy.createdAt = toLocalDateTimeString()
    copy.updatedAt = toLocalDateTimeString()
    copy.lastPrint = undefined
    copy.items = copy.items.map(function(it) {
      return { ...it, id: genAwardId('awi'), printedCount: 0, lastPrintedAt: '' }
    })
    batches.value.push(copy)
    triggerAutoSave()
    return copy
  }

  // ===== 名单（items） =====

  /** 由学生生成一行：获奖人取姓名，班级取学生年级班级，其余取批次默认值 */
  function buildItemFromStudent(s: Student, defaults: Record<string, string>): AwardItem {
    const values: Record<string, string> = {}
    ;(Object.keys(FIELD_META) as AwardFieldKey[]).forEach(function(k) {
      if (k === 'recipient') return
      values[k] = ''
    })
    values.className = studentClassLabel(s)
    values.honor = defaults.honor || ''
    values.rank = defaults.rank || ''
    values.comment = defaults.comment || ''
    values.encouragement = defaults.encouragement || ''
    values.issuer = defaults.issuer || ''
    values.date = defaults.date || chineseToday()
    return {
      id: genAwardId('awi'),
      studentId: s.idNumber || '',
      recipient: s.name || '',
      recipientType: 'student',
      values,
      printedCount: 0,
      lastPrintedAt: '',
      remark: ''
    }
  }

  /** 批量加学生（允许同一学生重复添加：一人可凭不同奖项获多张奖状） */
  function addStudents(batchId: string, students: Student[], overrides?: Record<string, string>): number {
    const b = batchById(batchId)
    if (!b) return 0
    let added = 0
    for (const s of students) {
      if (!s) continue
      const item = buildItemFromStudent(s, b.defaults)
      if (overrides) {
        for (const k of Object.keys(overrides)) {
          if (k === 'recipient') item.recipient = overrides[k]
          else item.values[k] = overrides[k]
        }
      }
      b.items.push(item)
      added++
    }
    if (added > 0) {
      b.updatedAt = toLocalDateTimeString()
      triggerAutoSave()
    }
    return added
  }

  /** 手动加一行（家长 / 其他颁奖对象；title 为称谓，空则按类型自动） */
  function addCustomItem(batchId: string, recipient: string, type: AwardRecipientType, title?: string): AwardItem | null {
    const b = batchById(batchId)
    if (!b) return null
    const item = buildItemFromStudent(
      { grade: '', classNo: '' } as unknown as Student,
      b.defaults
    )
    item.studentId = ''
    item.recipient = recipient || ''
    item.recipientType = type || 'other'
    item.recipientTitle = String(title || '')
    item.values.className = ''
    b.items.push(item)
    b.updatedAt = toLocalDateTimeString()
    triggerAutoSave()
    return item
  }

  function updateItem(batchId: string, itemId: string, patch: Partial<AwardItem>) {
    const b = batchById(batchId)
    if (!b) return
    const it = b.items.find(function(x) { return x.id === itemId })
    if (!it) return
    if ('recipient' in patch) it.recipient = patch.recipient || ''
    if ('recipientType' in patch) it.recipientType = patch.recipientType || 'student'
    if ('recipientTitle' in patch) it.recipientTitle = patch.recipientTitle || ''
    if ('studentId' in patch) it.studentId = patch.studentId || ''
    if ('remark' in patch) it.remark = patch.remark || ''
    if (patch.values) it.values = { ...it.values, ...patch.values }
    b.updatedAt = toLocalDateTimeString()
    triggerAutoSave()
  }

  function removeItems(batchId: string, itemIds: string[]) {
    const b = batchById(batchId)
    if (!b) return
    const set = new Set(itemIds)
    b.items = b.items.filter(function(x) { return !set.has(x.id) })
    b.updatedAt = toLocalDateTimeString()
    triggerAutoSave()
  }

  function clearItems(batchId: string) {
    const b = batchById(batchId)
    if (!b) return
    b.items = []
    b.updatedAt = toLocalDateTimeString()
    triggerAutoSave()
  }

  /**
   * 批量填充默认值（onlyEmpty=true 时只补空字段）
   *
   * 「只补空」口径：空值，或当前值仍等于批次默认值（默认值是系统预填的，不算用户填过），
   * 都允许写入。否则预填的颁发单位/落款日期会占住空位，导致批量填充覆盖不了。
   */
  function applyValues(batchId: string, values: Record<string, string>, onlyEmpty: boolean, itemIds?: string[]) {
    const b = batchById(batchId)
    if (!b) return 0
    const set = itemIds && itemIds.length > 0 ? new Set(itemIds) : null
    const base = b.defaults || {}
    let touched = 0
    for (const it of b.items) {
      if (set && !set.has(it.id)) continue
      let changed = false
      for (const k of Object.keys(values)) {
        const v = values[k]
        if (v === undefined) continue
        const cur = k === 'recipient' ? it.recipient : (it.values[k] || '')
        const fromDefault = base[k] !== undefined && String(cur) === String(base[k] || '')
        if (onlyEmpty && String(cur).trim() !== '' && !fromDefault) continue
        if (k === 'recipient') it.recipient = v
        else it.values[k] = v
        changed = true
      }
      if (changed) touched++
    }
    if (touched > 0) {
      b.updatedAt = toLocalDateTimeString()
      triggerAutoSave()
    }
    return touched
  }

  /** 记录打印（按张累计次数与时间） */
  function markPrinted(batchId: string, itemIds: string[]) {
    const b = batchById(batchId)
    if (!b) return
    const set = new Set(itemIds)
    const at = toLocalDateTimeString()
    for (const it of b.items) {
      if (!set.has(it.id)) continue
      it.printedCount = (it.printedCount || 0) + 1
      it.lastPrintedAt = at
    }
    b.updatedAt = at
    triggerAutoSave()
  }

  /** 调整顺序（上移/下移） */
  function moveItem(batchId: string, itemId: string, delta: -1 | 1) {
    const b = batchById(batchId)
    if (!b) return
    const i = b.items.findIndex(function(x) { return x.id === itemId })
    const j = i + delta
    if (i < 0 || j < 0 || j >= b.items.length) return
    const tmp = b.items[i]
    b.items[i] = b.items[j]
    b.items[j] = tmp
    b.updatedAt = toLocalDateTimeString()
    triggerAutoSave()
  }

  /**
   * 拖拽重排：把第 from 项插到「第 insertBefore 项之前」（insertBefore = 项数表示移到末尾）
   * 行拖拽用这一个入口，避免逐次 moveItem 造成多次落盘。
   */
  function reorderItems(batchId: string, from: number, insertBefore: number) {
    const b = batchById(batchId)
    if (!b) return
    const arr = b.items
    if (from < 0 || from >= arr.length) return
    const target = Math.max(0, Math.min(arr.length, insertBefore))
    if (target === from || target === from + 1) return
    const [item] = arr.splice(from, 1)
    const idx = target > from ? target - 1 : target
    arr.splice(idx, 0, item)
    b.updatedAt = toLocalDateTimeString()
    triggerAutoSave()
  }

  // ===== 自动保存 =====
  let autoSaveTimer: ReturnType<typeof setInterval> | null = null

  /** 保存序号：异步剥离底图可能乱序完成，只让最后一次快照落盘 */
  let saveSeq = 0

  /**
   * 自动保存（同步入口，内部异步落盘）。
   *
   * 关键改动：奖状底图不再写进 localStorage。持久化的模板里 background 置空、
   * 只留 backgroundKey，底图本体写 IndexedDB。这样一份 500 KB 的底图不会再被
   * 15 份本地历史快照反复复制，也不会占用 5 MB 的 localStorage 配额。
   */
  function triggerAutoSave() {
    void persistAward()
  }

  async function persistAward() {
    const seq = ++saveSeq
    const payload: AwardTemplate[] = []
    for (const t of templates.value) {
      let key = t.backgroundKey || ''
      let stripped = true
      if (t.background && t.background.startsWith('data:')) {
        const candidate = key || awardBgKey(t.id)
        try {
          await putImageSilent(candidate, t.background)
          key = candidate
          t.backgroundKey = candidate
        } catch (err) {
          // 写 IDB 失败：保留内联底图，宁可占配额也不能让底图消失
          console.warn('[奖状] 底图写入 IndexedDB 失败，本次保留内联底图', err)
          key = ''
          stripped = false
        }
      }
      payload.push({ ...t, background: stripped ? '' : t.background, backgroundKey: key })
    }
    if (seq !== saveSeq) return // 已有更新的保存排队，丢弃这次旧快照
    saveModuleData(STORAGE_KEYS.award, { templates: payload, batches: batches.value } as AwardData)
  }

  function startAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    autoSaveTimer = setInterval(triggerAutoSave, AUTOSAVE_INTERVAL)
    window.addEventListener('beforeunload', triggerAutoSave)
  }

  function stopAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    window.removeEventListener('beforeunload', triggerAutoSave)
  }

  /** 确保学生数据可用（详情页添加学生时调用） */
  function ensureStudents() {
    if (studentStore.students.length === 0) studentStore.init()
  }

  /**
   * 批量设置荣誉称号（批量导入用）：一次落盘，避免逐条 updateItem 触发多次写 localStorage
   * @returns 实际改动的条数
   */
  function bulkSetHonor(batchId: string, assignments: Array<{ itemId: string; honor: string }>) {
    const b = batchById(batchId)
    if (!b || !assignments.length) return 0
    const map = new Map<string, string>()
    assignments.forEach(function(a) { map.set(a.itemId, a.honor) })
    let changed = 0
    b.items.forEach(function(it) {
      const next = map.get(it.id)
      if (next === undefined) return
      const cur = (it.values && it.values.honor) || ''
      if (cur === next) return
      it.values = { ...it.values, honor: next }
      changed++
    })
    if (changed) {
      b.updatedAt = toLocalDateTimeString()
      triggerAutoSave()
    }
    return changed
  }

  /**
   * 批量新增奖状（批量导入称号用：名单里没有的姓名、或该生原有张数已用完的行）
   * @param opts.type 「名单外姓名按什么类型新建」：
   *   auto（默认，学生库唯一同名按学生并带班级，否则按其他）/ student / parent / other
   * @param opts.title 新建为家长/其他时的称谓（如 先生/女士/家长，空=不写称谓）
   * @returns 新增张数
   */
  function bulkAddHonorItems(
    batchId: string,
    rows: Array<{ name: string; honor: string }>,
    opts?: { type?: 'auto' | AwardRecipientType; title?: string }
  ) {
    const b = batchById(batchId)
    if (!b || !rows.length) return 0
    const newType = (opts && opts.type) || 'auto'
    const newTitle = String((opts && opts.title) || '').trim()
    let added = 0
    for (const row of rows) {
      const name = String(row.name || '').trim()
      if (!name) continue
      const same = studentStore.students.filter(function(s) { return String(s.name || '').trim() === name })
      let item: AwardItem
      if (newType !== 'parent' && newType !== 'other' && same.length === 1) {
        item = buildItemFromStudent(same[0], b.defaults)
      } else {
        item = buildItemFromStudent({ grade: '', classNo: '' } as unknown as Student, b.defaults)
        item.studentId = ''
        item.recipient = name
        item.values.className = ''
        if (newType === 'parent') {
          item.recipientType = 'parent'
          item.recipientTitle = newTitle
        } else if (newType === 'student') {
          item.recipientType = 'student'
          item.recipientTitle = ''
        } else {
          item.recipientType = 'other'
          item.recipientTitle = newType === 'other' ? newTitle : ''
        }
      }
      if (row.honor) item.values.honor = row.honor
      b.items.push(item)
      added++
    }
    if (added) {
      b.updatedAt = toLocalDateTimeString()
      triggerAutoSave()
    }
    return added
  }

  return {
    templates, batches,
    init, ensureStudents,
    templateById, createTemplate, updateTemplate, duplicateTemplate, deleteTemplate,
    batchById, createBatch, updateBatch, deleteBatch, duplicateBatch,
    addStudents, addCustomItem, bulkAddHonorItems, updateItem, bulkSetHonor, removeItems, clearItems, applyValues, markPrinted, moveItem, reorderItems,
    startAutoSave, stopAutoSave, triggerAutoSave
  }
})
