import type { HygieneGroup, HygieneAssignment } from '../store/useHygieneStore'

/**
 * 值日轮次（纯函数，2026-10-24 新增，替代周排班）
 * 值日以"轮"为单位、不落日历（无日期/星期/周次）：
 * - 模式2（不按性别）：每轮一个小组负责全部区域，小组按顺序循环轮值；
 * - 模式1（按性别分工）：每轮由 男生小组+女生小组 两个小组同时值日，
 *   男生组序列、女生组序列分别轮换（由 genderSeq 提供）。
 * 遇到节假日/调休无需改动排班——值日按"第几轮"推进，与日历无关。
 */

export interface RoundDuty {
  /** 第几轮值日（从 1 起） */
  roundNo: number
  /** 组1（模式1 = 男生小组；模式2 = 轮值小组） */
  groupId: string
  groupNo: string
  groupName: string
  /** 组2（模式1 = 女生小组；模式2 为空） */
  group2Id?: string
  group2No?: string
  group2Name?: string
  assignments: HygieneAssignment[]
}

/** 模式1 双序列：男生组、女生组（已按排序排列） */
export interface GenderSeq {
  male: HygieneGroup[]
  female: HygieneGroup[]
}

/**
 * 生成一轮值日计划（不写 store）
 * @param groups   全部小组（排序后）
 * @param roundNo  第几轮（从 1 起）
 * @param compute  计算本轮两个小组的成员分配（store 注入，含岗位/区域轮换状态）
 * @param genderSeq 模式1 双序列（男生组/女生组分别轮换）；缺省则单序列按 groups 轮值
 */
export function buildRound(
  groups: HygieneGroup[],
  roundNo: number,
  compute: (roundIndex: number, group1: HygieneGroup | null, group2: HygieneGroup | null) => HygieneAssignment[],
  genderSeq?: GenderSeq
): RoundDuty | null {
  if (groups.length === 0 || roundNo < 1) return null
  const idx = roundNo - 1
  let g1: HygieneGroup | null = null
  let g2: HygieneGroup | null = null
  if (genderSeq) {
    const m = genderSeq.male.length > 0 ? genderSeq.male[idx % genderSeq.male.length] : null
    const f = genderSeq.female.length > 0 ? genderSeq.female[idx % genderSeq.female.length] : null
    g1 = m
    g2 = f
  } else {
    g1 = groups[idx % groups.length]
  }
  const main = g1 || g2
  if (!main) return null
  return {
    roundNo: roundNo,
    groupId: main.id,
    groupNo: main.no,
    groupName: main.name,
    group2Id: g2 ? g2.id : undefined,
    group2No: g2 ? g2.no : undefined,
    group2Name: g2 ? g2.name : undefined,
    assignments: compute(idx, g1, g2)
  }
}
