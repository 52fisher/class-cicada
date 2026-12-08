/** 考勤管理模块类型定义（v2：规范英文 key；导出表头中文见 attendanceExport 常量） */

/** 每日考勤状态 */
export type AttendanceStatus = '出勤' | '迟到' | '早退' | '事假' | '病假' | '旷课' | '公假'

/** 请假类型 */
export type LeaveType = '事假' | '病假'

/** 单条考勤记录（某人某天；"出勤"不落记录，记录的存在即表示当天非正常出勤；v2 英文 key） */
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

/** 请假记录（v2 英文 key） */
export interface LeaveRecord {
  id: string
  idNumber: string
  name: string
  startDate: string
  endDate: string
  type: LeaveType
  reason: string
  remark: string
}

/** 存储结构 */
export interface AttendanceData {
  records: AttendanceRecord[]
  leaves: LeaveRecord[]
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
