import { defineStore } from 'pinia'
import { ref } from 'vue'
import { STORAGE_KEYS, AUTOSAVE_INTERVAL } from '../../../shared/types/constant'
import { saveModuleData, loadModuleData } from '../../../shared/utils/storage'
import { toLocalDateString } from '../../../shared/utils/formatHelper'
import type { Student } from '../../../shared/types/student'
import type {
  AttendanceRecord, LeaveRecord, AttendanceStatus, AttendanceData,
  EffectiveStatus, LeavePhase
} from '../types'
import { normalizeAttRecord, normalizeAttLeave } from '../../../shared/utils/migrate'

function genId(prefix: string): string {
  return prefix + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)
}

/** 日期加减（YYYY-MM-DD，按本地日历，避免时区漂移） */
export function shiftDate(date: string, delta: number): string {
  const d = new Date(date + 'T00:00:00')
  d.setDate(d.getDate() + delta)
  return toLocalDateString(d)
}

/** 两个日期相差天数（b - a） */
export function daysBetween(a: string, b: string): number {
  const ta = new Date(a + 'T00:00:00').getTime()
  const tb = new Date(b + 'T00:00:00').getTime()
  return Math.round((tb - ta) / 86400000)
}

/** 每人某月统计（导出表头中文见 attendanceExport） */
export interface MonthStudentStat {
  idNumber: string
  name: string
  attended: number
  late: number
  early: number
  leaveAffair: number
  leaveSick: number
  absent: number
  official: number
  /** 应出勤天数（该月已登记的上课日；旧数据回退为“当天有记录的日期”） */
  expected: number
  /** 出勤率 = attended / expected */
  rate: number
  /** 异常次数合计（迟到+早退+事假+病假+旷课+公假） */
  abnormal: number
  /** 请假天数（自然日，含周末，跨月按当月裁剪；用于上报口径） */
  leaveSpan: number
}

/** 某学生某天的明细行 */
export interface DayDetailRow {
  date: string
  status: AttendanceStatus
  source: 'manual' | 'leave' | 'present'
  remark: string
  leaveType: string
  leaveReason: string
}

export const useAttendanceStore = defineStore('attendance', function() {
  const records = ref<AttendanceRecord[]>([])
  const leaves = ref<LeaveRecord[]>([])
  /** 已登记的上课日（应出勤口径） */
  const days = ref<string[]>([])

  function init() {
    const data = loadModuleData<AttendanceData>(STORAGE_KEYS.attendance)
    if (!data) return
    // 旧版中文 key 自动迁移
    const needMigrate = (data.records || []).some(function(r) { return '日期' in (r as unknown as Record<string, unknown>) })
      || (data.leaves || []).some(function(l) { return '开始日期' in (l as unknown as Record<string, unknown>) })
    records.value = (data.records || []).map(function(r) { return normalizeAttRecord(r) as unknown as AttendanceRecord })
    leaves.value = (data.leaves || []).map(function(l) { return normalizeAttLeave(l) as unknown as LeaveRecord })
    days.value = Array.isArray(data.days) ? data.days.slice().sort() : []
    if (needMigrate) triggerAutoSave()
  }

  // ===== 日期工具 =====
  /** 请假的实际最后一天：提前销假时取返校日前一天 */
  function leaveLastDay(l: LeaveRecord): string {
    if (l.returnDate && l.returnDate > l.startDate) return shiftDate(l.returnDate, -1)
    return l.endDate
  }

  /** 请假自然天数（含首尾） */
  function leaveDays(l: LeaveRecord): number {
    return Math.max(1, daysBetween(l.startDate, leaveLastDay(l)) + 1)
  }

  /** 请假阶段 */
  function leavePhase(l: LeaveRecord, refDate?: string): LeavePhase {
    const d = refDate || toLocalDateString()
    if (d < l.startDate) return 'pending'
    if (d <= leaveLastDay(l)) return 'active'
    return 'ended'
  }

  /** 请假剩余天数（含今天）；未开始返回完整天数；已结束返回 0 */
  function leaveRemainDays(l: LeaveRecord, refDate?: string): number {
    const d = refDate || toLocalDateString()
    if (d > leaveLastDay(l)) return 0
    const from = d < l.startDate ? l.startDate : d
    return Math.max(0, daysBetween(from, leaveLastDay(l)) + 1)
  }

  /** 某月内该请假的自然天数（跨月裁剪） */
  function leaveDaysInMonth(l: LeaveRecord, year: number, month: number): number {
    const prefix = year + '-' + String(month).padStart(2, '0')
    const first = prefix + '-01'
    const last = prefix + '-' + String(new Date(year, month, 0).getDate()).padStart(2, '0')
    const s = l.startDate > first ? l.startDate : first
    const e = leaveLastDay(l) < last ? leaveLastDay(l) : last
    if (s > e) return 0
    return daysBetween(s, e) + 1
  }

  // ===== 每日登记 =====
  /** 某天的全部记录（按姓名排序） */
  function dayRecords(date: string): AttendanceRecord[] {
    return records.value.filter(function(r) { return r.date === date })
  }

  /** 某学生某天记录 */
  function findRecord(date: string, idNumber: string): AttendanceRecord | undefined {
    return records.value.find(function(r) { return r.date === date && r.idNumber === idNumber })
  }

  /**
   * 设置某学生某天的考勤状态。
   * - ''/'出勤' 且当天没有请假 → 清除记录（默认即出勤）
   * - '出勤' 但当天在请假中 → 落一条“出勤”覆盖记录（表示当天已返校，不再计请假）
   * - 其他状态 → 写入/更新手动记录（手动记录优先于请假）
   */
  function setStatus(date: string, idNumber: string, name: string, status: AttendanceStatus | '', remark = '') {
    registerDay(date)
    const exist = findRecord(date, idNumber)
    if (status === '') {
      if (exist) removeRecord(date, idNumber)
      return
    }
    if (status === '出勤') {
      if (!onLeave(idNumber, date)) {
        if (exist) removeRecord(date, idNumber)
        return
      }
      if (exist) {
        exist.status = '出勤'
        exist.remark = remark
      } else {
        records.value.push({ id: genId('ar'), date, idNumber, name, status: '出勤', remark })
      }
      triggerAutoSave()
      return
    }
    if (exist) {
      exist.status = status
      exist.remark = remark
    } else {
      records.value.push({
        id: genId('ar'),
        date,
        idNumber,
        name,
        status,
        remark
      })
    }
    triggerAutoSave()
  }

  /** 批量设置多人某天的状态（一次保存） */
  function setStatusMany(date: string, students: { idNumber: string; name: string }[], status: AttendanceStatus | '') {
    registerDay(date)
    for (const s of students) {
      if (!s.idNumber) continue
      const exist = findRecord(date, s.idNumber)
      if (status === '' || status === '出勤') {
        // 请假中的学生批量点“出勤”= 当天返校，需要落覆盖记录；其余情况清除记录
        if (status === '出勤' && onLeave(s.idNumber, date)) {
          if (exist) exist.status = '出勤'
          else records.value.push({ id: genId('ar'), date, idNumber: s.idNumber, name: s.name, status: '出勤', remark: '' })
        } else if (exist) {
          records.value.splice(records.value.indexOf(exist), 1)
        }
        continue
      }
      if (exist) {
        exist.status = status
      } else {
        records.value.push({ id: genId('ar'), date, idNumber: s.idNumber, name: s.name, status, remark: '' })
      }
    }
    triggerAutoSave()
  }

  /** 修改已存在记录（备注） */
  function updateRecordNote(id: string, remark: string) {
    const r = records.value.find(function(x) { return x.id === id })
    if (!r) return
    r.remark = remark
    triggerAutoSave()
  }

  /** 删除某条记录（恢复出勤） */
  function removeRecord(date: string, idNumber: string) {
    const idx = records.value.findIndex(function(r) { return r.date === date && r.idNumber === idNumber })
    if (idx < 0) return
    records.value.splice(idx, 1)
    triggerAutoSave()
  }

  /** 一键全部出勤：清空当天全部记录，并把当天登记为上课日 */
  function setAllPresent(date: string): number {
    registerDay(date)
    const before = records.value.length
    records.value = records.value.filter(function(r) { return r.date !== date })
    const n = before - records.value.length
    triggerAutoSave()
    return n
  }

  // ===== 登记日（应出勤口径） =====
  function isDayRegistered(date: string): boolean {
    return days.value.indexOf(date) >= 0
  }

  function registerDay(date: string) {
    if (!date || isDayRegistered(date)) return
    days.value.push(date)
    days.value.sort()
    triggerAutoSave()
  }

  function unregisterDay(date: string) {
    const i = days.value.indexOf(date)
    if (i < 0) return
    days.value.splice(i, 1)
    triggerAutoSave()
  }

  function toggleDay(date: string) {
    if (isDayRegistered(date)) unregisterDay(date)
    else registerDay(date)
  }

  /** 某月已登记的日期 */
  function registeredDaysInMonth(year: number, month: number): string[] {
    const prefix = year + '-' + String(month).padStart(2, '0')
    return days.value.filter(function(d) { return d.indexOf(prefix) === 0 }).sort()
  }

  /**
   * 某月参与统计的日期：
   * 优先用“已登记日”；旧数据（该月一个都没登记）回退为“当天有记录的日期”，保证历史月份口径不变。
   */
  function monthDates(year: number, month: number): string[] {
    const reg = registeredDaysInMonth(year, month)
    if (reg.length > 0) return reg
    const prefix = year + '-' + String(month).padStart(2, '0')
    const set = new Set<string>()
    for (const r of records.value) {
      if (r.date.indexOf(prefix) === 0) set.add(r.date)
    }
    return Array.from(set).sort()
  }

  /** 该月是否在使用旧口径（未登记任何上课日） */
  function isLegacyMonth(year: number, month: number): boolean {
    return registeredDaysInMonth(year, month).length === 0
  }

  // ===== 请假 =====
  function addLeave(patch: Omit<LeaveRecord, 'id'>): LeaveRecord {
    const l: LeaveRecord = { ...patch, id: genId('lv'), createdAt: new Date().toISOString() }
    leaves.value.push(l)
    syncLeaveRecordToDays(l)
    triggerAutoSave()
    return l
  }

  function updateLeave(id: string, patch: Partial<LeaveRecord>) {
    const l = leaves.value.find(function(x) { return x.id === id })
    if (!l) return
    Object.assign(l, patch)
    triggerAutoSave()
  }

  /**
   * 提前销假：返校当天起不再计请假。
   * @param returnDate 实际返校日期（YYYY-MM-DD）
   */
  function revokeLeave(id: string, returnDate: string): boolean {
    const l = leaves.value.find(function(x) { return x.id === id })
    if (!l) return false
    if (returnDate <= l.startDate) {
      // 当天就返校：这条请假实际上没发生，直接删除
      deleteLeave(id)
      return true
    }
    l.returnDate = returnDate > l.endDate ? l.endDate : returnDate
    triggerAutoSave()
    return true
  }

  function deleteLeave(id: string) {
    const idx = leaves.value.findIndex(function(l) { return l.id === id })
    if (idx < 0) return
    leaves.value.splice(idx, 1)
    triggerAutoSave()
  }

  /** 某学生某天是否处于请假中（返回请假记录或 null） */
  function onLeave(idNumber: string, date: string): LeaveRecord | null {
    for (const l of leaves.value) {
      if (l.idNumber !== idNumber) continue
      if (l.startDate <= date && date <= leaveLastDay(l)) return l
    }
    return null
  }

  /** 某天请假中的学生（去重，按学籍号） */
  function activeLeaveIds(date: string): string[] {
    const set = new Set<string>()
    for (const l of leaves.value) {
      if (l.startDate <= date && date <= leaveLastDay(l)) set.add(l.idNumber)
    }
    return Array.from(set)
  }

  /** 某天请假中的人数（同一学生多条记录只算 1 人） */
  function activeLeaveCount(date: string): number {
    return activeLeaveIds(date).length
  }

  /** 待生效（今天之后才开始）的请假条数 */
  function pendingLeaveCount(date: string): number {
    return leaves.value.filter(function(l) { return l.startDate > date }).length
  }

  /** 已结束的请假条数 */
  function endedLeaveCount(date: string): number {
    return leaves.value.filter(function(l) { return leaveLastDay(l) < date }).length
  }

  /** 同一学生时间区间重叠的请假（新增/编辑时提示） */
  function leaveOverlap(idNumber: string, startDate: string, endDate: string, excludeId?: string): LeaveRecord | null {
    for (const l of leaves.value) {
      if (l.idNumber !== idNumber) continue
      if (excludeId && l.id === excludeId) continue
      const last = leaveLastDay(l)
      if (startDate <= last && l.startDate <= endDate) return l
    }
    return null
  }

  /**
   * 新请假落库时，把区间内已存在的“事假/病假”手动记录清掉，避免两套数据打架。
   * 出勤/迟到/旷课等手动记录保留（视为教师对当天的特别判定）。
   */
  function syncLeaveRecordToDays(l: LeaveRecord) {
    const last = leaveLastDay(l)
    records.value = records.value.filter(function(r) {
      if (r.idNumber !== l.idNumber) return true
      if (r.date < l.startDate || r.date > last) return true
      return r.status !== '事假' && r.status !== '病假'
    })
  }

  // ===== 有效状态（手动 > 请假 > 出勤） =====
  function effectiveStatus(date: string, idNumber: string): EffectiveStatus {
    const rec = findRecord(date, idNumber)
    // 手动记录优先，但仍要带上该日是否在请假区间内：
    // 页面据此判断“已覆盖请假”并给出「跟随请假」入口（否则标记后无法撤回）
    if (rec) return { status: rec.status, source: 'manual', leave: onLeave(idNumber, date), record: rec }
    const lv = onLeave(idNumber, date)
    if (lv) return { status: lv.type, source: 'leave', leave: lv, record: null }
    return { status: '出勤', source: 'present', leave: null, record: null }
  }

  // ===== 统计 =====
  /** 每人某月统计：逐日按有效状态汇总 */
  function monthSummary(year: number, month: number, students: Student[]): MonthStudentStat[] {
    const dates = monthDates(year, month)
    const legacy = isLegacyMonth(year, month)
    const byId = new Map<string, MonthStudentStat>()
    for (const s of students) {
      const id = s.idNumber || ''
      if (!id) continue
      byId.set(id, {
        idNumber: id, name: s.name || '',
        attended: 0, late: 0, early: 0, leaveAffair: 0, leaveSick: 0, absent: 0, official: 0,
        expected: 0, rate: 0, abnormal: 0, leaveSpan: 0
      })
    }
    // 逐日累计
    for (const d of dates) {
      const recs = legacy ? dayRecords(d) : []
      const recMap = new Map<string, AttendanceRecord>()
      for (const r of recs) recMap.set(r.idNumber, r)
      for (const st of byId.values()) {
        let status: AttendanceStatus = '出勤'
        if (legacy) {
          const r = recMap.get(st.idNumber)
          if (r) status = r.status
        } else {
          status = effectiveStatus(d, st.idNumber).status
        }
        switch (status) {
          case '迟到': st.late++; st.abnormal++; break
          case '早退': st.early++; st.abnormal++; break
          case '事假': st.leaveAffair++; st.abnormal++; break
          case '病假': st.leaveSick++; st.abnormal++; break
          case '旷课': st.absent++; st.abnormal++; break
          case '公假': st.official++; st.abnormal++; break
          case '出勤': st.attended++; break
          default: break
        }
      }
    }
    // 请假自然天数（含周末，按当月裁剪；不上课的日子也算请假天数）
    for (const l of leaves.value) {
      const st = byId.get(l.idNumber)
      if (!st) continue
      st.leaveSpan += leaveDaysInMonth(l, year, month)
    }
    const dayCount = dates.length
    for (const st of byId.values()) {
      st.expected = dayCount
      st.rate = dayCount > 0 ? st.attended / dayCount : 0
    }
    return Array.from(byId.values())
  }

  /** 全月各状态合计（班级级） */
  function monthTotals(list: MonthStudentStat[]): { attended: number; late: number; early: number; leaveAffair: number; leaveSick: number; absent: number; official: number; expected: number; abnormal: number; leaveSpan: number } {
    const t = { attended: 0, late: 0, early: 0, leaveAffair: 0, leaveSick: 0, absent: 0, official: 0, expected: 0, abnormal: 0, leaveSpan: 0 }
    for (const st of list) {
      t.attended += st.attended
      t.late += st.late
      t.early += st.early
      t.leaveAffair += st.leaveAffair
      t.leaveSick += st.leaveSick
      t.absent += st.absent
      t.official += st.official
      t.expected += st.expected
      t.abnormal += st.abnormal
      t.leaveSpan += st.leaveSpan
    }
    return t
  }

  /** 某学生某月的逐日明细（用于下钻） */
  function monthDetail(idNumber: string, year: number, month: number): DayDetailRow[] {
    const dates = monthDates(year, month)
    const legacy = isLegacyMonth(year, month)
    const out: DayDetailRow[] = []
    for (const d of dates) {
      if (legacy) {
        const r = findRecord(d, idNumber)
        out.push({
          date: d,
          status: r ? r.status : '出勤',
          source: r ? 'manual' : 'present',
          remark: r ? r.remark : '',
          leaveType: '',
          leaveReason: ''
        })
        continue
      }
      const e = effectiveStatus(d, idNumber)
      out.push({
        date: d,
        status: e.status,
        source: e.source,
        remark: e.record ? e.record.remark : '',
        leaveType: e.leave ? e.leave.type : '',
        leaveReason: e.leave ? e.leave.reason : ''
      })
    }
    return out
  }

  /** 某天全班的有效异常列表（导出明细用） */
  function dayAbnormal(date: string, students: Student[]): (DayDetailRow & { idNumber: string; name: string })[] {
    const out: (DayDetailRow & { idNumber: string; name: string })[] = []
    for (const s of students) {
      const id = s.idNumber || ''
      if (!id) continue
      const e = effectiveStatus(date, id)
      if (e.status === '出勤') continue
      out.push({
        idNumber: id,
        name: s.name || '',
        date,
        status: e.status,
        source: e.source,
        remark: e.record ? e.record.remark : '',
        leaveType: e.leave ? e.leave.type : '',
        leaveReason: e.leave ? e.leave.reason : ''
      })
    }
    return out
  }

  /** 同步学生库最新姓名（学生改名后考勤/请假记录同步更新） */
  function syncStudentInfo(students: Student[]): number {
    const byId = new Map<string, string>()
    students.forEach(function(s) {
      if (s.idNumber) byId.set(s.idNumber, s.name || '')
    })
    let synced = 0
    for (const r of records.value) {
      const n = byId.get(r.idNumber)
      if (n && n !== r.name) { r.name = n; synced++ }
    }
    for (const l of leaves.value) {
      const n = byId.get(l.idNumber)
      if (n && n !== l.name) { l.name = n; synced++ }
    }
    if (synced > 0) triggerAutoSave()
    return synced
  }

  function setAllData(data: AttendanceData) {
    records.value = data.records || []
    leaves.value = data.leaves || []
    days.value = Array.isArray(data.days) ? data.days.slice().sort() : []
    triggerAutoSave()
  }

  // ===== 自动保存 =====
  let autoSaveTimer: ReturnType<typeof setInterval> | null = null

  function triggerAutoSave() {
    saveModuleData(STORAGE_KEYS.attendance, {
      records: records.value,
      leaves: leaves.value,
      days: days.value
    } as AttendanceData)
  }

  function startAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    autoSaveTimer = setInterval(function() { triggerAutoSave() }, AUTOSAVE_INTERVAL)
    window.addEventListener('beforeunload', triggerAutoSave)
  }

  function stopAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    window.removeEventListener('beforeunload', triggerAutoSave)
  }

  return {
    records, leaves, days,
    init,
    dayRecords, findRecord, setStatus, setStatusMany, updateRecordNote, removeRecord, setAllPresent,
    isDayRegistered, registerDay, unregisterDay, toggleDay, registeredDaysInMonth, monthDates, isLegacyMonth,
    addLeave, updateLeave, deleteLeave, revokeLeave, onLeave, leaveOverlap,
    activeLeaveIds, activeLeaveCount, pendingLeaveCount, endedLeaveCount,
    leaveDays, leaveRemainDays, leavePhase, leaveLastDay, leaveDaysInMonth,
    effectiveStatus, monthSummary, monthTotals, monthDetail, dayAbnormal,
    syncStudentInfo, setAllData,
    startAutoSave, stopAutoSave, triggerAutoSave
  }
})
