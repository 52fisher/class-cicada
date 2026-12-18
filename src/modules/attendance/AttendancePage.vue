<script setup lang="ts">
/**
 * 考勤管理页（v3）
 *
 * 设计要点：
 *  - 请假是“事假/病假”的唯一来源：每日登记按请假区间自动显示事假/病假，手动标记优先并可撤销
 *  - “上课日”显式登记（有登记日 → 应出勤=登记天数；旧月份回退为“有记录的日子”），保证历史数据口径不变
 *  - 请假管理徽标只显示“今天仍在请假中”的人数
 *  - 选人统一走公共组件 StudentPicker（点开即展开、输入即筛选、拼音首字母）
 */
import { ref, computed, onMounted, watch, nextTick } from 'vue'
import { useAttendanceStore, shiftDate, daysBetween } from './store/useAttendanceStore'
import type { MonthStudentStat, DayDetailRow } from './store/useAttendanceStore'
import { useStudentStore } from '../../shared/store/useStudentStore'
import { useUIStore } from '../../shared/store/useUIStore'
import { toLocalDateString } from '../../shared/utils/formatHelper'
import { matchQuery } from '../../shared/utils/pinyinSearch'
import { ATTENDANCE_STATUS_OPTIONS, LEAVE_TYPE_OPTIONS, LEAVE_PHASE_LABEL, QUICK_STATUS } from './types'
import type { AttendanceStatus, LeaveRecord, LeavePhase } from './types'
import type { Student } from '../../shared/types/student'
import StudentPicker from '../../shared/components/common/StudentPicker.vue'
import FrozenTh from '../../shared/components/common/FrozenTh.vue'
import { useTableSort } from '../../shared/composables/useTableSort'
import { useFrozenColumns } from '../../shared/composables/useFrozenColumns'
import { exportMonthSummaryExcel, exportMonthDetailExcel, exportLeaveLedger } from './utils/attendanceExport'

const att = useAttendanceStore()
const studentStore = useStudentStore()
const ui = useUIStore()

const today = toLocalDateString()

onMounted(function () {
  att.init()
  att.startAutoSave()
  if (studentStore.students.length > 0) att.syncStudentInfo(studentStore.students)
})

const tab = ref<'daily' | 'leave' | 'month'>('daily')

/** 今天仍在请假中的人数（徽标用；同一学生多条只算 1 人） */
const activeLeaveCount = computed(function () { return att.activeLeaveCount(today) })

// ===== 通用：确认弹窗 =====
interface ConfirmState { title: string; body: string; okText: string; danger: boolean; onOk: () => void }
const confirmState = ref<ConfirmState | null>(null)
function askConfirm(title: string, body: string, onOk: () => void, okText = '确定', danger = false) {
  confirmState.value = { title, body, okText, danger, onOk }
}
function runConfirm() {
  const c = confirmState.value
  confirmState.value = null
  if (c) c.onOk()
}

// ===== 每日登记 =====
const dailyDate = ref(today)
const dailySearch = ref('')
const dailyClass = ref('')
const onlyAbnormal = ref(false)
const statusFilter = ref<'' | AttendanceStatus>('')
const selected = ref<string[]>([])

const classOptions = computed(function () {
  const set = new Set<string>()
  for (const s of studentStore.students) if (s.classNo) set.add(s.classNo)
  return Array.from(set).sort()
})

const dayRegistered = computed(function () { return att.isDayRegistered(dailyDate.value) })
const isFuture = computed(function () { return dailyDate.value > today })
const weekdayText = computed(function () {
  const d = new Date(dailyDate.value + 'T00:00:00')
  return '周' + '日一二三四五六'.charAt(d.getDay())
})

function shiftDay(n: number) { dailyDate.value = shiftDate(dailyDate.value, n) }
function goToday() { dailyDate.value = today }

interface DailyRow { s: Student; status: AttendanceStatus; source: 'manual' | 'leave' | 'present'; note: string; leave: LeaveRecord | null; override: boolean }

/** 某班 + 搜索范围内的学生 */
const classStudents = computed(function () {
  let list = studentStore.students.filter(function (s) { return !!s.name && !!s.idNumber })
  if (dailyClass.value) list = list.filter(function (s) { return s.classNo === dailyClass.value })
  return list
})

/** 当日全部行（含有效状态） */
const dailyAll = computed<DailyRow[]>(function () {
  const date = dailyDate.value
  return classStudents.value.map(function (s) {
    const e = att.effectiveStatus(date, s.idNumber || '')
    return {
      s,
      status: e.status,
      source: e.source,
      note: e.record ? e.record.remark : '',
      leave: e.leave,
      // 请假期间被手动改成别的状态（或手动标“出勤”）= 已覆盖请假
      override: e.source === 'manual' && !!att.onLeave(s.idNumber || '', date)
    }
  })
})

const dailyStats = computed(function () {
  let present = 0
  let leave = 0
  let abnormal = 0
  for (const r of dailyAll.value) {
    if (r.status === '出勤') present++
    if (r.status === '事假' || r.status === '病假') leave++
    if (r.status !== '出勤') abnormal++
  }
  return { total: dailyAll.value.length, present, leave, abnormal, onLeave: att.activeLeaveCount(dailyDate.value) }
})

const dailyRows = computed(function () {
  const q = dailySearch.value.trim()
  let list = dailyAll.value
  if (q) list = list.filter(function (r) { return matchQuery(q, r.s.name || '', r.s.idNumber || '', r.s.classNo || '') })
  if (onlyAbnormal.value) list = list.filter(function (r) { return r.status !== '出勤' })
  if (statusFilter.value) list = list.filter(function (r) { return r.status === statusFilter.value })
  return list
})

const selectedSet = computed(function () { return new Set(selected.value) })
const allChecked = computed(function () {
  return dailyRows.value.length > 0 && dailyRows.value.every(function (r) { return selectedSet.value.has(r.s.idNumber || '') })
})

function toggleSelectAll() {
  if (allChecked.value) selected.value = []
  else selected.value = dailyRows.value.map(function (r) { return r.s.idNumber || '' })
}
function toggleSelect(id: string) {
  const i = selected.value.indexOf(id)
  if (i >= 0) selected.value.splice(i, 1)
  else selected.value.push(id)
}

function onRowStatus(row: DailyRow, ev: Event) {
  const v = (ev.target as HTMLSelectElement).value as AttendanceStatus | ''
  att.setStatus(dailyDate.value, row.s.idNumber || '', row.s.name || '', v, row.status !== '出勤' ? row.note : '')
  selected.value = selected.value.filter(function (x) { return x !== row.s.idNumber })
}

function onRowNote(row: DailyRow, ev: Event) {
  const v = (ev.target as HTMLInputElement).value
  const rec = att.findRecord(dailyDate.value, row.s.idNumber || '')
  if (rec) att.updateRecordNote(rec.id, v)
}

/** 撤销覆盖，恢复跟随请假 */
function restoreLeave(row: DailyRow) {
  att.removeRecord(dailyDate.value, row.s.idNumber || '')
  ui.showToast('已恢复按请假记录计算')
}

function batchSet(status: AttendanceStatus | '') {
  if (selected.value.length === 0) return
  const rows = dailyRows.value.filter(function (r) { return selectedSet.value.has(r.s.idNumber || '') })
  const people = rows.map(function (r) { return { idNumber: r.s.idNumber || '', name: r.s.name || '' } })
  att.setStatusMany(dailyDate.value, people, status)
  ui.showToast('已将 ' + people.length + ' 人标记为' + (status || '出勤'))
  selected.value = []
}

function markAllPresent() {
  const n = att.dayRecords(dailyDate.value).filter(function (r) { return r.status !== '出勤' }).length
  askConfirm('一键全部出勤', n > 0 ? '将清空当天 ' + n + ' 条异常标记，并把当天登记为上课日。' : '当天没有异常标记，将把当天登记为上课日。', function () {
    const cleared = att.setAllPresent(dailyDate.value)
    ui.showToast(cleared > 0 ? '已清空 ' + cleared + ' 条记录（全班出勤）' : '当天已是全员出勤')
  })
}

function toggleRegisterDay() {
  if (dayRegistered.value) {
    askConfirm('撤销上课日', '撤销后 ' + dailyDate.value + ' 不计入应出勤天数，但当天的考勤记录仍保留。', function () {
      att.unregisterDay(dailyDate.value)
      ui.showToast('已撤销登记')
    })
    return
  }
  att.registerDay(dailyDate.value)
  ui.showToast('已登记为上课日')
}

/** 沿用上一天的异常标记（连续几天同样的人缺勤时省事） */
function copyPrevDay() {
  const prev = shiftDate(dailyDate.value, -1)
  const prevRows = att.dayRecords(prev).filter(function (r) { return r.status !== '出勤' })
  if (prevRows.length === 0) { ui.showToast(prev + ' 没有异常标记，无需沿用', 'error'); return }
  askConfirm('沿用上一天标记', '把 ' + prev + ' 的 ' + prevRows.length + ' 条异常标记复制到 ' + dailyDate.value + '？（同名同日已存在的会被覆盖）', function () {
    for (const r of prevRows) att.setStatus(dailyDate.value, r.idNumber, r.name, r.status, r.remark)
    ui.showToast('已沿用 ' + prevRows.length + ' 条标记')
  })
}

// ===== 请假管理 =====
const leaveFilter = ref<'all' | 'active' | 'pending' | 'ended'>('all')
const leaveSearch = ref('')

const leaveStats = computed(function () {
  return {
    active: att.activeLeaveCount(today),
    pending: att.pendingLeaveCount(today),
    ended: att.endedLeaveCount(today),
    total: att.leaves.length
  }
})

const sortedLeaves = computed(function () {
  const q = leaveSearch.value.trim()
  let list = att.leaves.slice()
  if (leaveFilter.value !== 'all') {
    list = list.filter(function (l) { return att.leavePhase(l) === leaveFilter.value })
  }
  if (q) list = list.filter(function (l) { return matchQuery(q, l.name, l.idNumber || '') })
  return list.sort(function (a, b) {
    // 请假中优先，其次待生效，最后已结束；同组按开始日期倒序
    const rank: Record<LeavePhase, number> = { active: 0, pending: 1, ended: 2 }
    const ra = rank[att.leavePhase(a)]
    const rb = rank[att.leavePhase(b)]
    if (ra !== rb) return ra - rb
    return b.startDate.localeCompare(a.startDate)
  })
})

function phaseOf(l: LeaveRecord): LeavePhase { return att.leavePhase(l) }
function phaseLabel(l: LeaveRecord): string { return LEAVE_PHASE_LABEL[att.leavePhase(l)] }
function remainDays(l: LeaveRecord): number { return att.leaveRemainDays(l) }

/** 请假表单 */
const leaveOpen = ref(false)
const leaveForm = ref({
  id: null as string | null,
  idNumber: '',
  name: '',
  startDate: today,
  endDate: today,
  type: '事假' as '事假' | '病假',
  reason: '',
  remark: ''
})

const REASON_PRESETS = ['家中有事', '感冒发烧', '医院复查', '家里办事', '交通不便', '随家长外出']

function openAddLeave() {
  leaveForm.value = {
    id: null, idNumber: '', name: '',
    startDate: dailyDate.value > today ? dailyDate.value : today,
    endDate: dailyDate.value > today ? dailyDate.value : today,
    type: '事假', reason: '', remark: ''
  }
  leaveOpen.value = true
}
function openEditLeave(l: LeaveRecord) {
  leaveForm.value = {
    id: l.id, idNumber: l.idNumber, name: l.name,
    startDate: l.startDate, endDate: l.endDate,
    type: l.type, reason: l.reason, remark: l.remark
  }
  leaveOpen.value = true
}

function setRange(days: number) {
  leaveForm.value.endDate = shiftDate(leaveForm.value.startDate, Math.max(0, days - 1))
}

/** 表单当前区间天数（含首尾） */
const formDays = computed(function () {
  const f = leaveForm.value
  if (!f.startDate || !f.endDate || f.endDate < f.startDate) return 0
  return daysBetween(f.startDate, f.endDate) + 1
})

/** 选人时提示该生已有请假 */
function leaveTagOf(s: Student): string {
  const ls = att.leaves.filter(function (l) {
    return l.idNumber === s.idNumber && l.id !== leaveForm.value.id && att.leavePhase(l) !== 'ended'
  })
  ls.sort(function (a, b) { return a.startDate.localeCompare(b.startDate) })
  const l = ls[0]
  return l ? l.type + ' ' + l.startDate.slice(5) + '~' + l.endDate.slice(5) : ''
}

const formConflict = computed(function () {
  const f = leaveForm.value
  if (!f.idNumber || !f.startDate || !f.endDate) return null
  return att.leaveOverlap(f.idNumber, f.startDate, f.endDate, f.id || undefined)
})

function onLeaveStudent(s: Student) {
  leaveForm.value.idNumber = s.idNumber || ''
  leaveForm.value.name = s.name || ''
}

function saveLeave() {
  const f = leaveForm.value
  if (!f.idNumber) { ui.showToast('请选择请假学生', 'error'); return }
  if (!f.reason.trim()) { ui.showToast('请填写请假原因', 'error'); return }
  if (f.endDate < f.startDate) { ui.showToast('结束日期不能早于开始日期', 'error'); return }
  if (formConflict.value) {
    const c = formConflict.value
    ui.showToast('该生 ' + c.startDate + '~' + c.endDate + ' 已有' + c.type + '记录，请先修改或删除', 'error')
    return
  }
  if (f.id) {
    att.updateLeave(f.id, {
      idNumber: f.idNumber, name: f.name, startDate: f.startDate, endDate: f.endDate,
      type: f.type, reason: f.reason.trim(), remark: f.remark.trim()
    })
    ui.showToast('请假记录已更新')
  } else {
    att.addLeave({
      idNumber: f.idNumber, name: f.name, startDate: f.startDate, endDate: f.endDate,
      type: f.type, reason: f.reason.trim(), remark: f.remark.trim()
    })
    ui.showToast('请假记录已添加，每日登记会自动按' + f.type + '计算')
  }
  leaveOpen.value = false
}

/** 销假（提前返校） */
const revokeTarget = ref<LeaveRecord | null>(null)
const revokeDate = ref(today)
function openRevoke(l: LeaveRecord) {
  revokeTarget.value = l
  revokeDate.value = today > l.startDate && today <= att.leaveLastDay(l) ? today : shiftDate(l.startDate, 1)
}
function doRevoke() {
  const l = revokeTarget.value
  if (!l) return
  const d = revokeDate.value
  if (d <= l.startDate) { ui.showToast('返校日期必须晚于请假开始日期', 'error'); return }
  if (d > l.endDate) { ui.showToast('返校日期不能晚于计划结束日期，可直接删除该记录', 'error'); return }
  att.revokeLeave(l.id, d)
  revokeTarget.value = null
  ui.showToast('已销假，' + d + ' 起恢复出勤')
}

function extendLeave(l: LeaveRecord) {
  const last = att.leaveLastDay(l)
  att.updateLeave(l.id, { endDate: shiftDate(last, 1), returnDate: '' })
  ui.showToast('已延长 1 天，至 ' + shiftDate(last, 1))
}

function removeLeave(l: LeaveRecord) {
  askConfirm('删除请假记录', '删除 ' + l.name + ' 的' + l.type + '（' + l.startDate + '~' + l.endDate + '）？删除后这些天不再自动计为请假。', function () {
    att.deleteLeave(l.id)
    ui.showToast('已删除')
  }, '删除', true)
}

// ===== 月度汇总 =====
const now = new Date()
const summaryYear = ref(now.getFullYear())
const summaryMonth = ref(now.getMonth() + 1)
const monthSearch = ref('')
const monthOnlyAbnormal = ref(false)

const yearOptions = computed(function () { return [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1] })

function prevMonth() {
  if (summaryMonth.value === 1) { summaryMonth.value = 12; summaryYear.value-- } else summaryMonth.value--
}
function nextMonth() {
  if (summaryMonth.value === 12) { summaryMonth.value = 1; summaryYear.value++ } else summaryMonth.value++
}
function 学年(): string {
  const m = summaryMonth.value
  const y = summaryYear.value
  const start = m >= 8 ? y : y - 1
  return start + '-' + (start + 1)
}
function monthLabel(): string { return summaryYear.value + '年' + summaryMonth.value + '月' }

const summaryList = computed(function () {
  return att.monthSummary(summaryYear.value, summaryMonth.value, studentStore.students)
})
const summaryTotals = computed(function () { return att.monthTotals(summaryList.value) })
const registeredCount = computed(function () {
  return att.registeredDaysInMonth(summaryYear.value, summaryMonth.value).length
})
const isLegacy = computed(function () { return att.isLegacyMonth(summaryYear.value, summaryMonth.value) })
const monthDayCount = computed(function () { return att.monthDates(summaryYear.value, summaryMonth.value).length })
const avgRate = computed(function () {
  const l = summaryList.value
  if (l.length === 0 || monthDayCount.value === 0) return 0
  let sum = 0
  for (const st of l) sum += st.rate
  return sum / l.length
})
const leaveStudentCount = computed(function () {
  return summaryList.value.filter(function (st) { return st.leaveSpan > 0 }).length
})
/** 合计行出勤率：按人次口径（出勤合计 / 应出勤合计） */
const totalRateText = computed(function () {
  const t = summaryTotals.value
  if (!t.expected) return '—'
  return (t.attended / t.expected * 100).toFixed(1) + '%'
})

/** 不在登记日上的记录（提示用：这些记录不计入应出勤） */
const strayRecordCount = computed(function () {
  const set = new Set(att.monthDates(summaryYear.value, summaryMonth.value))
  const prefix = summaryYear.value + '-' + String(summaryMonth.value).padStart(2, '0')
  return att.records.filter(function (r) { return r.date.indexOf(prefix) === 0 && !set.has(r.date) }).length
})

const monthSort = useTableSort<MonthStudentStat>({
  storageKey: 'sort_att_month',
  defaultSort: { key: 'seq', dir: 'asc' },
  typeOf: function (key) { return key === 'name' ? 'pinyin' : 'number' },
  valueOf: function (row, key) {
    if (key === 'seq') return studentStore.students.findIndex(function (s) { return s.idNumber === row.idNumber }) + 1
    if (key === 'name') return row.name
    if (key === 'rate') return row.rate
    return (row as unknown as Record<string, unknown>)[key]
  }
})

const monthRows = computed(function () {
  const q = monthSearch.value.trim()
  let list = summaryList.value
  if (q) list = list.filter(function (st) { return matchQuery(q, st.name, st.idNumber) })
  if (monthOnlyAbnormal.value) list = list.filter(function (st) { return st.abnormal > 0 })
  return monthSort.apply(list)
})

/** 冻结列（序号/姓名） */
const headRow = ref<HTMLElement | null>(null)
const fc = useFrozenColumns({ storageKey: 'fc_att_month', defaultCols: 2 })
fc.bind(headRow)

/** 逐生逐日明细下钻 */
const detailTarget = ref<{ idNumber: string; name: string } | null>(null)
const detailShowAll = ref(false)
const detailRows = computed<DayDetailRow[]>(function () {
  const t = detailTarget.value
  if (!t) return []
  const rows = att.monthDetail(t.idNumber, summaryYear.value, summaryMonth.value)
  return detailShowAll.value ? rows : rows.filter(function (r) { return r.status !== '出勤' })
})
function openDetail(st: MonthStudentStat) {
  detailTarget.value = { idNumber: st.idNumber, name: st.name }
  detailShowAll.value = false
}
function sourceText(r: DayDetailRow): string {
  if (r.source === 'leave') return '请假自动'
  if (r.source === 'manual') return '手动标记'
  return '出勤'
}

// ===== 导出 =====
async function onExportSummary() {
  // 导出整月全名单（不受页面搜索/筛选影响），顺序与当前表格一致
  await exportMonthSummaryExcel(学年(), summaryMonth.value, monthSort.apply(summaryList.value), summaryTotals.value)
  ui.showToast('已导出月度考勤汇总')
}
async function onExportDetail() {
  const dates = att.monthDates(summaryYear.value, summaryMonth.value)
  if (dates.length === 0) { ui.showToast('该月暂无考勤记录', 'error'); return }
  const days = dates.map(function (d) {
    return {
      date: d,
      rows: att.dayAbnormal(d, studentStore.students),
      registered: att.isDayRegistered(d) || isLegacy.value
    }
  })
  await exportMonthDetailExcel(学年(), summaryMonth.value, days)
  ui.showToast('已导出月度考勤明细')
}
async function onExportLeaves() {
  const y = summaryYear.value
  const m = summaryMonth.value
  const prefix = y + '-' + String(m).padStart(2, '0')
  const rows = att.leaves
    .filter(function (l) {
      return att.leaveDaysInMonth(l, y, m) > 0 || l.startDate.indexOf(prefix) === 0
    })
    .sort(function (a, b) { return a.startDate.localeCompare(b.startDate) })
    .map(function (l) {
      return {
        name: l.name,
        type: l.type,
        startDate: l.startDate,
        endDate: l.endDate,
        lastDay: att.leaveLastDay(l),
        days: att.leaveDaysInMonth(l, y, m),
        phase: LEAVE_PHASE_LABEL[att.leavePhase(l)],
        remain: att.leaveRemainDays(l),
        reason: l.reason,
        remark: l.remark,
        returned: l.returnDate || ''
      }
    })
  if (rows.length === 0) { ui.showToast('该月没有请假记录', 'error'); return }
  await exportLeaveLedger(学年(), m, rows)
  ui.showToast('已导出请假台账')
}

// 切换月份时关闭下钻
watch([summaryYear, summaryMonth], function () { detailTarget.value = null })
watch(tab, function () { selected.value = [] })
</script>

<template>
  <div class="attendance-page">
    <div class="att-tabs">
      <button :class="{ active: tab === 'daily' }" @click="tab = 'daily'">每日登记</button>
      <button :class="{ active: tab === 'leave' }" @click="tab = 'leave'">
        请假管理
        <span v-if="activeLeaveCount" class="tab-badge" :title="'今天有 ' + activeLeaveCount + ' 人在请假中'">{{ activeLeaveCount }}</span>
      </button>
      <button :class="{ active: tab === 'month' }" @click="tab = 'month'">月度汇总</button>
    </div>

    <!-- ===================== 每日登记 ===================== -->
    <div v-if="tab === 'daily'" class="att-card">
      <div class="toolbar">
        <div class="date-nav">
          <button class="icon-btn" title="前一天" @click="shiftDay(-1)">‹</button>
          <input type="date" v-model="dailyDate" class="date-input">
          <button class="icon-btn" title="后一天" @click="shiftDay(1)">›</button>
          <button class="btn" @click="goToday">今天</button>
          <span class="weekday">{{ weekdayText }}</span>
          <span class="chip" :class="dayRegistered ? 'chip-ok' : 'chip-idle'">{{ dayRegistered ? '已登记' : '未登记' }}</span>
          <button class="btn small" @click="toggleRegisterDay">{{ dayRegistered ? '撤销登记' : '登记为上课日' }}</button>
        </div>
        <span class="spacer"></span>
        <select v-model="dailyClass" class="mini-select" title="按班级筛选">
          <option value="">全部班级</option>
          <option v-for="c in classOptions" :key="c" :value="c">{{ c }}</option>
        </select>
        <button class="btn" title="把上一天的异常标记复制到今天" @click="copyPrevDay">沿用上一天</button>
        <button class="btn" @click="markAllPresent">一键全部出勤</button>
      </div>

      <div class="stat-strip">
        <span>共 <b>{{ dailyStats.total }}</b> 人</span>
        <span class="sep"></span>
        <span>出勤 <b class="ok">{{ dailyStats.present }}</b></span>
        <span class="sep"></span>
        <span>异常 <b :class="{ warn: dailyStats.abnormal > 0 }">{{ dailyStats.abnormal }}</b></span>
        <span class="sep"></span>
        <span>请假中 <b class="warn">{{ dailyStats.onLeave }}</b></span>
        <span class="spacer"></span>
        <span class="muted" v-if="isFuture">未来日期：填写前请确认</span>
        <span class="muted" v-if="!dayRegistered">该日未登记为上课日，不计入应出勤；保存任意标记会自动登记</span>
      </div>

      <div class="subbar">
        <input v-model="dailySearch" class="search-input" placeholder="搜索姓名 / 学籍号 / 班级（支持拼音首字母）">
        <label class="check"><input type="checkbox" v-model="onlyAbnormal"> 只看异常</label>
        <select v-model="statusFilter" class="mini-select">
          <option value="">全部状态</option>
          <option v-for="o in ATTENDANCE_STATUS_OPTIONS" :key="o.val" :value="o.val">{{ o.label }}</option>
        </select>
        <span class="spacer"></span>
        <template v-if="selected.length">
          <span class="muted">已选 {{ selected.length }} 人</span>
          <button v-for="q in QUICK_STATUS" :key="q.label" class="btn small" @click="batchSet(q.val)">{{ q.label }}</button>
          <button class="btn small" @click="selected = []">取消选择</button>
        </template>
      </div>

      <div class="daily-list">
        <div class="daily-head">
          <input type="checkbox" :checked="allChecked" title="全选当前列表" @change="toggleSelectAll">
          <span class="c-name">姓名</span>
          <span class="c-status">状态</span>
          <span class="c-note">备注 / 请假原因</span>
          <span class="c-act"></span>
        </div>
        <div v-for="r in dailyRows" :key="r.s.idNumber" class="daily-row" :class="{ picked: selectedSet.has(r.s.idNumber || ''), leaveRow: r.status === '事假' || r.status === '病假' }">
          <input type="checkbox" :checked="selectedSet.has(r.s.idNumber || '')" @change="toggleSelect(r.s.idNumber || '')">
          <span class="c-name">
            <span class="nm">{{ r.s.name }}</span>
            <span class="cls" v-if="r.s.classNo">{{ r.s.classNo }}</span>
            <span v-if="r.leave" class="tag-leave" :title="r.leave.type + '：' + r.leave.reason">
              请假中 · 剩 {{ r.leave ? att.leaveRemainDays(r.leave) : 0 }} 天
            </span>
            <span v-if="r.override" class="tag-override" title="已手动覆盖请假记录">已覆盖</span>
          </span>
          <span class="c-status">
            <select class="status-select" :class="'st-' + r.status" :value="r.status" @change="onRowStatus(r, $event)">
              <option value="出勤">出勤</option>
              <option v-for="o in ATTENDANCE_STATUS_OPTIONS" :key="o.val" :value="o.val">{{ o.label }}</option>
            </select>
          </span>
          <span class="c-note">
            <input
              v-if="r.source === 'manual'"
              class="note-input"
              :value="r.note"
              placeholder="备注（可选，如 发烧 / 家长已请假）"
              @change="onRowNote(r, $event)"
            >
            <span v-else-if="r.source === 'leave'" class="note-text">{{ r.leave ? r.leave.reason : '' }}（自动）</span>
            <span v-else class="note-text muted">—</span>
            <span v-if="r.source === 'manual' && r.leave" class="note-text muted">请假原因：{{ r.leave.reason }}</span>
          </span>
          <span class="c-act">
            <button v-if="r.override && r.leave" class="btn small" title="撤掉手动标记，恢复按请假计算" @click="restoreLeave(r)">跟随请假</button>
          </span>
        </div>
        <div v-if="dailyRows.length === 0" class="empty-tip">没有符合条件的学生</div>
      </div>
    </div>

    <!-- ===================== 请假管理 ===================== -->
    <div v-if="tab === 'leave'" class="att-card">
      <div class="toolbar">
        <div class="seg">
          <button :class="{ on: leaveFilter === 'all' }" @click="leaveFilter = 'all'">全部 {{ leaveStats.total }}</button>
          <button :class="{ on: leaveFilter === 'active' }" @click="leaveFilter = 'active'">请假中 {{ leaveStats.active }}</button>
          <button :class="{ on: leaveFilter === 'pending' }" @click="leaveFilter = 'pending'">待生效 {{ leaveStats.pending }}</button>
          <button :class="{ on: leaveFilter === 'ended' }" @click="leaveFilter = 'ended'">已结束 {{ leaveStats.ended }}</button>
        </div>
        <input v-model="leaveSearch" class="search-input" placeholder="搜索姓名（支持拼音首字母）">
        <span class="spacer"></span>
        <button class="btn" @click="onExportLeaves">导出请假台账</button>
        <button class="btn btn-primary" @click="openAddLeave">＋ 新增请假</button>
      </div>

      <div class="leave-list">
        <div class="leave-head">
          <span class="lv-name">姓名</span>
          <span class="lv-type">类型</span>
          <span class="lv-phase">状态</span>
          <span class="lv-date">请假区间</span>
          <span class="lv-days">天数</span>
          <span class="lv-reason">原因 / 备注</span>
          <span class="lv-ops">操作</span>
        </div>
        <div v-for="l in sortedLeaves" :key="l.id" class="leave-row" :class="'phase-' + phaseOf(l)">
          <span class="lv-name">
            <span class="nm">{{ l.name }}</span>
          </span>
          <span class="lv-type"><span class="type-chip" :class="l.type === '病假' ? 'sick' : 'affair'">{{ l.type }}</span></span>
          <span class="lv-phase">
            <span class="phase-chip" :class="'p-' + phaseOf(l)">{{ phaseLabel(l) }}</span>
            <span class="remain" v-if="phaseOf(l) === 'active'">剩 {{ remainDays(l) }} 天</span>
            <span class="remain" v-else-if="phaseOf(l) === 'pending'">{{ remainDays(l) }} 天后开始</span>
          </span>
          <span class="lv-date">
            {{ l.startDate }} ~ {{ l.endDate }}
            <span v-if="l.returnDate" class="returned">实返 {{ l.returnDate }}</span>
          </span>
          <span class="lv-days">{{ att.leaveDays(l) }} 天</span>
          <span class="lv-reason" :title="l.reason + (l.remark ? ' / ' + l.remark : '')">
            {{ l.reason }}<span v-if="l.remark" class="muted"> · {{ l.remark }}</span>
          </span>
          <span class="lv-ops">
            <button class="btn small" @click="openEditLeave(l)">编辑</button>
            <button class="btn small" v-if="phaseOf(l) === 'active'" @click="openRevoke(l)">销假</button>
            <button class="btn small" v-if="phaseOf(l) !== 'ended'" title="结束日期 +1 天" @click="extendLeave(l)">+1天</button>
            <button class="btn small danger" @click="removeLeave(l)">删除</button>
          </span>
        </div>
        <div v-if="sortedLeaves.length === 0" class="empty-tip">暂无请假记录</div>
      </div>
      <p class="foot-tip">
        请假期间不必再逐日标记：每日登记会自动按事假/病假计入当月统计。学生提前返校点「销假」，当天起恢复出勤。
      </p>
    </div>

    <!-- ===================== 月度汇总 ===================== -->
    <div v-if="tab === 'month'" class="att-card">
      <div class="toolbar">
        <button class="icon-btn" title="上个月" @click="prevMonth">‹</button>
        <select v-model="summaryYear" class="mini-select">
          <option v-for="y in yearOptions" :key="y" :value="y">{{ y }}年</option>
        </select>
        <span class="month-text">{{ summaryMonth }}月</span>
        <button class="icon-btn" title="下个月" @click="nextMonth">›</button>
        <span class="muted">{{ 学年() }}学年</span>
        <span class="chip" :class="isLegacy ? 'chip-warn' : 'chip-ok'" :title="isLegacy ? '该月没有任何登记日，按“有记录的日子”统计（旧口径）' : '按已登记的上课日统计'">
          {{ isLegacy ? '旧口径' : '登记 ' + registeredCount + ' 天' }}
        </span>
        <span class="spacer"></span>
        <input v-model="monthSearch" class="search-input narrow" placeholder="搜索姓名（拼音首字母）">
        <label class="check"><input type="checkbox" v-model="monthOnlyAbnormal"> 只看有异常的</label>
        <button class="btn" @click="onExportDetail">导出明细</button>
        <button class="btn btn-primary" @click="onExportSummary">导出汇总 Excel</button>
      </div>

      <div class="stat-strip">
        <span>应出勤 <b>{{ monthDayCount }}</b> 天</span>
        <span class="sep"></span>
        <span>平均出勤率 <b :class="avgRate < 0.95 ? 'warn' : 'ok'">{{ (avgRate * 100).toFixed(1) }}%</b></span>
        <span class="sep"></span>
        <span>异常合计 <b class="warn">{{ summaryTotals.abnormal }}</b> 次</span>
        <span class="sep"></span>
        <span>请假学生 <b>{{ leaveStudentCount }}</b> 人 / {{ summaryTotals.leaveSpan }} 天</span>
        <span class="spacer"></span>
        <span class="muted" v-if="strayRecordCount > 0" :title="'这些记录所在的日期没有登记为上课日，因此不计入应出勤'">
          有 {{ strayRecordCount }} 条记录不在登记日上
        </span>
        <span class="muted">点行查看逐日明细</span>
      </div>

      <div class="month-table-wrap">
        <table class="month-table">
          <thead>
            <tr ref="headRow">
              <FrozenTh :index="0" :frozen="fc.isFrozen(0)" :boundary="fc.isBoundary(0)" :styleObj="fc.colStyle(0)" @toggle="fc.toggle">序号</FrozenTh>
              <FrozenTh :index="1" :frozen="fc.isFrozen(1)" :boundary="fc.isBoundary(1)" :styleObj="fc.colStyle(1)" sortable :sortDir="monthSort.dirOf('name')" @toggle="fc.toggle" @sort="monthSort.toggle('name')">姓名</FrozenTh>
              <FrozenTh :index="2" :frozen="fc.isFrozen(2)" :boundary="fc.isBoundary(2)" :styleObj="fc.colStyle(2)" sortable :sortDir="monthSort.dirOf('attended')" @toggle="fc.toggle" @sort="monthSort.toggle('attended')">出勤</FrozenTh>
              <FrozenTh :index="3" :frozen="fc.isFrozen(3)" :boundary="fc.isBoundary(3)" :styleObj="fc.colStyle(3)" sortable :sortDir="monthSort.dirOf('late')" @toggle="fc.toggle" @sort="monthSort.toggle('late')">迟到</FrozenTh>
              <FrozenTh :index="4" :frozen="fc.isFrozen(4)" :boundary="fc.isBoundary(4)" :styleObj="fc.colStyle(4)" sortable :sortDir="monthSort.dirOf('early')" @toggle="fc.toggle" @sort="monthSort.toggle('early')">早退</FrozenTh>
              <FrozenTh :index="5" :frozen="fc.isFrozen(5)" :boundary="fc.isBoundary(5)" :styleObj="fc.colStyle(5)" sortable :sortDir="monthSort.dirOf('leaveAffair')" @toggle="fc.toggle" @sort="monthSort.toggle('leaveAffair')">事假</FrozenTh>
              <FrozenTh :index="6" :frozen="fc.isFrozen(6)" :boundary="fc.isBoundary(6)" :styleObj="fc.colStyle(6)" sortable :sortDir="monthSort.dirOf('leaveSick')" @toggle="fc.toggle" @sort="monthSort.toggle('leaveSick')">病假</FrozenTh>
              <FrozenTh :index="7" :frozen="fc.isFrozen(7)" :boundary="fc.isBoundary(7)" :styleObj="fc.colStyle(7)" sortable :sortDir="monthSort.dirOf('absent')" @toggle="fc.toggle" @sort="monthSort.toggle('absent')">旷课</FrozenTh>
              <FrozenTh :index="8" :frozen="fc.isFrozen(8)" :boundary="fc.isBoundary(8)" :styleObj="fc.colStyle(8)" sortable :sortDir="monthSort.dirOf('official')" @toggle="fc.toggle" @sort="monthSort.toggle('official')">公假</FrozenTh>
              <FrozenTh :index="9" :frozen="fc.isFrozen(9)" :boundary="fc.isBoundary(9)" :styleObj="fc.colStyle(9)" sortable :sortDir="monthSort.dirOf('expected')" @toggle="fc.toggle" @sort="monthSort.toggle('expected')">应出勤</FrozenTh>
              <FrozenTh :index="10" :frozen="fc.isFrozen(10)" :boundary="fc.isBoundary(10)" :styleObj="fc.colStyle(10)" sortable :sortDir="monthSort.dirOf('rate')" @toggle="fc.toggle" @sort="monthSort.toggle('rate')">出勤率</FrozenTh>
              <FrozenTh :index="11" :frozen="fc.isFrozen(11)" :boundary="fc.isBoundary(11)" :styleObj="fc.colStyle(11)" sortable :sortDir="monthSort.dirOf('leaveSpan')" @toggle="fc.toggle" @sort="monthSort.toggle('leaveSpan')">请假天数</FrozenTh>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(st, i) in monthRows" :key="st.idNumber" :class="{ 'row-abnormal': st.abnormal > 0 }" class="clickable" @click="openDetail(st)">
              <td :class="[fc.colClass(0), 'col-no']" :style="fc.colStyle(0)">{{ i + 1 }}</td>
              <td :class="[fc.colClass(1), 'col-name']" :style="fc.colStyle(1)">{{ st.name }}</td>
              <td :class="[fc.colClass(2), 'num', 'ok']" :style="fc.colStyle(2)">{{ st.attended }}</td>
              <td :class="[fc.colClass(3), 'num', { bad: st.late > 0 }]" :style="fc.colStyle(3)">{{ st.late }}</td>
              <td :class="[fc.colClass(4), 'num', { bad: st.early > 0 }]" :style="fc.colStyle(4)">{{ st.early }}</td>
              <td :class="[fc.colClass(5), 'num', { bad: st.leaveAffair > 0 }]" :style="fc.colStyle(5)">{{ st.leaveAffair }}</td>
              <td :class="[fc.colClass(6), 'num', { bad: st.leaveSick > 0 }]" :style="fc.colStyle(6)">{{ st.leaveSick }}</td>
              <td :class="[fc.colClass(7), 'num', { bad: st.absent > 0 }]" :style="fc.colStyle(7)">{{ st.absent }}</td>
              <td :class="[fc.colClass(8), 'num']" :style="fc.colStyle(8)">{{ st.official }}</td>
              <td :class="[fc.colClass(9), 'num']" :style="fc.colStyle(9)">{{ st.expected }}</td>
              <td :class="[fc.colClass(10), 'num']" :style="fc.colStyle(10)">
                <span class="rate-bar"><i :style="{ width: (st.rate * 100) + '%' }"></i></span>
                {{ (st.rate * 100).toFixed(1) }}%
              </td>
              <td :class="[fc.colClass(11), 'num', { bad: st.leaveSpan > 0 }]" :style="fc.colStyle(11)">{{ st.leaveSpan }}</td>
            </tr>
            <tr class="row-total">
              <td class="col-no"></td>
              <td class="col-name">合计</td>
              <td class="num ok">{{ summaryTotals.attended }}</td>
              <td class="num">{{ summaryTotals.late }}</td>
              <td class="num">{{ summaryTotals.early }}</td>
              <td class="num">{{ summaryTotals.leaveAffair }}</td>
              <td class="num">{{ summaryTotals.leaveSick }}</td>
              <td class="num">{{ summaryTotals.absent }}</td>
              <td class="num">{{ summaryTotals.official }}</td>
              <td class="num">{{ summaryTotals.expected }}</td>
              <td class="num">{{ totalRateText }}</td>
              <td class="num">{{ summaryTotals.leaveSpan }}</td>
            </tr>
          </tbody>
        </table>
        <div v-if="monthRows.length === 0" class="empty-tip">该月暂无数据（请先到「每日登记」登记）</div>
      </div>
    </div>

    <!-- ===================== 请假弹窗 ===================== -->
    <div v-if="leaveOpen" class="mask" @click.self="leaveOpen = false">
      <div class="panel">
        <div class="panel-head">
          <span>{{ leaveForm.id ? '编辑请假' : '新增请假' }}</span>
          <button class="x" @click="leaveOpen = false">✕</button>
        </div>
        <div class="panel-body">
          <div class="field">
            <label>学生</label>
            <StudentPicker
              v-model:id-number="leaveForm.idNumber"
              v-model:name="leaveForm.name"
              :tag="leaveTagOf"
              :tag-warn="function (s) { return !!leaveTagOf(s) }"
              aria-label="请假学生"
              placeholder="点击选择，或输入姓名 / 拼音首字母"
              @select="onLeaveStudent"
            />
          </div>

          <div class="field">
            <label>类型</label>
            <div class="seg inline">
              <button v-for="t in LEAVE_TYPE_OPTIONS" :key="t" :class="{ on: leaveForm.type === t }" @click="leaveForm.type = t">{{ t }}</button>
            </div>
          </div>

          <div class="field">
            <label>请假区间</label>
            <div class="row2">
              <input type="date" v-model="leaveForm.startDate" class="input">
              <span class="to">至</span>
              <input type="date" v-model="leaveForm.endDate" class="input">
            </div>
            <div class="quick">
              <button class="btn small" @click="setRange(1)">1 天</button>
              <button class="btn small" @click="setRange(3)">3 天</button>
              <button class="btn small" @click="setRange(7)">一周</button>
              <span class="muted">共 {{ formDays }} 天</span>
            </div>
          </div>

          <div class="field">
            <label>原因（必填）</label>
            <input v-model="leaveForm.reason" class="input" placeholder="如：家中有事 / 感冒发烧">
            <div class="quick">
              <button v-for="r in REASON_PRESETS" :key="r" class="btn small" @click="leaveForm.reason = r">{{ r }}</button>
            </div>
          </div>

          <div class="field">
            <label>备注（可选）</label>
            <input v-model="leaveForm.remark" class="input" placeholder="如：已与家长电话确认">
          </div>

          <p class="warn-line" v-if="formConflict">
            该生 {{ formConflict.startDate }}~{{ formConflict.endDate }} 已有{{ formConflict.type }}记录，请先修改或删除原记录
          </p>
        </div>
        <div class="panel-foot">
          <button class="btn" @click="leaveOpen = false">取消</button>
          <button class="btn btn-primary" :disabled="!!formConflict" @click="saveLeave">{{ leaveForm.id ? '保存' : '添加' }}</button>
        </div>
      </div>
    </div>

    <!-- ===================== 销假弹窗 ===================== -->
    <div v-if="revokeTarget" class="mask" @click.self="revokeTarget = null">
      <div class="panel narrow-panel">
        <div class="panel-head">
          <span>销假 · {{ revokeTarget.name }}</span>
          <button class="x" @click="revokeTarget = null">✕</button>
        </div>
        <div class="panel-body">
          <p class="muted">原计划 {{ revokeTarget.startDate }} ~ {{ revokeTarget.endDate }}（{{ att.leaveDays(revokeTarget) }} 天）</p>
          <div class="field">
            <label>实际返校日期（当天起算出勤）</label>
            <input type="date" v-model="revokeDate" class="input">
          </div>
        </div>
        <div class="panel-foot">
          <button class="btn" @click="revokeTarget = null">取消</button>
          <button class="btn btn-primary" @click="doRevoke">确认销假</button>
        </div>
      </div>
    </div>

    <!-- ===================== 逐日明细下钻 ===================== -->
    <div v-if="detailTarget" class="mask" @click.self="detailTarget = null">
      <div class="panel wide-panel">
        <div class="panel-head">
          <span>{{ detailTarget.name }} · {{ monthLabel() }} 逐日明细</span>
          <button class="x" @click="detailTarget = null">✕</button>
        </div>
        <div class="panel-body">
          <label class="check"><input type="checkbox" v-model="detailShowAll"> 显示全部日期（含出勤）</label>
          <div class="detail-list">
            <div v-for="r in detailRows" :key="r.date" class="detail-row">
              <span class="d-date">{{ r.date.slice(5) }}</span>
              <span class="d-status" :class="'st-' + r.status">{{ r.status }}</span>
              <span class="d-src">{{ sourceText(r) }}</span>
              <span class="d-note">{{ r.remark || (r.leaveReason ? r.leaveReason + '（请假）' : '') }}</span>
            </div>
            <div v-if="detailRows.length === 0" class="empty-tip">该月没有异常记录</div>
          </div>
        </div>
        <div class="panel-foot">
          <button class="btn" @click="detailTarget = null">关闭</button>
        </div>
      </div>
    </div>

    <!-- ===================== 确认弹窗 ===================== -->
    <div v-if="confirmState" class="mask" @click.self="confirmState = null">
      <div class="panel narrow-panel">
        <div class="panel-head">
          <span>{{ confirmState.title }}</span>
          <button class="x" @click="confirmState = null">✕</button>
        </div>
        <div class="panel-body">
          <p class="confirm-body">{{ confirmState.body }}</p>
        </div>
        <div class="panel-foot">
          <button class="btn" @click="confirmState = null">取消</button>
          <button class="btn" :class="confirmState.danger ? 'btn-danger' : 'btn-primary'" @click="runConfirm">{{ confirmState.okText }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.attendance-page { padding: 14px 18px; display: flex; flex-direction: column; height: 100%; gap: 10px; }
.att-tabs { display: flex; gap: 6px; background: var(--bg-card); border-radius: 8px; padding: 6px; box-shadow: 0 1px 3px rgba(0,0,0,0.06); width: fit-content; }
.att-tabs button { border: none; background: none; padding: 7px 16px; font-size: 14px; border-radius: 6px; cursor: pointer; color: var(--gray-500); font-family: inherit; position: relative; }
.att-tabs button.active { background: var(--primary); color: white; font-weight: 600; }
.tab-badge {
  position: absolute; top: 1px; right: 3px; min-width: 16px; height: 16px; line-height: 16px;
  background: var(--danger); color: #fff; border-radius: 8px; font-size: 10px; padding: 0 4px; text-align: center;
  box-shadow: 0 0 0 2px var(--bg-card);
}
.att-card { background: var(--bg-card); border-radius: 8px; padding: 12px 14px; box-shadow: 0 1px 3px rgba(0,0,0,0.06); flex: 1; min-height: 0; display: flex; flex-direction: column; }
.spacer { flex: 1; }
.muted { color: var(--gray-400); font-size: 12px; }
.btn { padding: 6px 12px; border: 1px solid var(--gray-300); border-radius: 6px; background: var(--bg-card); cursor: pointer; font-size: 13px; font-family: inherit; color: var(--text); }
.btn:hover { background: var(--gray-50); }
.btn.small { padding: 3px 8px; font-size: 12px; }
.btn-primary { background: var(--primary); color: #fff; border-color: var(--primary); }
.btn-primary:hover { background: var(--primary-dark); }
.btn-primary:disabled { opacity: .5; cursor: not-allowed; }
.btn-danger { background: var(--danger); color: #fff; border-color: var(--danger); }
.btn.danger { color: var(--danger); border-color: var(--danger); }
.icon-btn { width: 28px; height: 28px; border: 1px solid var(--gray-300); background: var(--bg-card); border-radius: 6px; cursor: pointer; font-size: 15px; line-height: 1; color: var(--gray-600); }
.icon-btn:hover { background: var(--gray-50); }
.toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
.date-nav { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.date-input, .mini-select, .input { padding: 5px 8px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 13px; font-family: inherit; background: var(--bg-card); color: var(--text); }
.weekday { font-size: 12px; color: var(--gray-500); }
.month-text { font-size: 15px; font-weight: 600; }
.search-input { padding: 6px 10px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 13px; width: 260px; font-family: inherit; background: var(--bg-card); color: var(--text); }
.search-input.narrow { width: 180px; }
.chip { font-size: 11px; padding: 2px 8px; border-radius: 10px; border: 1px solid transparent; white-space: nowrap; }
.chip-ok { color: var(--success); background: var(--success-light, rgba(34,197,94,.12)); }
.chip-idle { color: var(--gray-500); background: var(--gray-100); }
.chip-warn { color: var(--warning); background: var(--warning-light); }

.stat-strip { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 13px; color: var(--gray-500); margin-bottom: 8px; padding: 8px 12px; background: var(--gray-50); border-radius: 6px; }
.stat-strip b { color: var(--text); font-variant-numeric: tabular-nums; }
.stat-strip b.ok { color: var(--success); }
.stat-strip b.warn { color: var(--danger); }
.sep { width: 1px; height: 12px; background: var(--gray-200); }
.subbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
.check { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--gray-500); cursor: pointer; }

/* ===== 每日登记列表 ===== */
.daily-list { flex: 1; min-height: 0; overflow: auto; border: 1px solid var(--gray-200); border-radius: 8px; }
.daily-head, .daily-row { display: grid; grid-template-columns: 26px minmax(160px, 1.4fr) 104px minmax(140px, 1.6fr) 92px; align-items: center; gap: 8px; padding: 4px 10px; font-size: 13px; }
.daily-head { position: sticky; top: 0; z-index: 2; background: var(--gray-50); border-bottom: 2px solid var(--gray-200); font-size: 12px; color: var(--gray-500); font-weight: 600; }
.daily-row { border-bottom: 1px solid var(--gray-100); }
.daily-row:nth-child(odd) { background: var(--gray-50); }
.daily-row.leaveRow { background: var(--warning-light); }
.daily-row.picked { outline: 1px solid var(--primary); outline-offset: -1px; }
.c-name { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap; }
.c-name .nm { font-weight: 600; }
.c-name .cls { font-size: 11px; color: var(--gray-400); background: var(--gray-100); border-radius: 8px; padding: 0 6px; }
.tag-leave { font-size: 11px; color: var(--warning); background: var(--warning-light); border: 1px dashed var(--warning); padding: 0 6px; border-radius: 8px; white-space: nowrap; }
.tag-override { font-size: 11px; color: var(--primary); background: var(--primary-light); padding: 0 6px; border-radius: 8px; }
.status-select { padding: 3px 6px; border: 1px solid var(--gray-200); border-radius: 6px; font-size: 12px; font-family: inherit; width: 96px; background: var(--bg-card); color: var(--text); }
.status-select.st-迟到 { color: #d97706; border-color: #f59e0b; }
.status-select.st-早退 { color: #b45309; border-color: #f59e0b; }
.status-select.st-事假 { color: #2563eb; border-color: #93c5fd; }
.status-select.st-病假 { color: #dc2626; border-color: #fca5a5; }
.status-select.st-旷课 { color: #b91c1c; border-color: #ef4444; font-weight: 600; }
.status-select.st-公假 { color: #6d28d9; border-color: #c4b5fd; }
.note-input { width: 100%; padding: 3px 8px; border: 1px solid var(--gray-200); border-radius: 6px; font-size: 12px; font-family: inherit; background: var(--bg-card); color: var(--text); }
.note-text { font-size: 12px; color: var(--gray-500); display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.c-act { display: flex; justify-content: flex-end; }

/* ===== 请假列表 ===== */
.seg { display: inline-flex; border: 1px solid var(--gray-300); border-radius: 6px; overflow: hidden; }
.seg button { border: none; background: var(--bg-card); padding: 5px 10px; font-size: 12px; cursor: pointer; color: var(--gray-500); font-family: inherit; }
.seg button + button { border-left: 1px solid var(--gray-200); }
.seg button.on { background: var(--primary); color: #fff; }
.seg.inline { border-radius: 6px; }
.leave-list { flex: 1; min-height: 0; overflow: auto; border: 1px solid var(--gray-200); border-radius: 8px; }
.leave-head, .leave-row { display: grid; grid-template-columns: minmax(90px, .9fr) 56px minmax(120px, 1fr) minmax(170px, 1.3fr) 54px minmax(140px, 1.3fr) 210px; align-items: center; gap: 8px; padding: 5px 10px; font-size: 13px; }
.leave-head { position: sticky; top: 0; z-index: 2; background: var(--gray-50); border-bottom: 2px solid var(--gray-200); font-size: 12px; color: var(--gray-500); font-weight: 600; }
.leave-row { border-bottom: 1px solid var(--gray-100); }
.leave-row.phase-active { background: var(--warning-light); }
.lv-name .nm { font-weight: 600; }
.type-chip { font-size: 11px; padding: 1px 7px; border-radius: 8px; }
.type-chip.sick { background: var(--danger-light); color: var(--danger); }
.type-chip.affair { background: var(--warning-light); color: var(--warning); }
.phase-chip { font-size: 11px; padding: 1px 7px; border-radius: 8px; }
.p-active { background: var(--danger); color: #fff; }
.p-pending { background: var(--primary-light); color: var(--primary); }
.p-ended { background: var(--gray-100); color: var(--gray-500); }
.remain { font-size: 11px; color: var(--danger); margin-left: 5px; white-space: nowrap; }
.lv-date { font-size: 12px; color: var(--gray-600); white-space: nowrap; }
.returned { margin-left: 6px; font-size: 11px; color: var(--success); }
.lv-days { font-size: 12px; color: var(--gray-600); }
.lv-reason { font-size: 12px; color: var(--gray-600); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.lv-ops { display: flex; gap: 4px; justify-content: flex-end; flex-wrap: wrap; }
.foot-tip { font-size: 12px; color: var(--gray-400); margin-top: 8px; }

/* ===== 月度表 ===== */
.month-table-wrap { flex: 1; min-height: 0; overflow: auto; border: 1px solid var(--gray-200); border-radius: 8px; }
.month-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; }
.month-table th {
  position: sticky; top: 0; background: var(--gray-50); border-bottom: 2px solid var(--gray-200);
  padding: 7px 10px; text-align: left; white-space: nowrap; z-index: 1; font-size: 12px; color: var(--gray-600);
}
.month-table td { border-bottom: 1px solid var(--gray-100); padding: 6px 10px; white-space: nowrap; }
.month-table tbody tr.clickable { cursor: pointer; }
.month-table tbody tr:hover { background: var(--gray-50); }
.col-no { width: 44px; color: var(--gray-400); }
.col-name { font-weight: 600; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.num.ok { color: var(--success); }
.num.bad { color: var(--danger); font-weight: 600; }
.row-abnormal { background: var(--warning-light); }
.row-total td { background: var(--gray-100); font-weight: 700; border-top: 2px solid var(--gray-200); }
.rate-bar { display: inline-block; width: 54px; height: 8px; background: var(--gray-100); border-radius: 4px; margin-right: 6px; vertical-align: middle; overflow: hidden; }
.rate-bar i { display: block; height: 100%; background: var(--success); border-radius: 4px; }
.empty-tip { text-align: center; color: var(--gray-400); padding: 24px 0; font-size: 13px; }

/* ===== 弹窗 ===== */
.mask { position: fixed; inset: 0; background: rgba(0,0,0,.35); display: flex; align-items: center; justify-content: center; z-index: 70; }
.panel { background: var(--bg-card); border-radius: 10px; width: 460px; max-width: 94vw; max-height: 88vh; display: flex; flex-direction: column; box-shadow: 0 12px 36px rgba(0,0,0,.24); }
.panel.narrow-panel { width: 380px; }
.panel.wide-panel { width: 560px; }
.panel-head { display: flex; justify-content: space-between; align-items: center; padding: 14px 16px; border-bottom: 1px solid var(--gray-200); font-size: 15px; font-weight: 600; }
.panel-head .x { border: none; background: none; cursor: pointer; color: var(--gray-400); font-size: 14px; }
.panel-body { padding: 14px 16px; overflow: auto; flex: 1; min-height: 0; }
.panel-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--gray-200); }
.field { margin-bottom: 12px; }
.field > label { display: block; font-size: 12px; color: var(--gray-500); margin-bottom: 5px; }
.field .input { width: 100%; box-sizing: border-box; }
.row2 { display: flex; align-items: center; gap: 8px; }
.row2 .input { flex: 1; }
.to { font-size: 12px; color: var(--gray-400); }
.quick { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
.warn-line { margin: 4px 0 0; font-size: 12px; color: var(--danger); background: var(--danger-light); padding: 6px 10px; border-radius: 6px; }
.confirm-body { margin: 0; font-size: 13px; color: var(--gray-600); line-height: 1.6; }
.detail-list { margin-top: 8px; border: 1px solid var(--gray-200); border-radius: 8px; max-height: 52vh; overflow: auto; }
.detail-row { display: grid; grid-template-columns: 70px 78px 76px 1fr; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--gray-100); font-size: 13px; align-items: center; }
.detail-row:nth-child(even) { background: var(--gray-50); }
.d-date { color: var(--gray-600); font-variant-numeric: tabular-nums; }
.d-status { font-size: 12px; font-weight: 600; }
.d-status.st-迟到, .d-status.st-早退 { color: #d97706; }
.d-status.st-事假 { color: #2563eb; }
.d-status.st-病假 { color: #dc2626; }
.d-status.st-旷课 { color: #b91c1c; }
.d-status.st-公假 { color: #6d28d9; }
.d-status.st-出勤 { color: var(--success); }
.d-src { font-size: 11px; color: var(--gray-400); }
.d-note { font-size: 12px; color: var(--gray-500); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

@media (max-width: 900px) {
  .attendance-page { padding: 10px; }
  .search-input, .search-input.narrow { width: 100%; }
  .daily-head, .daily-row { grid-template-columns: 24px minmax(120px, 1.2fr) 92px minmax(90px, 1fr); }
  .daily-head .c-act, .daily-row .c-act { display: none; }
  .leave-head, .leave-row { grid-template-columns: minmax(80px, 1fr) 52px minmax(96px, 1fr) minmax(120px, 1.2fr); }
  .leave-head .lv-days, .leave-row .lv-days,
  .leave-head .lv-reason, .leave-row .lv-reason,
  .leave-head .lv-ops, .leave-row .lv-ops { display: none; }
}
</style>
