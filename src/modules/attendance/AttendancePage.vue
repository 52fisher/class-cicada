<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useAttendanceStore } from './store/useAttendanceStore'
import { useStudentStore } from '../../shared/store/useStudentStore'
import { useUIStore } from '../../shared/store/useUIStore'
import { toLocalDateString } from '../../shared/utils/formatHelper'
import { matchQuery } from '../../shared/utils/pinyinSearch'
import { ATTENDANCE_STATUS_OPTIONS, LEAVE_TYPE_OPTIONS } from './types'
import type { AttendanceStatus, LeaveRecord } from './types'
import { exportMonthSummaryExcel, exportMonthDetailExcel } from './utils/attendanceExport'

const att = useAttendanceStore()
const studentStore = useStudentStore()
const ui = useUIStore()

onMounted(function() {
  att.init()
  att.startAutoSave()
  // 同步学生库最新姓名
  if (studentStore.students.length > 0) att.syncStudentInfo(studentStore.students)
})

// ===== Tab =====
const tab = ref<'daily' | 'leave' | 'month'>('daily')

// ===== 每日登记 =====
const today = toLocalDateString()
const dailyDate = ref(today)
const dailySearch = ref('')

/** 某学生某天当前状态 */
function statusOf(idNumber: string): string {
  const r = att.findRecord(dailyDate.value, idNumber)
  return r ? r.status : '出勤'
}
function noteOf(idNumber: string): string {
  const r = att.findRecord(dailyDate.value, idNumber)
  return r ? r.remark : ''
}
function onStatusChange(idNumber: string, name: string, ev: Event) {
  const v = (ev.target as HTMLSelectElement).value as AttendanceStatus | ''
  const note = v === '' || v === '出勤' ? '' : noteOf(idNumber)
  att.setStatus(dailyDate.value, idNumber, name, v, note)
}
function onNoteChange(idNumber: string, ev: Event) {
  // 备注输入框仅在状态非出勤时显示，直接更新已有记录
  const r = att.findRecord(dailyDate.value, idNumber)
  const v = (ev.target as HTMLInputElement).value
  if (r) att.updateRecordNote(r.id, v)
}

/** 当天异常人数 */
const dailyAbnormalCount = computed(function() {
  return att.dayRecords(dailyDate.value).length
})
/** 当天请假中人数（请假记录覆盖今天） */
const dailyOnLeaveCount = computed(function() {
  let n = 0
  for (const l of att.leaves) {
    if (l.startDate <= dailyDate.value && dailyDate.value <= l.endDate) n++
  }
  return n
})
function markAllPresent() {
  const n = att.setAllPresent(dailyDate.value)
  ui.showToast(n > 0 ? '已清空当天 ' + n + ' 条考勤记录（全班出勤）' : '当天已是全员出勤')
}
function statusLabel(v: string): string {
  const o = ATTENDANCE_STATUS_OPTIONS.find(function(x) { return x.val === v })
  return o ? o.label : '出勤'
}

/** 学生列表（拼音搜索 + 请假标记） */
const dailyStudents = computed(function() {
  const q = dailySearch.value.trim()
  const list = studentStore.students.filter(function(s) { return s.name })
  if (!q) return list
  return list.filter(function(s) {
    return matchQuery(q, s.name || '', s.idNumber || '')
  })
})

// ===== 请假管理 =====
const leaveOpen = ref(false)
const leaveForm = ref<{ id: string | null; idNumber: string; name: string; startDate: string; endDate: string; type: '事假' | '病假'; reason: string; remark: string }>({
  id: null, idNumber: '', name: '', startDate: today, endDate: today, type: '事假', reason: '', remark: ''
})
const leaveSearch = ref('')

function openAddLeave() {
  leaveForm.value = { id: null, idNumber: '', name: '', startDate: dailyDate.value, endDate: dailyDate.value, type: '事假', reason: '', remark: '' }
  leaveOpen.value = true
}
function openEditLeave(l: LeaveRecord) {
  leaveForm.value = { id: l.id, idNumber: l.idNumber, name: l.name, startDate: l.startDate, endDate: l.endDate, type: l.type, reason: l.reason, remark: l.remark }
  leaveOpen.value = true
}
function pickLeaveStudent(idNumber: string, name: string) {
  leaveForm.value.idNumber = idNumber
  leaveForm.value.name = name
  leavePickOpen.value = false
}
function saveLeave() {
  const f = leaveForm.value
  if (!f.idNumber) { ui.showToast('请选择请假学生', 'error'); return }
  if (!f.reason.trim()) { ui.showToast('请填写请假原因', 'error'); return }
  if (f.endDate < f.startDate) { ui.showToast('结束日期不能早于开始日期', 'error'); return }
  if (f.id) {
    att.updateLeave(f.id, { idNumber: f.idNumber, name: f.name, startDate: f.startDate, endDate: f.endDate, type: f.type, reason: f.reason.trim(), remark: f.remark.trim() })
    ui.showToast('请假记录已更新')
  } else {
    att.addLeave({ idNumber: f.idNumber, name: f.name, startDate: f.startDate, endDate: f.endDate, type: f.type, reason: f.reason.trim(), remark: f.remark.trim() })
    ui.showToast('请假记录已添加')
  }
  leaveOpen.value = false
}
function removeLeave(l: LeaveRecord) {
  if (!confirm('确定删除 ' + l.name + ' 的请假记录？')) return
  att.deleteLeave(l.id)
  ui.showToast('已删除')
}
/** 请假天数（含首尾） */
function leaveDays(l: LeaveRecord): number {
  const s = new Date(l.startDate + 'T00:00:00').getTime()
  const e = new Date(l.endDate + 'T00:00:00').getTime()
  return Math.round((e - s) / 86400000) + 1
}
const sortedLeaves = computed(function() {
  const q = leaveSearch.value.trim()
  let list = att.leaves.slice().sort(function(a, b) { return b.startDate.localeCompare(a.startDate) })
  if (q) list = list.filter(function(l) { return matchQuery(q, l.name, l.idNumber) })
  return list
})
const leavePickOpen = ref(false)
const leavePickSearch = ref('')
const leavePickStudents = computed(function() {
  const q = leavePickSearch.value.trim()
  let list = studentStore.students.filter(function(s) { return s.name })
  if (q) list = list.filter(function(s) { return matchQuery(q, s.name || '', s.idNumber || '') })
  return list
})

// ===== 月度汇总 =====
const now = new Date()
const summaryYear = ref(now.getFullYear())
const summaryMonth = ref(now.getMonth() + 1)
const yearOptions = computed(function() {
  const y = now.getFullYear()
  return [y - 1, y, y + 1]
})
function prevMonth() {
  if (summaryMonth.value === 1) { summaryMonth.value = 12; summaryYear.value-- } else summaryMonth.value--
}
function nextMonth() {
  if (summaryMonth.value === 12) { summaryMonth.value = 1; summaryYear.value++ } else summaryMonth.value++
}
const summaryList = computed(function() {
  return att.monthSummary(summaryYear.value, summaryMonth.value, studentStore.students)
})
const summaryTotals = computed(function() {
  return att.monthTotals(summaryList.value)
})
const monthDates = computed(function() {
  return att.monthDates(summaryYear.value, summaryMonth.value)
})
function 学年(): string {
  const m = summaryMonth.value
  const y = summaryYear.value
  // 8-12 月为上学期（今年-明年）；3-7 月为下学期（去年-今年）
  const start = m >= 8 ? y : y - 1
  return start + '-' + (start + 1)
}
function monthLabel(): string {
  return summaryYear.value + '年' + summaryMonth.value + '月'
}
async function onExportSummary() {
  await exportMonthSummaryExcel(学年(), summaryMonth.value, summaryList.value, summaryTotals.value)
  ui.showToast('已导出月度考勤汇总')
}
async function onExportDetail() {
  if (monthDates.value.length === 0) { ui.showToast('该月暂无考勤记录', 'error'); return }
  await exportMonthDetailExcel(学年(), summaryMonth.value, monthDates.value, function(d) { return att.dayRecords(d) }, att.leaves)
  ui.showToast('已导出月度考勤明细')
}
</script>

<template>
  <div class="attendance-page">
    <div class="att-tabs">
      <button :class="{ active: tab === 'daily' }" @click="tab = 'daily'">每日登记</button>
      <button :class="{ active: tab === 'leave' }" @click="tab = 'leave'">请假管理<span v-if="att.leaves.length" class="tab-badge">{{ att.leaves.length }}</span></button>
      <button :class="{ active: tab === 'month' }" @click="tab = 'month'">月度汇总</button>
    </div>

    <!-- ===== 每日登记 ===== -->
    <div v-if="tab === 'daily'" class="att-card">
      <div class="daily-toolbar">
        <label class="date-label">日期
          <input type="date" v-model="dailyDate" class="date-input" />
        </label>
        <span class="daily-info">班级 {{ studentStore.students.length }} 人 · 今日异常 <b class="warn">{{ dailyAbnormalCount }}</b> 人 · 请假中 {{ dailyOnLeaveCount }} 人</span>
        <span class="spacer"></span>
        <button class="btn" @click="markAllPresent">一键全部出勤</button>
      </div>
      <div class="daily-subbar">
        <input v-model="dailySearch" class="search-input" placeholder="搜索学生姓名（支持拼音首字母，如 abdl→阿不都拉）" />
        <span class="hint">出勤无需操作；仅需标记迟到 / 请假 / 旷课等异常学生</span>
      </div>
      <div class="daily-list">
        <div v-for="s in dailyStudents" :key="s.idNumber" class="daily-row">
          <span class="d-name">
            {{ s.name }}
            <span v-if="att.onLeave(s.idNumber || '', dailyDate)" class="leave-tag" title="该生请假中">请假中</span>
          </span>
          <span class="d-remark">{{ s.classNo ? s.classNo + '班' : '' }}</span>
          <select
            class="status-select"
            :value="statusOf(s.idNumber || '')"
            @change="onStatusChange(s.idNumber || '', s.name || '', $event)"
          >
            <option value="出勤">出勤</option>
            <option v-for="o in ATTENDANCE_STATUS_OPTIONS" :key="o.val" :value="o.val">{{ o.label }}</option>
          </select>
          <input
            v-if="statusOf(s.idNumber || '') !== '出勤'"
            class="note-input"
            :value="noteOf(s.idNumber || '')"
            placeholder="备注（可选）"
            @change="onNoteChange(s.idNumber || '', $event)"
          />
          <span v-else class="note-empty"></span>
        </div>
        <div v-if="dailyStudents.length === 0" class="empty-tip">无匹配学生</div>
      </div>
    </div>

    <!-- ===== 请假管理 ===== -->
    <div v-if="tab === 'leave'" class="att-card">
      <div class="leave-toolbar">
        <input v-model="leaveSearch" class="search-input" placeholder="搜索学生姓名（支持拼音首字母）" />
        <span class="spacer"></span>
        <button class="btn btn-primary" @click="openAddLeave">＋ 新增请假</button>
      </div>
      <div class="leave-list">
        <div v-for="l in sortedLeaves" :key="l.id" class="leave-row">
          <span class="lv-name">{{ l.name }}</span>
          <span class="lv-type" :class="l.type === '病假' ? 'lv-sick' : 'lv-affair'">{{ l.type }}</span>
          <span class="lv-date">{{ l.startDate }} ~ {{ l.endDate }}（{{ leaveDays(l) }} 天）</span>
          <span class="lv-reason" :title="l.reason">{{ l.reason }}</span>
          <span class="lv-note" :title="l.remark">{{ l.remark }}</span>
          <span class="spacer"></span>
          <button class="btn small" @click="openEditLeave(l)">编辑</button>
          <button class="btn small danger" @click="removeLeave(l)">删除</button>
        </div>
        <div v-if="sortedLeaves.length === 0" class="empty-tip">暂无请假记录，点击"＋ 新增请假"添加</div>
      </div>
      <p class="leave-tip">提示：请假期间在"每日登记"中该生会显示"请假中"标记；若当天仅需请假，也可直接在每日登记中标记事假/病假。</p>
    </div>

    <!-- ===== 月度汇总 ===== -->
    <div v-if="tab === 'month'" class="att-card">
      <div class="month-toolbar">
        <button class="btn" @click="prevMonth">‹</button>
        <select v-model="summaryYear" class="year-select">
          <option v-for="y in yearOptions" :key="y" :value="y">{{ y }}年</option>
        </select>
        <span class="month-text">{{ summaryMonth }}月</span>
        <button class="btn" @click="nextMonth">›</button>
        <span class="month-label">{{ 学年() }}学年 {{ monthLabel() }}</span>
        <span class="spacer"></span>
        <button class="btn" @click="onExportDetail">导出当月明细</button>
        <button class="btn btn-primary" @click="onExportSummary">导出汇总 Excel</button>
      </div>
      <div class="month-table-wrap">
        <table class="month-table">
          <thead>
            <tr>
              <th>序号</th><th>姓名</th><th>出勤</th><th>迟到</th><th>早退</th><th>事假</th><th>病假</th><th>旷课</th><th>公假</th><th>应出勤</th><th>出勤率</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(st, i) in summaryList" :key="st.idNumber" :class="{ 'row-abnormal': st.late + st.absent > 0 }">
              <td class="col-no">{{ i + 1 }}</td>
              <td class="col-name">{{ st.name }}</td>
              <td class="num ok">{{ st.attended }}</td>
              <td class="num" :class="{ bad: st.late > 0 }">{{ st.late }}</td>
              <td class="num" :class="{ bad: st.early > 0 }">{{ st.early }}</td>
              <td class="num" :class="{ bad: st.leaveAffair > 0 }">{{ st.leaveAffair }}</td>
              <td class="num" :class="{ bad: st.leaveSick > 0 }">{{ st.leaveSick }}</td>
              <td class="num" :class="{ bad: st.absent > 0 }">{{ st.absent }}</td>
              <td class="num">{{ st.official }}</td>
              <td class="num">{{ st.expected }}</td>
              <td class="num">
                <span class="rate-bar"><i :style="{ width: (st.rate * 100) + '%' }"></i></span>
                {{ (st.rate * 100).toFixed(1) }}%
              </td>
            </tr>
            <tr class="row-total">
              <td class="col-no"></td>
              <td class="col-name">合计</td>
              <td class="num ok"></td>
              <td class="num">{{ summaryTotals.late }}</td>
              <td class="num">{{ summaryTotals.early }}</td>
              <td class="num">{{ summaryTotals.leaveAffair }}</td>
              <td class="num">{{ summaryTotals.leaveSick }}</td>
              <td class="num">{{ summaryTotals.absent }}</td>
              <td class="num">{{ summaryTotals.official }}</td>
              <td class="num">{{ summaryTotals.expected }}</td>
              <td class="num"></td>
            </tr>
          </tbody>
        </table>
        <div v-if="monthDates.length === 0" class="empty-tip">该月暂无考勤记录（请先到"每日登记"登记）</div>
      </div>
    </div>

    <!-- ===== 请假弹窗 ===== -->
    <div v-if="leaveOpen" class="lv-mask" @click.self="leaveOpen = false">
      <div class="lv-panel">
        <div class="lv-head">
          <span>{{ leaveForm.id ? '编辑请假' : '新增请假' }}</span>
          <button class="fp-close" @click="leaveOpen = false">✕</button>
        </div>
        <div class="lv-field">
          <label class="lv-label">学生</label>
          <div class="lv-stu-row">
            <input class="lv-input lv-stu-readonly" :value="leaveForm.name" readonly placeholder="点击右侧选择学生" />
            <button class="btn small" @click="leavePickOpen = !leavePickOpen">选择学生</button>
          </div>
          <div v-if="leavePickOpen" class="lv-pick">
            <input v-model="leavePickSearch" class="search-input" placeholder="搜索（支持拼音首字母）" />
            <div class="lv-pick-list">
              <button v-for="s in leavePickStudents" :key="s.idNumber" class="lv-pick-item" @click="pickLeaveStudent(s.idNumber || '', s.name || '')">
                {{ s.name }}<span class="lv-pick-cls">{{ s.classNo ? s.classNo + '班' : '' }}</span>
              </button>
              <div v-if="leavePickStudents.length === 0" class="empty-tip">无匹配学生</div>
            </div>
          </div>
        </div>
        <div class="lv-field">
          <label class="lv-label">类型</label>
          <select v-model="leaveForm.type" class="lv-input">
            <option v-for="t in LEAVE_TYPE_OPTIONS" :key="t" :value="t">{{ t }}</option>
          </select>
        </div>
        <div class="lv-field lv-dates">
          <div>
            <label class="lv-label">开始日期</label>
            <input type="date" v-model="leaveForm.startDate" class="lv-input" />
          </div>
          <div>
            <label class="lv-label">结束日期</label>
            <input type="date" v-model="leaveForm.endDate" class="lv-input" />
          </div>
        </div>
        <div class="lv-field">
          <label class="lv-label">原因（必填）</label>
          <input v-model="leaveForm.reason" class="lv-input" placeholder="如：家中有事 / 感冒发烧" />
        </div>
        <div class="lv-field">
          <label class="lv-label">备注（可选）</label>
          <input v-model="leaveForm.remark" class="lv-input" placeholder="如：已与家长电话确认" />
        </div>
        <div class="lv-foot">
          <button class="btn" @click="leaveOpen = false">取消</button>
          <button class="btn btn-primary" @click="saveLeave">保存</button>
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
.tab-badge { position: absolute; top: 2px; right: 4px; background: var(--danger); color: white; border-radius: 8px; font-size: 10px; padding: 0 5px; }
.att-card { background: var(--bg-card); border-radius: 8px; padding: 12px 14px; box-shadow: 0 1px 3px rgba(0,0,0,0.06); flex: 1; min-height: 0; display: flex; flex-direction: column; }
.spacer { flex: 1; }
.btn { padding: 6px 12px; border: 1px solid var(--gray-300); border-radius: 6px; background: var(--bg-card); cursor: pointer; font-size: 13px; font-family: inherit; }
.btn-primary { background: var(--primary); color: white; border-color: var(--primary); }
.btn.small { padding: 3px 8px; font-size: 12px; }
.btn.danger { color: var(--danger); border-color: var(--danger); }
.search-input { padding: 6px 10px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 13px; width: 260px; font-family: inherit; }
.date-label { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--gray-500); }
.date-input { padding: 5px 8px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 13px; font-family: inherit; }
.daily-toolbar, .leave-toolbar, .month-toolbar, .daily-subbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
.daily-info { font-size: 13px; color: var(--gray-500); }
.daily-info .warn { color: var(--danger); }
.hint { font-size: 12px; color: var(--gray-400); }
.daily-list { flex: 1; overflow: auto; border: 1px solid var(--gray-100); border-radius: 8px; }
.daily-row { display: flex; align-items: center; gap: 8px; padding: 5px 10px; border-bottom: 1px solid var(--gray-100); font-size: 13px; }
.daily-row:nth-child(even) { background: var(--gray-50); }
.d-name { flex: 1; font-weight: 600; min-width: 120px; }
.leave-tag { font-size: 11px; color: var(--warning); background: var(--warning-light); padding: 1px 6px; border-radius: 6px; margin-left: 6px; }
.d-remark { width: 70px; color: var(--gray-400); font-size: 12px; }
.status-select { padding: 4px 6px; border: 1px solid var(--gray-200); border-radius: 6px; font-size: 13px; font-family: inherit; width: 90px; }
.note-input { padding: 4px 8px; border: 1px solid var(--gray-200); border-radius: 6px; font-size: 12px; font-family: inherit; flex: 1; min-width: 120px; max-width: 240px; }
.note-empty { flex: 1; }
.leave-list { flex: 1; overflow: auto; border: 1px solid var(--gray-100); border-radius: 8px; }
.leave-row { display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-bottom: 1px solid var(--gray-100); font-size: 13px; }
.lv-name { width: 110px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lv-type { font-size: 11px; padding: 1px 7px; border-radius: 8px; }
.lv-sick { background: var(--danger-light); color: var(--danger); }
.lv-affair { background: var(--warning-light); color: var(--warning); }
.lv-date { color: var(--gray-500); white-space: nowrap; }
.lv-reason { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--gray-700); min-width: 80px; }
.lv-note { width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--gray-400); }
.leave-tip { font-size: 12px; color: var(--gray-400); margin-top: 8px; }
.month-toolbar { }
.year-select { padding: 5px 8px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 13px; font-family: inherit; }
.month-text { font-size: 14px; font-weight: 600; }
.month-label { font-size: 12px; color: var(--gray-500); }
.month-table-wrap { flex: 1; overflow: auto; border: 1px solid var(--gray-100); border-radius: 8px; }
.month-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.month-table th { position: sticky; top: 0; background: var(--gray-50); border-bottom: 2px solid var(--gray-200); padding: 7px 10px; text-align: left; white-space: nowrap; z-index: 2; }
.month-table td { border-bottom: 1px solid var(--gray-100); padding: 6px 10px; white-space: nowrap; }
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
.lv-mask { position: fixed; inset: 0; background: rgba(0,0,0,0.35); display: flex; align-items: center; justify-content: center; z-index: 60; }
.lv-panel { background: var(--bg-card); border-radius: 10px; padding: 16px; width: 420px; max-width: 92vw; box-shadow: 0 10px 32px rgba(0,0,0,0.2); }
.lv-head { display: flex; justify-content: space-between; align-items: center; font-size: 15px; font-weight: 600; margin-bottom: 12px; }
.fp-close { border: none; background: none; cursor: pointer; color: var(--gray-400); font-size: 14px; }
.lv-field { margin-bottom: 10px; }
.lv-label { display: block; font-size: 12px; color: var(--gray-500); margin-bottom: 4px; }
.lv-input { width: 100%; padding: 6px 10px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 13px; font-family: inherit; box-sizing: border-box; }
.lv-stu-readonly { background: var(--gray-50); }
.lv-stu-row { display: flex; gap: 6px; align-items: center; }
.lv-pick { border: 1px solid var(--gray-200); border-radius: 8px; padding: 8px; margin-top: 6px; }
.lv-pick-list { max-height: 180px; overflow: auto; margin-top: 6px; }
.lv-pick-item { display: block; width: 100%; text-align: left; padding: 5px 8px; border: none; background: none; cursor: pointer; font-size: 13px; border-radius: 6px; font-family: inherit; }
.lv-pick-item:hover { background: var(--gray-50); }
.lv-pick-cls { color: var(--gray-400); font-size: 11px; margin-left: 8px; }
.lv-dates { display: flex; gap: 10px; }
.lv-dates > div { flex: 1; }
.lv-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
</style>
