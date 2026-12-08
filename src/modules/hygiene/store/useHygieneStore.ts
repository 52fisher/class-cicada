import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { STORAGE_KEYS, AUTOSAVE_INTERVAL } from '../../../shared/types/constant'
import { saveModuleData, loadModuleData } from '../../../shared/utils/storage'
import { normalizeHygGroup, normalizeHygArea, normalizeHygMember, normalizeHygSettings, normalizeHygDuty } from '../../../shared/utils/migrate'
import { matchQuery } from '../../../shared/utils/pinyinSearch'
import { computeAlloc, applyAreaJobs, parseJobs, ensureBothCategories, slotsOf } from '../utils/hygieneAlloc'
import type { AssignPair } from '../utils/hygieneAlloc'
import { buildRound } from '../utils/hygieneRound'
import type { RoundDuty } from '../utils/hygieneRound'
import type { Student } from '../../../shared/types/student'

function genId(prefix: string): string {
  return prefix + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)
}

/** 卫生区域分类 */
export type AreaCategory = '室内' | '室外'

/** 卫生小组（v2 英文 key） */
export interface HygieneGroup {
  id: string
  /** 小组编号（如 1、2、3…，用于值日表显示） */
  no: string
  /** 小组名称（可空，如 第一组） */
  name: string
  /** 轮值顺序（越小越先值日） */
  order: number
  /** 组类型：''=不限定（模式2 使用）；'男'=男生组；'女'=女生组（模式1 按性别分工时分别建组） */
  gender: '' | '男' | '女'
  remark: string
}

/** 卫生区域（v2 英文 key） */
export interface HygieneArea {
  id: string
  name: string
  category: AreaCategory
  /** 该区域需要的人数 */
  requiredCount: number
  /** 预设岗位分工（可空，如 "扫地、拖地、擦窗"；分配时按序填充岗位） */
  jobs: string
}

/** 值日成员（来自学生库，关联小组；v2 英文 key） */
export interface HygieneMember {
  /** 学籍号（身份证号码，唯一标识，与 studentStore 同步） */
  idNumber: string
  name: string
  gender: string
  /** 所属小组ID，'' 表示未分组 */
  groupId: string
  /** 预设岗位（可空，如 组长/擦黑板 等） */
  post: string
}

/** 分配模式：gender=按性别分工；nongender=不按性别分工 */
export type HygieneMode = 'gender' | 'nongender'
/** 模式2 子模式：whole=整块包干；even=人数均分 */
export type NongenderSubMode = 'whole' | 'even'

/** 模式1 性别分工方向 */
export type GenderMapping = '男外女内' | '男内女外'

/** 卫生值日全局设置（v2 英文 key） */
export interface HygieneSettings {
  mode: HygieneMode
  /** 模式2 子模式（模式1时忽略） */
  subMode: NongenderSubMode
  /** 岗位轮换：同一小组多次值日时组内成员自动调换岗位 */
  postRotation: boolean
  /** 模式1 性别分工方向（男外女内 / 男内女外） */
  genderMapping: GenderMapping
  /**
   * 模式1 人数不足自动互补（可选，默认关闭）：
   * 开启 = 男组不足时由女生组补室外、女组不足时由男生组补室内（合并后类别保底，室内外都有人）；
   * 关闭 = 男女两组只负责各自区域（男=室外、女=室内），本组人少则岗位留空、人多在本类区域内消化，不跨组补位。
   */
  autoComplement: boolean
}

/** 单条值日安排（一名成员分配到一个区域；v2 英文 key） */
export interface HygieneAssignment {
  idNumber: string
  name: string
  gender: string
  post: string
  areaId: string
  areaName: string
  category: AreaCategory
  /** 所属值日小组ID（模式1 区分男组/女组；旧数据可能为空） */
  groupId?: string
}

/** 一轮值日安排（2026-10-24 起：值日脱离日历，纯轮次序列，无日期/星期/周次） */
export type HygieneDuty = RoundDuty & { id: string }

export interface HygieneData {
  groups: HygieneGroup[]
  areas: HygieneArea[]
  members: HygieneMember[]
  settings: HygieneSettings
  duties: HygieneDuty[]
  /** 各小组岗位轮换偏移（成员顺序轮转计数） */
  rotateOffsets: Record<string, number>
}

function defaultSettings(): HygieneSettings {
  return {
    mode: 'gender',
    subMode: 'even',
    postRotation: true,
    genderMapping: '男外女内',
    autoComplement: false
  }
}

/** 按 学籍号+性别 归一化学生数据（用于与 studentStore 同步） */
export interface HygieneStudentRef {
  idNumber: string
  name: string
  gender: string
}

export const useHygieneStore = defineStore('hygiene', function() {
  const groups = ref<HygieneGroup[]>([])
  const areas = ref<HygieneArea[]>([])
  const members = ref<HygieneMember[]>([])
  const settings = ref<HygieneSettings>(defaultSettings())
  const duties = ref<HygieneDuty[]>([])
  const rotateOffsets = ref<Record<string, number>>({})
  const searchQuery = ref('')

  /** 当前（最近一轮）值日 */
  const currentDuty = computed<HygieneDuty | null>(function() {
    return duties.value.length > 0 ? duties.value[duties.value.length - 1] : null
  })

  /** 按排序排列的小组（即轮值顺序） */
  const sortedGroups = computed<HygieneGroup[]>(function() {
    return groups.value.slice().sort(function(a, b) { return a.order - b.order })
  })

  /** 每组统计：总人数/男生/女生 */
  const groupStats = computed<Record<string, { total: number; male: number; female: number }>>(function() {
    const m: Record<string, { total: number; male: number; female: number }> = {}
    for (const g of groups.value) {
      m[g.id] = { total: 0, male: 0, female: 0 }
    }
    for (const mem of members.value) {
      const st = m[mem.groupId]
      if (!st) continue
      st.total++
      if (mem.gender === '男') st.male++
      else if (mem.gender === '女') st.female++
    }
    return m
  })

  /** 各区域需求与已分配统计（按当前轮次值日） */
  const areaStats = computed<Record<string, { need: number; assigned: number }>>(function() {
    const m: Record<string, { need: number; assigned: number }> = {}
    for (const a of areas.value) m[a.id] = { need: a.requiredCount, assigned: 0 }
    if (currentDuty.value) {
      for (const as of currentDuty.value.assignments) {
        if (m[as.areaId]) m[as.areaId].assigned++
      }
    }
    return m
  })

  /** 搜索过滤后的成员（支持拼音首字母） */
  const filteredMembers = computed(function() {
    const q = searchQuery.value
    if (!q.trim()) return members.value.map(function(m, i) { return { m, i } })
    return members.value.map(function(m, i) { return { m, i } }).filter(function(item) {
      return matchQuery(q, item.m.name, item.m.idNumber)
    })
  })

  /** 未分组学生（用于提示） */
  const ungroupedMembers = computed(function() {
    return members.value.filter(function(m) { return !m.groupId })
  })

  /** 室内/室外区域列表（按录入顺序） */
  const indoorAreas = computed(function() { return areas.value.filter(function(a) { return a.category === '室内' }) })
  const outdoorAreas = computed(function() { return areas.value.filter(function(a) { return a.category === '室外' }) })

  /** 全部区域预设岗位（去重，供成员岗位快捷选择） */
  const areaJobs = computed<string[]>(function() {
    const set = new Set<string>()
    for (const a of areas.value) {
      parseJobs(a.jobs).forEach(function(j) { set.add(j) })
    }
    return Array.from(set)
  })

  function init() {
    try {
      const data = loadModuleData<HygieneData>(STORAGE_KEYS.hygiene)
      if (data) {
        groups.value = (data.groups || []).map(function(g) { return normalizeHygGroup(g) as unknown as HygieneGroup })
        areas.value = (data.areas || []).map(function(a) { return normalizeHygArea(a) as unknown as HygieneArea })
        members.value = (data.members || []).map(function(m) { return normalizeHygMember(m) as unknown as HygieneMember })
        settings.value = Object.assign(defaultSettings(), normalizeHygSettings(data.settings || {}) as unknown as HygieneSettings)
        // 轮次模型：只保留带 roundNo 的新格式；旧"周排班"记录（带 days）直接丢弃，重新生成即可
        duties.value = (data.duties || []).map(function(d) { return normalizeHygDuty(d) as unknown as HygieneDuty | null }).filter(function(d): d is HygieneDuty { return d !== null })
        rotateOffsets.value = data.rotateOffsets || {}
      }
    } catch (err) {
      // 数据损坏时保留当前内存数据，避免崩溃（刷新页面后恢复出厂）
      console.error('[卫生值日] 数据加载失败，保留当前数据', err)
    }
  }

  // ===== 小组 CRUD =====
  function addGroup(no: string, name: string, remark: string, gender: '' | '男' | '女' = ''): HygieneGroup {
    const g: HygieneGroup = {
      id: genId('hg'),
      no: no || String(groups.value.length + 1),
      name,
      order: groups.value.length + 1,
      gender,
      remark
    }
    groups.value.push(g)
    triggerAutoSave()
    return g
  }

  function updateGroup(id: string, patch: Partial<HygieneGroup>) {
    const g = groups.value.find(function(x) { return x.id === id })
    if (!g) return
    Object.assign(g, patch)
    triggerAutoSave()
  }

  function deleteGroup(id: string) {
    const idx = groups.value.findIndex(function(g) { return g.id === id })
    if (idx < 0) return
    groups.value.splice(idx, 1)
    // 组内成员变为未分组
    for (const m of members.value) {
      if (m.groupId === id) m.groupId = ''
    }
    // 删除包含该小组（组1 或组2）的值日记录
    duties.value = duties.value.filter(function(d) {
      return d.groupId !== id && d.group2Id !== id
    })
    triggerAutoSave()
  }

  /** 调整小组轮值顺序（上移/下移） */
  function moveGroup(id: string, dir: -1 | 1) {
    const sorted = sortedGroups.value
    const idx = sorted.findIndex(function(g) { return g.id === id })
    if (idx < 0) return
    const target = idx + dir
    if (target < 0 || target >= sorted.length) return
    const g = sorted[idx]
    const other = sorted[target]
    const tmp = g.order
    g.order = other.order
    other.order = tmp
    triggerAutoSave()
  }

  // ===== 区域 CRUD =====
  function addArea(name: string, category: AreaCategory, requiredCount: number, jobs = ''): HygieneArea {
    const a: HygieneArea = { id: genId('ha'), name, category, requiredCount: Math.max(1, requiredCount), jobs }
    areas.value.push(a)
    triggerAutoSave()
    return a
  }

  function updateArea(id: string, patch: Partial<HygieneArea>) {
    const a = areas.value.find(function(x) { return x.id === id })
    if (!a) return
    if (patch.requiredCount !== undefined) patch.requiredCount = Math.max(1, patch.requiredCount)
    Object.assign(a, patch)
    triggerAutoSave()
  }

  function deleteArea(id: string) {
    const idx = areas.value.findIndex(function(a) { return a.id === id })
    if (idx < 0) return
    areas.value.splice(idx, 1)
    triggerAutoSave()
  }

  // ===== 成员管理 =====
  /** 从学生库导入成员（replace=true 清空后重导；否则只添加未加入的，已加入的更新姓名/性别） */
  function importMembersFromStudents(students: Student[], replace: boolean): { added: number; updated: number } {
    if (replace) {
      members.value = []
      rotateOffsets.value = {}
    }
    const byId = new Map<string, HygieneMember>()
    members.value.forEach(function(m) { byId.set(m.idNumber, m) })
    let added = 0
    let updated = 0
    for (const s of students) {
      const id = s.idNumber || ''
      if (!id) continue
      const existing = byId.get(id)
      if (existing) {
        if (existing.name !== s.name || existing.gender !== s.gender) {
          existing.name = s.name
          existing.gender = s.gender
          updated++
        }
        continue
      }
      members.value.push({
        idNumber: id,
        name: s.name || '',
        gender: s.gender || '',
        groupId: '',
        post: ''
      })
      byId.set(id, members.value[members.value.length - 1])
      added++
    }
    triggerAutoSave()
    return { added, updated }
  }

  /** 手动添加成员（页面已过滤重复，这里兜底） */
  function addMember(idNumber: string, name: string, gender: string, groupId: string, post: string): boolean {
    if (!idNumber || members.value.some(function(m) { return m.idNumber === idNumber })) return false
    members.value.push({ idNumber, name, gender, groupId, post })
    triggerAutoSave()
    return true
  }

  /** 更新成员（岗位/小组） */
  function updateMember(idNumber: string, patch: Partial<HygieneMember>) {
    const m = members.value.find(function(x) { return x.idNumber === idNumber })
    if (!m) return
    Object.assign(m, patch)
    triggerAutoSave()
  }

  function deleteMember(idNumber: string) {
    const idx = members.value.findIndex(function(m) { return m.idNumber === idNumber })
    if (idx < 0) return
    members.value.splice(idx, 1)
    triggerAutoSave()
  }

  /** 获取某小组全部成员（按加入顺序） */
  function getGroupMembers(groupId: string): HygieneMember[] {
    return members.value.filter(function(m) { return m.groupId === groupId })
  }

  // ===== 设置 =====
  function updateSettings(patch: Partial<HygieneSettings>) {
    Object.assign(settings.value, patch)
    triggerAutoSave()
  }

  // ===== 分配核心 =====

  /**
   * 计算一个小组某轮值的成员分配（纯计算，不写 store）
   * @param gender 模式1 时本组性别（男=优先室外/女=优先室内，方向由设置决定）；模式2 不传
   */
  function allocGroup(groupId: string, roundIndex: number, gender?: '男' | '女'): AssignPair[] {
    const gm = getGroupMembers(groupId)
    if (gm.length === 0) return []
    const st = settings.value
    const offset = st.postRotation ? (rotateOffsets.value[groupId] || 0) : 0
    return computeAlloc({
      groupId: groupId,
      members: gm,
      areas: areas.value,
      mode: st.mode,
      subMode: st.subMode,
      offset: offset,
      round: roundIndex,
      gender: gender,
      genderMapping: st.genderMapping,
      crossFill: st.autoComplement !== false,
      noEnsure: gender ? true : false
    })
  }

  /** 分配结果 → 值日安排（填岗位，标注所属小组） */
  function toAssignments(pairs: AssignPair[]): HygieneAssignment[] {
    const assigned = applyAreaJobs(pairs)
    return assigned.map(function(a) {
      return {
        idNumber: a.m.idNumber,
        name: a.m.name,
        gender: a.m.gender,
        post: a.job,
        areaId: a.slot ? a.slot.areaId : '',
        areaName: a.slot ? a.slot.areaName : '未分配',
        category: a.slot ? a.slot.category : ('未分配' as AreaCategory),
        groupId: a.m.groupId
      }
    })
  }

  /**
   * 计算某一轮的值日分配并推进岗位轮换（供 buildRound 回调）
   * 模式1：男生小组 + 女生小组 两个小组同时值日；合并后按设置决定是否类别保底（室内外都有人）；
   * 模式2：每轮一个小组负责全部区域。
   */
  function computeRoundWithRotate(roundIndex: number, g1: HygieneGroup | null, g2: HygieneGroup | null): HygieneAssignment[] {
    const st = settings.value
    if (st.mode === 'gender' && (g1 || g2)) {
      // ===== 模式1：双小组（g1=男生组，g2=女生组） =====
      let pairs: AssignPair[] = []
      const used: HygieneGroup[] = []
      if (g1) { pairs = pairs.concat(allocGroup(g1.id, roundIndex, '男')); used.push(g1) }
      if (g2) { pairs = pairs.concat(allocGroup(g2.id, roundIndex, '女')); used.push(g2) }
      if (pairs.length === 0) return []
      // 人数不足互补开启时合并类别保底：确保每轮室内与室外都有人；关闭时两组只负责各自区域
      if (st.autoComplement !== false) {
        pairs = ensureBothCategories(pairs, slotsOf(areas.value))
      }
      if (st.postRotation) {
        used.forEach(function(g) { rotateOffsets.value[g.id] = (rotateOffsets.value[g.id] || 0) + 1 })
      }
      return toAssignments(pairs)
    }
    // ===== 模式2：单小组负责本轮全部区域（computeAlloc 内部已做类别保底） =====
    const g = g1 || g2
    if (!g) return []
    const pairs = allocGroup(g.id, roundIndex)
    if (st.postRotation) {
      rotateOffsets.value[g.id] = (rotateOffsets.value[g.id] || 0) + 1
    }
    return toAssignments(pairs)
  }

  /** 生成下一轮值日（模式1：男生组/女生组两个序列分别轮换，每轮一男组+一女组；模式2：每轮一个小组按序轮值；不落日历，纯轮次推进） */
  function generateNextRound(): { ok: boolean; msg: string } {
    const sorted = sortedGroups.value
    if (sorted.length === 0) return { ok: false, msg: '请先创建卫生小组' }
    if (areas.value.length === 0) return { ok: false, msg: '请先添加卫生区域' }
    if (members.value.length === 0) return { ok: false, msg: '请先从学生库导入或添加值日成员' }
    const hasMember = sorted.some(function(g) { return getGroupMembers(g.id).length > 0 })
    if (!hasMember) return { ok: false, msg: '还没有任何小组分配成员，请先在「分组与区域」中分配' }

    const 轮次序号 = duties.value.length + 1
    let round: ReturnType<typeof buildRound>
    if (settings.value.mode === 'gender') {
      // 模式1：分别建组 —— 男生组序列 + 女生组序列 各自轮换
      const maleSeq = sorted.filter(function(g) { return g.gender === '男' })
      const femaleSeq = sorted.filter(function(g) { return g.gender === '女' })
      if (maleSeq.length === 0) return { ok: false, msg: '模式1 需要至少一个「男生组」：请先建组并在组类型中选择「男生组」' }
      if (femaleSeq.length === 0) return { ok: false, msg: '模式1 需要至少一个「女生组」：请先建组并在组类型中选择「女生组」' }
      round = buildRound(sorted, 轮次序号, computeRoundWithRotate, { male: maleSeq, female: femaleSeq })
    } else {
      round = buildRound(sorted, 轮次序号, computeRoundWithRotate)
    }
    if (!round) return { ok: false, msg: '生成失败：请检查小组设置' }
    duties.value.push({ id: genId('hd'), ...round })
    triggerAutoSave()
    return { ok: true, msg: '已生成第 ' + 轮次序号 + ' 轮值日' }
  }

  /** 重新生成最近一轮（先回退该轮已推进的轮换，再按同一轮次重算） */
  function regenerateCurrentRound(): { ok: boolean; msg: string } {
    const sorted = sortedGroups.value
    if (sorted.length === 0) return { ok: false, msg: '请先创建卫生小组' }
    if (areas.value.length === 0) return { ok: false, msg: '请先添加卫生区域' }
    if (members.value.length === 0) return { ok: false, msg: '请先从学生库导入或添加值日成员' }
    const last = currentDuty.value
    if (!last) return generateNextRound()

    if (settings.value.postRotation) {
      rotateOffsets.value[last.groupId] = Math.max(0, (rotateOffsets.value[last.groupId] || 0) - 1)
      if (last.group2Id) rotateOffsets.value[last.group2Id] = Math.max(0, (rotateOffsets.value[last.group2Id] || 0) - 1)
    }
    let round: ReturnType<typeof buildRound>
    if (settings.value.mode === 'gender') {
      const maleSeq = sorted.filter(function(g) { return g.gender === '男' })
      const femaleSeq = sorted.filter(function(g) { return g.gender === '女' })
      if (maleSeq.length === 0 || femaleSeq.length === 0) {
        return { ok: false, msg: '模式1 需要男生组与女生组，请先按性别分别建组' }
      }
      round = buildRound(sorted, last.roundNo, computeRoundWithRotate, { male: maleSeq, female: femaleSeq })
    } else {
      round = buildRound(sorted, last.roundNo, computeRoundWithRotate)
    }
    if (!round) return { ok: false, msg: '重新生成失败：请检查小组设置' }
    Object.assign(last, round)
    triggerAutoSave()
    return { ok: true, msg: '已重新生成第 ' + last.roundNo + ' 轮值日' }
  }

  /** 删除最近一轮的值日（回退该轮岗位轮换） */
  function removeLastRound(): boolean {
    if (duties.value.length === 0) return false
    const last = duties.value[duties.value.length - 1]
    if (settings.value.postRotation) {
      rotateOffsets.value[last.groupId] = Math.max(0, (rotateOffsets.value[last.groupId] || 0) - 1)
      if (last.group2Id) rotateOffsets.value[last.group2Id] = Math.max(0, (rotateOffsets.value[last.group2Id] || 0) - 1)
    }
    duties.value.pop()
    triggerAutoSave()
    return true
  }

  /** 手动调整某轮某条分配（区域/岗位） */
  function updateAssignment(dutyId: string, idx: number, patch: Partial<HygieneAssignment>) {
    const d = duties.value.find(function(x) { return x.id === dutyId })
    if (!d) return
    if (idx < 0 || idx >= d.assignments.length) return
    const as = d.assignments[idx]
    if (patch.areaId !== undefined) {
      const area = areas.value.find(function(a) { return a.id === patch.areaId })
      as.areaId = patch.areaId
      as.areaName = area ? area.name : '未分配'
      as.category = area ? area.category : ('未分配' as AreaCategory)
    }
    if (patch.post !== undefined) as.post = patch.post
    triggerAutoSave()
  }

  /** 清空全部值日记录（保留分组/区域/成员/设置） */
  function clearRounds(): boolean {
    if (duties.value.length === 0) return false
    duties.value = []
    triggerAutoSave()
    return true
  }

  // ===== 同步学生库 =====
  /** 同步学生最新信息（姓名/性别）到值日成员，返回更新数 */
  function syncStudentInfo(students: Student[]): number {
    const byId = new Map<string, { name: string; gender: string }>()
    students.forEach(function(s) {
      if (s.idNumber) byId.set(s.idNumber, { name: s.name || '', gender: s.gender || '' })
    })
    let synced = 0
    for (const m of members.value) {
      const stu = byId.get(m.idNumber)
      if (!stu) continue
      if (stu.name && stu.name !== m.name) { m.name = stu.name; synced++ }
      if (stu.gender && stu.gender !== m.gender) { m.gender = stu.gender; synced++ }
    }
    if (synced > 0) triggerAutoSave()
    return synced
  }

  function setAllData(data: HygieneData) {
    groups.value = (data.groups || []).map(function(g) { return normalizeHygGroup(g) as unknown as HygieneGroup })
    areas.value = (data.areas || []).map(function(a) { return normalizeHygArea(a) as unknown as HygieneArea })
    members.value = (data.members || []).map(function(m) { return normalizeHygMember(m) as unknown as HygieneMember })
    settings.value = Object.assign(defaultSettings(), normalizeHygSettings(data.settings || {}) as unknown as HygieneSettings)
    duties.value = (data.duties || []).map(function(d) { return normalizeHygDuty(d) as unknown as HygieneDuty | null }).filter(function(d): d is HygieneDuty { return d !== null })
    rotateOffsets.value = data.rotateOffsets || {}
    triggerAutoSave()
  }

  // ===== 自动保存 =====
  let autoSaveTimer: ReturnType<typeof setInterval> | null = null

  function triggerAutoSave() {
    saveModuleData(STORAGE_KEYS.hygiene, {
      groups: groups.value,
      areas: areas.value,
      members: members.value,
      settings: settings.value,
      duties: duties.value,
      rotateOffsets: rotateOffsets.value
    } as HygieneData)
  }

  function startAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    autoSaveTimer = setInterval(function() {
      triggerAutoSave()
    }, AUTOSAVE_INTERVAL)
    window.addEventListener('beforeunload', triggerAutoSave)
  }

  function stopAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    window.removeEventListener('beforeunload', triggerAutoSave)
  }

  return {
    groups, areas, members, settings, duties, rotateOffsets, searchQuery,
    currentDuty, sortedGroups, groupStats, areaStats, filteredMembers, ungroupedMembers,
    indoorAreas, outdoorAreas, areaJobs,
    init, addGroup, updateGroup, deleteGroup, moveGroup,
    addArea, updateArea, deleteArea,
    importMembersFromStudents, addMember, updateMember, deleteMember, getGroupMembers,
    updateSettings,
    computeRoundWithRotate, generateNextRound, regenerateCurrentRound, removeLastRound, updateAssignment, clearRounds,
    syncStudentInfo, setAllData,
    startAutoSave, stopAutoSave, triggerAutoSave
  }
})
