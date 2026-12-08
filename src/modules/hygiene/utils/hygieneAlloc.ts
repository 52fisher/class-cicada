import type { HygieneArea, HygieneMember, AreaCategory } from '../store/useHygieneStore'

/**
 * 卫生值日分配核心（纯函数，无状态）
 * 与 store 解耦：便于单元测试与复用
 *
 * 核心约定：无论哪种分配模式，**每一天的值日小组都必须同时覆盖室内与室外卫生**
 * （区域内有人分配才算覆盖；若某类区域无人，自动从另一类补位，即"类别保底"）。
 */

export interface Slot {
  areaId: string
  areaName: string
  category: AreaCategory
  /** 区域预设岗位分工（可空，如 "扫地、拖地、擦窗"） */
  jobs: string
}

export interface AssignPair {
  m: HygieneMember
  slot: Slot | null
}

/** 按 顿号/逗号/分号/空白 拆分岗位分工文本 */
export function parseJobs(s: string): string[] {
  return String(s || '').split(/[、，,；;\s/]+/).map(function(t) { return t.trim() }).filter(function(t) { return t.length > 0 })
}

export interface AssignedWithJob {
  m: HygieneMember
  slot: Slot | null
  job: string
}

/**
 * 为分配结果填充岗位：
 * 成员已预设岗位（如 卫生委员/组长）优先保留；
 * 否则按所在区域的"岗位分工"顺序自动分配（第1人第1岗、第2人第2岗…，超出岗位数则为空）；
 * 区域未预设岗位时为空。
 */
export function applyAreaJobs(pairs: AssignPair[]): AssignedWithJob[] {
  const areaIdx: Record<string, number> = {}
  return pairs.map(function(p) {
    let job = p.m.post || ''
    const slot = p.slot
    if (!job && slot && slot.jobs) {
      const idx = areaIdx[slot.areaId] || 0
      areaIdx[slot.areaId] = idx + 1
      job = parseJobs(slot.jobs)[idx] || ''
    }
    return { m: p.m, slot: p.slot, job }
  })
}

export interface AllocParams {
  groupId: string
  members: HygieneMember[]
  areas: HygieneArea[]
  /** gender=按性别分工；nongender=不按性别分工 */
  mode: 'gender' | 'nongender'
  /** nongender 子模式：whole=整块包干（整组负责全部区域）；even=人数均分 */
  subMode: 'whole' | 'even'
  /** 岗位轮换偏移（成员顺序轮转） */
  offset: number
  /** 全局天序（确定性随机种子组成部分，每天不同） */
  round: number
  /**
   * 模式1：本组性别（男/女）。按性别分工时小组分别按性别建组，
   * 男组优先负责室外、女组优先负责室内（方向由 genderMapping 决定）；
   * 本组人数多于本类槽位时溢出到另一类，少于则留给另一组补位。
   */
  gender?: '男' | '女'
  /** 模式1 性别分工方向（默认 男外女内） */
  genderMapping?: '男外女内' | '男内女外'
  /**
   * 模式1 跨类互补（默认开启）：
   * 开启 = 本组人多时溢出到另一类区域，人少时缺口留给另一组补位（配合调用方类别保底）；
   * 关闭 = 本组只负责本类区域，人多在本类区域内消化（并入最后区域）、人少则岗位留空，绝不跨类。
   */
  crossFill?: boolean
  /** 跳过类别保底（模式1 双组合并场景由调用方统一保底） */
  noEnsure?: boolean
}

/** 确定性伪随机（mulberry32） */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function() {
    a |= 0
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Fisher-Yates 洗牌（确定性：传入 rand 函数） */
function shuffle<T>(arr: T[], rand: () => number): T[] {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const tmp = a[i]
    a[i] = a[j]
    a[j] = tmp
  }
  return a
}

/** 将区域列表展平为槽位（每个区域按需人数重复） */
export function slotsOf(areas: HygieneArea[]): Slot[] {
  const slots: Slot[] = []
  for (const a of areas) {
    for (let n = 0; n < a.requiredCount; n++) {
      slots.push({ areaId: a.id, areaName: a.name, category: a.category, jobs: a.jobs || '' })
    }
  }
  return slots
}

/**
 * 按槽位顺序填充成员（成员按 offset 轮转起始位置）。
 * 成员多于槽位 → 多余成员并入最后一个有人的区域；
 * 成员少于槽位 → 剩余槽位留空（不跨组借调）。
 */
export function fillSlots(membersIn: HygieneMember[], slots: Slot[], offset: number): AssignPair[] {
  if (membersIn.length === 0) return []
  const rotated = membersIn.slice(offset % membersIn.length).concat(membersIn.slice(0, offset % membersIn.length))
  const result: AssignPair[] = []
  if (slots.length === 0) {
    for (const m of membersIn) result.push({ m, slot: null })
    return result
  }
  for (let i = 0; i < rotated.length; i++) {
    const slot = slots[i] || slots[slots.length - 1]
    result.push({ m: rotated[i], slot })
  }
  return result
}

/** 确定性打散填充：成员洗牌后按槽位顺序填入（模式2B 使用） */
function shuffledFill(members: HygieneMember[], slots: Slot[], seedStr: string): AssignPair[] {
  if (slots.length === 0) {
    return members.map(function(m) { return { m, slot: null } })
  }
  const rand = mulberry32(hashString(seedStr))
  const shuffled = shuffle(members, rand)
  return shuffled.map(function(m, i) {
    const slot = slots[i] || slots[slots.length - 1]
    return { m, slot }
  })
}

/**
 * 类别保底：保证室内与室外两类区域每天都有人负责。
 * 若室内有槽位但无人分配、室外有人（或反之），把另一类最后一名成员移到空类别，
 * 使每天的值日都同时覆盖室内卫生与室外卫生。
 */
export function ensureBothCategories(pairs: AssignPair[], slots: Slot[]): AssignPair[] {
  const indoorSlots = slots.filter(function(s) { return s.category === '室内' })
  const outdoorSlots = slots.filter(function(s) { return s.category === '室外' })
  if (indoorSlots.length === 0 || outdoorSlots.length === 0) return pairs
  const indoorAssigned = pairs.filter(function(p) { return p.slot && p.slot.category === '室内' })
  const outdoorAssigned = pairs.filter(function(p) { return p.slot && p.slot.category === '室外' })
  if (indoorAssigned.length === 0 && outdoorAssigned.length > 0) {
    outdoorAssigned[outdoorAssigned.length - 1].slot = indoorSlots[0]
  } else if (outdoorAssigned.length === 0 && indoorAssigned.length > 0) {
    indoorAssigned[indoorAssigned.length - 1].slot = outdoorSlots[0]
  }
  return pairs
}

/** 生成一个小组一天的值日分配（纯计算） */
export function computeAlloc(p: AllocParams): AssignPair[] {
  const { members, areas, mode, offset, round, gender, genderMapping, noEnsure, crossFill } = p
  if (members.length === 0) return []
  const totalSlots = slotsOf(areas)
  if (totalSlots.length === 0) {
    return members.map(function(m) { return { m, slot: null } })
  }

  let pairs: AssignPair[]

  if (mode === 'gender' && gender) {
    // ===== 模式1：按性别分工（小组分别按性别建组） =====
    // 本组优先填"本类"区域（男外女内 / 男内女外）
    const myCat: AreaCategory = (genderMapping === '男内女外')
      ? (gender === '男' ? '室内' : '室外')
      : (gender === '男' ? '室外' : '室内')
    const otherCat: AreaCategory = myCat === '室外' ? '室内' : '室外'
    const mySlots = totalSlots.filter(function(s) { return s.category === myCat })
    const otherSlots = totalSlots.filter(function(s) { return s.category === otherCat })
    if (crossFill === false) {
      // 互补关闭：本组只负责本类区域——人多在本类内部消化（并入最后区域），人少则岗位留空，绝不跨类
      pairs = fillSlots(members, mySlots, offset)
    } else {
      // 互补开启：先填本类，人多溢出到另一类；人少留缺口给另一组补位
      const rotated = members.slice(offset % members.length).concat(members.slice(0, offset % members.length))
      const result: AssignPair[] = []
      let i = 0
      for (; i < rotated.length && i < mySlots.length; i++) {
        result.push({ m: rotated[i], slot: mySlots[i] })
      }
      for (let k = 0; i < rotated.length; i++, k++) {
        result.push({ m: rotated[i], slot: k < otherSlots.length ? otherSlots[k] : null })
      }
      pairs = result
    }
  } else if (mode === 'nongender' && p.subMode === 'even') {
    // ===== 模式2B：人数均分（忽略性别，随机分配室内/室外全部区域） =====
    pairs = shuffledFill(members, totalSlots, p.groupId + '|' + round + '|' + offset)
  } else {
    // ===== 模式2A：整块包干（整组负责当天全部区域，成员按 offset 轮转顺序依次填充） =====
    pairs = fillSlots(members, totalSlots, offset)
  }

  // 类别保底：每天必须同时覆盖室内与室外（模式1 双组合并时由调用方统一处理）
  if (!noEnsure) pairs = ensureBothCategories(pairs, totalSlots)
  return pairs
}
