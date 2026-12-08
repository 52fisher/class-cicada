import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { STORAGE_KEYS, AUTOSAVE_INTERVAL } from '../../../shared/types/constant'
import { saveModuleData, loadModuleData } from '../../../shared/utils/storage'
import { toLocalDateString } from '../../../shared/utils/formatHelper'
import type { Student } from '../../../shared/types/student'
import type { AttendanceRecord, LeaveRecord, AttendanceStatus, AttendanceData } from '../types'
import { normalizeAttRecord, normalizeAttLeave } from '../../../shared/utils/migrate'

function genId(prefix: string): string {
  return prefix + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)
}

/** 每人某月统计（v2 英文 key；导出表头中文见 attendanceExport） */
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
  /** 应出勤天数（该月已登记过的天数；无记录的日子不计入） */
  expected: number
  /** 出勤率 = attended / expected */
  rate: number
}

export const useAttendanceStore = defineStore('attendance', function() {
  const records = ref<AttendanceRecord[]>([])
  const leaves = ref<LeaveRecord[]>([])

  function init() {
    const data = loadModuleData<AttendanceData>(STORAGE_KEYS.attendance)
    if (data) {
      // 旧版中文 key 自动迁移
      const needMigrate = (data.records || []).some(function(r) { return '日期' in (r as unknown as Record<string, unknown>) }) || (data.leaves || []).some(function(l) { return '开始日期' in (l as unknown as Record<string, unknown>) })
      records.value = (data.records || []).map(function(r) { return normalizeAttRecord(r) as unknown as AttendanceRecord })
      leaves.value = (data.leaves || []).map(function(l) { return normalizeAttLeave(l) as unknown as LeaveRecord })
      if (needMigrate) triggerAutoSave()
    }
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

  /** 设置某学生某天的考勤状态（状态为"出勤"或空则清除记录；备注仅对非出勤状态生效） */
  function setStatus(date: string, idNumber: string, name: string, status: AttendanceStatus | '', remark = '') {
    if (status === '' || status === '出勤') {
      removeRecord(date, idNumber)
      return
    }
    const exist = findRecord(date, idNumber)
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

  /** 一键全部出勤：清空当天全部记录 */
  function setAllPresent(date: string): number {
    const before = records.value.length
    records.value = records.value.filter(function(r) { return r.date !== date })
    if (records.value.length !== before) triggerAutoSave()
    return before - records.value.length
  }

  // ===== 请假记录 =====
  function addLeave(patch: Omit<LeaveRecord, 'id'>): LeaveRecord {
    const l: LeaveRecord = { ...patch, id: genId('lv') }
    leaves.value.push(l)
    triggerAutoSave()
    return l
  }

  function updateLeave(id: string, patch: Partial<LeaveRecord>) {
    const l = leaves.value.find(function(x) { return x.id === id })
    if (!l) return
    Object.assign(l, patch)
    triggerAutoSave()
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
      if (l.startDate <= date && date <= l.endDate) return l
    }
    return null
  }

  // ===== 统计 =====
  /** 当月有登记记录的日期集合（用于"应出勤天数"口径） */
  function monthDates(year: number, month: number): string[] {
    const prefix = year + '-' + String(month).padStart(2, '0')
    const set = new Set<string>()
    for (const r of records.value) {
      if (r.date.startsWith(prefix)) set.add(r.date)
    }
    return Array.from(set).sort()
  }

  /** 每人某月统计（按学生库顺序；只统计有记录或名单内的学生） */
  function monthSummary(year: number, month: number, students: Student[]): MonthStudentStat[] {
    const prefix = year + '-' + String(month).padStart(2, '0')
    const days = new Set<string>()
    const byId = new Map<string, MonthStudentStat>()
    // 预置全部在册学生（出勤率以应出勤=0 处理）
    for (const s of students) {
      const id = s.idNumber || ''
      if (!id) continue
      byId.set(id, {
        idNumber: id,
        name: s.name || '',
        attended: 0, late: 0, early: 0, leaveAffair: 0, leaveSick: 0, absent: 0, official: 0,
        expected: 0, rate: 0
      })
    }
    for (const r of records.value) {
      if (!r.date.startsWith(prefix)) continue
      days.add(r.date)
      const st = byId.get(r.idNumber)
      if (!st) continue
      switch (r.status) {
        case '迟到': st.late++; break
        case '早退': st.early++; break
        case '事假': st.leaveAffair++; break
        case '病假': st.leaveSick++; break
        case '旷课': st.absent++; break
        case '公假': st.official++; break
        default: break
      }
    }
    const dayCount = days.size
    const list = Array.from(byId.values())
    for (const st of list) {
      st.expected = dayCount
      st.attended = Math.max(0, dayCount - st.late - st.early - st.leaveAffair - st.leaveSick - st.absent - st.official)
      st.rate = dayCount > 0 ? st.attended / dayCount : 0
    }
    return list
  }

  /** 全月各状态合计（班级级） */
  function monthTotals(list: MonthStudentStat[]): { late: number; early: number; leaveAffair: number; leaveSick: number; absent: number; official: number; expected: number } {
    const t = { late: 0, early: 0, leaveAffair: 0, leaveSick: 0, absent: 0, official: 0, expected: 0 }
    for (const st of list) {
      t.late += st.late
      t.early += st.early
      t.leaveAffair += st.leaveAffair
      t.leaveSick += st.leaveSick
      t.absent += st.absent
      t.official += st.official
      t.expected += st.expected
    }
    return t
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
    triggerAutoSave()
  }

  // ===== 自动保存 =====
  let autoSaveTimer: ReturnType<typeof setInterval> | null = null

  function triggerAutoSave() {
    saveModuleData(STORAGE_KEYS.attendance, { records: records.value, leaves: leaves.value } as AttendanceData)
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
    records, leaves,
    init,
    dayRecords, findRecord, setStatus, updateRecordNote, removeRecord, setAllPresent,
    addLeave, updateLeave, deleteLeave, onLeave,
    monthDates, monthSummary, monthTotals,
    syncStudentInfo, setAllData,
    startAutoSave, stopAutoSave, triggerAutoSave
  }
})
