/**
 * 全模块数据迁移库（v1 中文 key → v2 英文 key）
 * 各 store 的 init / setAllData 在加载时调用：检测到旧格式（中文 key）自动转换并回写。
 * 导出表头的中文由各模块 schema/常量提供，迁移后数据层统一为英文 key。
 */
import type {
  SocialSecurityCard, ScoreRecord, Exam, DormBuilding, DormRoom, DormBed, Club, ClubSelection,
  LegacySocialSecurityCard, LegacyScoreRecord, LegacyExam, LegacyDormBuilding, LegacyDormRoom, LegacyDormBed, LegacyClub, LegacyClubSelection
} from '../types/common'

/** 判断对象是否为"旧格式"（含任一中文 key） */
function isLegacy(obj: unknown, cnKeys: string[]): boolean {
  return !!obj && typeof obj === 'object' && cnKeys.some(function(k) { return k in (obj as Record<string, unknown>) })
}

export function normalizeCard(c: unknown): SocialSecurityCard {
  if (!isLegacy(c, ['学生姓名', '收款人账户'])) return c as SocialSecurityCard
  const l = c as Record<string, unknown>
  return {
    seq: Number(l['序号']) || 0,
    studentName: String(l['学生姓名'] || ''),
    gender: String(l['性别'] || ''),
    ethnicity: String(l['民族'] || ''),
    idNumber: String(l['学籍号'] || ''),
    gradeClass: String(l['所在年级班级'] || ''),
    hasPhoto: !!l['是否有照片'],
    account: String(l['收款人账户'] || ''),
    bank: String(l['收款人银行'] || ''),
    bankBranch: String(l['开户行名称'] || ''),
    bankCode: String(l['开户行行号'] || ''),
    remark: String(l['备注'] || '')
  }
}

export function normalizeScoreRec(r: unknown): ScoreRecord {
  if (!isLegacy(r, ['学生姓名', '总分'])) return r as ScoreRecord
  const l = r as Record<string, unknown>
  return {
    seq: Number(l['序号']) || 0,
    studentName: String(l['学生姓名'] || ''),
    idNumber: String(l['学籍号'] || ''),
    grade: String(l['年级'] || ''),
    classNo: String(l['班级'] || ''),
    scores: (l.scores && typeof l.scores === 'object') ? (l.scores as Record<string, number>) : {},
    total: Number(l['总分']) || 0,
    avg: Number(l['平均分']) || 0,
    classRank: Number(l['班排名']) || 0,
    gradeRank: Number(l['年级排名']) || 0
  }
}

export function normalizeExam(e: unknown): Exam {
  if (!isLegacy(e, ['考试名称'])) return e as Exam
  const l = e as Record<string, unknown>
  return {
    id: String(l.id || ''),
    examName: String(l['考试名称'] || ''),
    grade: String(l['年级'] || ''),
    examDate: String(l['考试日期'] || ''),
    subjects: Array.isArray(l.subjects) ? l.subjects as string[] : [],
    records: Array.isArray(l.records) ? l.records.map(function(r) { return normalizeScoreRec(r) }) : []
  }
}

export function normalizeBuilding(b: unknown): DormBuilding {
  if (!isLegacy(b, ['楼名'])) return b as DormBuilding
  const l = b as Record<string, unknown>
  return {
    id: String(l.id || ''),
    name: String(l['楼名'] || ''),
    floorCount: Number(l['楼层数']) || 0,
    gender: String(l['性别'] || ''),
    remark: String(l['备注'] || '')
  }
}

export function normalizeRoom(r: unknown): DormRoom {
  if (!isLegacy(r, ['房间号', '楼栋ID'])) return r as DormRoom
  const l = r as Record<string, unknown>
  return {
    id: String(l.id || ''),
    buildingId: String(l['楼栋ID'] || ''),
    floor: Number(l['楼层']) || 0,
    roomNo: String(l['房间号'] || ''),
    bedCount: Number(l['床位数']) || 0,
    remark: String(l['备注'] || '')
  }
}

export function normalizeBed(b: unknown): DormBed {
  if (!isLegacy(b, ['床号', '学生姓名'])) return b as DormBed
  const l = b as Record<string, unknown>
  return {
    id: String(l.id || ''),
    roomId: String(l['房间ID'] || ''),
    bedNo: String(l['床号'] || ''),
    studentName: String(l['学生姓名'] || ''),
    idNumber: String(l['学籍号'] || ''),
    classNo: String(l['班级'] || ''),
    checkInDate: String(l['入住日期'] || '')
  }
}

export function normalizeClub(c: unknown): Club {
  if (!isLegacy(c, ['社团名称', '负责老师'])) return c as Club
  const l = c as Record<string, unknown>
  return {
    id: String(l.id || ''),
    name: String(l['社团名称'] || ''),
    teacher: String(l['负责老师'] || ''),
    capacity: Number(l['容量上限']) || 0,
    location: String(l['活动地点'] || ''),
    remark: String(l['备注'] || '')
  }
}

export function normalizeSelection(s: unknown): ClubSelection {
  if (!isLegacy(s, ['学生姓名', '选择社团'])) return s as ClubSelection
  const l = s as Record<string, unknown>
  return {
    seq: Number(l['序号']) || 0,
    studentName: String(l['学生姓名'] || ''),
    idNumber: String(l['学籍号'] || ''),
    grade: String(l['年级'] || ''),
    classNo: String(l['班级'] || ''),
    clubName: String(l['选择社团'] || ''),
    clubId: l['社团ID'] ? String(l['社团ID']) : undefined
  }
}

// ===== 卫生值日模块迁移（v1 中文 key → v2 英文 key） =====

export function normalizeHygGroup(g: unknown): Record<string, unknown> {
  if (!isLegacy(g, ['编号', '名称', '排序', '性别'])) return g as Record<string, unknown>
  const l = g as Record<string, unknown>
  return { id: String(l.id || ''), no: String(l['编号'] || ''), name: String(l['名称'] || ''), order: Number(l['排序']) || 0, gender: String(l.gender || ''), remark: String(l.remark || '') }
}

export function normalizeHygArea(a: unknown): Record<string, unknown> {
  if (!isLegacy(a, ['名称', '分类', '需要人数'])) return a as Record<string, unknown>
  const l = a as Record<string, unknown>
  return { id: String(l.id || ''), name: String(l['名称'] || ''), category: String(l['分类'] || '室内'), requiredCount: Number(l['需要人数']) || 0, jobs: String(l['岗位分工'] || '') }
}

export function normalizeHygMember(m: unknown): Record<string, unknown> {
  if (!isLegacy(m, ['学籍号', '姓名', '性别'])) return m as Record<string, unknown>
  const l = m as Record<string, unknown>
  return { idNumber: String(l.idNumber || ''), name: String(l.name || ''), gender: String(l.gender || ''), groupId: String(l['小组ID'] || ''), post: String(l['岗位'] || '') }
}

export function normalizeHygSettings(s: unknown): Record<string, unknown> {
  if (!isLegacy(s, ['模式', '子模式', '岗位轮换'])) return s as Record<string, unknown>
  const l = s as Record<string, unknown>
  return {
    mode: String(l['模式'] || 'gender') as 'gender' | 'nongender',
    subMode: String(l['子模式'] || 'even') as 'whole' | 'even',
    postRotation: !!l['岗位轮换'],
    genderMapping: String(l['性别分工'] || '男外女内') as '男外女内' | '男内女外',
    autoComplement: !!l['人数不足互补']
  }
}

export function normalizeHygAssignment(a: unknown): Record<string, unknown> {
  if (!isLegacy(a, ['学籍号', '姓名', '区域ID'])) return a as Record<string, unknown>
  const l = a as Record<string, unknown>
  return { idNumber: String(l.idNumber || ''), name: String(l.name || ''), gender: String(l.gender || ''), post: String(l['岗位'] || ''), areaId: String(l['区域ID'] || ''), areaName: String(l['区域名称'] || ''), category: String(l['分类'] || '室内'), groupId: l['小组ID'] ? String(l['小组ID']) : undefined }
}

/**
 * 值日轮次迁移（2026-10-24 起值日脱离日历，纯轮次序列）：
 * - 新格式（带 roundNo）：原样返回（字段已是英文 key）；
 * - 旧"周排班"格式（带 周序号/起始日期/days）：无法映射到轮次模型，返回 null 由调用方丢弃（重新生成即可）。
 */
export function normalizeHygDuty(d: unknown): Record<string, unknown> | null {
  const r = d as Record<string, unknown>
  if (r && typeof r === 'object' && r.roundNo !== undefined) {
    const out: Record<string, unknown> = {
      id: String(r.id || ''),
      roundNo: Number(r.roundNo) || 0,
      groupId: String(r.groupId || ''),
      groupNo: String(r.groupNo || ''),
      groupName: String(r.groupName || '')
    }
    if (r.group2Id) out.group2Id = String(r.group2Id)
    if (r.group2No) out.group2No = String(r.group2No)
    if (r.group2Name) out.group2Name = String(r.group2Name)
    out.assignments = Array.isArray(r.assignments) ? r.assignments.map(function(a) { return normalizeHygAssignment(a) }) : []
    return out
  }
  // 旧中文 key 周排班记录 → 丢弃
  if (isLegacy(r, ['周序号', '起始日期'])) return null
  return null
}

// ===== 考勤模块迁移（v1 中文 key → v2 英文 key） =====

export function normalizeAttRecord(r: unknown): Record<string, unknown> {
  if (!isLegacy(r, ['日期', '学籍号', '状态'])) return r as Record<string, unknown>
  const l = r as Record<string, unknown>
  return { id: String(l.id || ''), date: String(l['日期'] || ''), idNumber: String(l.idNumber || ''), name: String(l.name || ''), status: String(l['状态'] || ''), remark: String(l.remark || '') }
}

export function normalizeAttLeave(l: unknown): Record<string, unknown> {
  if (!isLegacy(l, ['学籍号', '开始日期'])) return l as Record<string, unknown>
  const s = l as Record<string, unknown>
  return { id: String(s.id || ''), idNumber: String(s.idNumber || ''), name: String(s.name || ''), startDate: String(s['开始日期'] || ''), endDate: String(s['结束日期'] || ''), type: String(s['类型'] || '事假'), reason: String(s['原因'] || ''), remark: String(s.remark || '') }
}
