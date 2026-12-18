/** 考勤管理模块类型定义（v3：请假与每日登记/月度汇总联动；规范英文 key，导出表头中文见 attendanceExport） */

/** 每日考勤状态 */
export type AttendanceStatus = '出勤' | '迟到' | '早退' | '事假' | '病假' | '旷课' | '公假'

/** 异常状态（"出勤"不落记录） */
export type AbnormalStatus = Exclude<AttendanceStatus, '出勤'>

/** 请假类型 */
export type LeaveType = '事假' | '病假'

/**
 * 单条考勤记录（某人某天）。
 * 记录的存在表示当天被手动标记为异常；"出勤"不落记录。
 * 请假期间的状态由请假记录自动推导，无需重复录入（手动记录优先）。
 */
export interface AttendanceRecord {
  id: string
  /** 日期 YYYY-MM-DD */
  date: string
  /** 学籍号（身份证号码，与 studentStore 关联） */
  idNumber: string
  name: string
  status: AttendanceStatus
  /** 备注（如 发烧、家长请假、迟到原因） */
  remark: string
}

/** 请假记录 */
export interface LeaveRecord {
  id: string
  idNumber: string
  name: string
  /** 开始日期 YYYY-MM-DD */
  startDate: string
  /** 计划结束日期 YYYY-MM-DD（含当天） */
  endDate: string
  type: LeaveType
  reason: string
  remark: string
  /** 实际返校日期：提前销假时填写，返校当天起不再计请假（含当天出勤） */
  returnDate?: string
  /** 创建时间（ISO），用于同日排序 */
  createdAt?: string
}

/** 请假所处阶段（相对某一天） */
export type LeavePhase = 'pending' | 'active' | 'ended'

/** 某天的有效考勤状态来源 */
export type StatusSource = 'manual' | 'leave' | 'present'

/** 某学生某天的有效状态 */
export interface EffectiveStatus {
  status: AttendanceStatus
  source: StatusSource
  /** 若状态来自请假，对应请假记录 */
  leave: LeaveRecord | null
  /** 手动记录（source=manual 时存在） */
  record: AttendanceRecord | null
}

/** 存储结构 */
export interface AttendanceData {
  records: AttendanceRecord[]
  leaves: LeaveRecord[]
  /**
   * 已登记的日期（"应出勤天数"口径）。
   * 每登记一次即为一个上课日；未登记的旧数据（本字段为空）自动回退为"当天有记录的日期"。
   */
  days?: string[]
}

/** 每个状态的颜色（用于页面标签） */
export const ATTENDANCE_STATUS_OPTIONS: { val: AttendanceStatus; label: string; cls: string }[] = [
  { val: '迟到', label: '迟到', cls: 'st-late' },
  { val: '早退', label: '早退', cls: 'st-early' },
  { val: '事假', label: '事假', cls: 'st-leave' },
  { val: '病假', label: '病假', cls: 'st-sick' },
  { val: '旷课', label: '旷课', cls: 'st-absent' },
  { val: '公假', label: '公假', cls: 'st-official' }
]

/** 请假类型选项 */
export const LEAVE_TYPE_OPTIONS: LeaveType[] = ['事假', '病假']

/** 请假阶段文案 */
export const LEAVE_PHASE_LABEL: Record<LeavePhase, string> = {
  pending: '待生效',
  active: '请假中',
  ended: '已结束'
}

/** 批量标记时可选的快捷状态（出勤=清除记录） */
export const QUICK_STATUS: { val: AttendanceStatus | ''; label: string }[] = [
  { val: '', label: '出勤' },
  { val: '迟到', label: '迟到' },
  { val: '早退', label: '早退' },
  { val: '事假', label: '事假' },
  { val: '病假', label: '病假' },
  { val: '旷课', label: '旷课' },
  { val: '公假', label: '公假' }
]
