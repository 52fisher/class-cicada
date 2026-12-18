<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useStudentStore } from '../shared/store/useStudentStore'
import { useUIStore } from '../shared/store/useUIStore'
import { useSocialSecurityStore } from '../modules/social-security/store/useSocialSecurityStore'
import { useGradeStore } from '../modules/grade/store/useGradeStore'
import { useClubStore } from '../modules/club/store/useClubStore'
import { useDormStore } from '../modules/dorm/store/useDormStore'
import { useHygieneStore } from '../modules/hygiene/store/useHygieneStore'
import { useAttendanceStore } from '../modules/attendance/store/useAttendanceStore'
import { toLocalDateString } from '../shared/utils/formatHelper'
import { HOME_MODULES } from '../shared/modules/registry'

const router = useRouter()
const ui = useUIStore()
const studentStore = useStudentStore()
const ssStore = useSocialSecurityStore()
const gradeStore = useGradeStore()
const clubStore = useClubStore()
const dormStore = useDormStore()
const hygieneStore = useHygieneStore()
const attendanceStore = useAttendanceStore()

const modules = HOME_MODULES

onMounted(function() {
  studentStore.init()
  ssStore.init()
  gradeStore.init()
  clubStore.init()
  dormStore.init()
  hygieneStore.init()
  attendanceStore.init()
})

// 基础信息统计
const studentStats = computed(function() {
  const total = studentStore.students.length
  const male = studentStore.students.filter(function(s) { return s.gender === '男' }).length
  const female = total - male
  const hasInsurance = studentStore.students.filter(function(s) { return s.insurance && s.insurance !== '未购买' }).length
  const hasSocialSecurity = studentStore.students.filter(function(s) { return s.socialSecurity && s.socialSecurity.trim() }).length
  return { total, male, female, hasInsurance, hasSocialSecurity }
})

// 困难认定统计（来自统一学生store的familyInfo，响应式）
const difficultyStats = computed(function() {
  const familyInfo = studentStore.familyInfo
  const total = familyInfo.length
  const levels: Record<string, number> = {}
  for (const f of familyInfo) {
    const lv = f.difficultyLevel || '未认定'
    levels[lv] = (levels[lv] || 0) + 1
  }
  return { total, levels }
})

// 社保卡统计
const ssStats = computed(function() { return ssStore.stats })

// 成绩管理统计
const gradeStats = computed(function() {
  return {
    exams: gradeStore.exams.length,
    currentExam: gradeStore.currentExam?.examName || '无',
    records: gradeStore.currentExam?.records.length || 0
  }
})

// 社团统计
const clubStats = computed(function() { return clubStore.stats })

// 宿舍统计
const dormStats = computed(function() { return dormStore.stats })

// 卫生值日统计
const hygieneStats = computed(function() {
  return {
    groups: hygieneStore.groups.length,
    members: hygieneStore.members.length,
    areas: hygieneStore.areas.length,
    duties: hygieneStore.duties.length,
    monitors: hygieneStore.members.filter(function(m) { return m.post === '卫生委员' }).length,
    current: hygieneStore.currentDuty ? ('第' + hygieneStore.currentDuty.roundNo + '轮') : '未生成'
  }
})

// 考勤统计
const attendanceStats = computed(function() {
  const today = toLocalDateString()
  // 记录里可能含“请假中手动标出勤”的覆盖记录，异常只统计非出勤
  const abnormal = attendanceStore.dayRecords(today).filter(function(r) { return r.status !== '出勤' }).length
  const leaves = attendanceStore.leaves.length
  const onLeaveToday = attendanceStore.activeLeaveCount(today)
  return { abnormal, leaves, onLeaveToday, records: attendanceStore.records.length }
})

function navigate(path: string) { router.push(path) }

async function exportDashboard() {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()

  // 工作表1：数据总览
  const overviewData: (string | number)[][] = [
    ['指标', '数值'],
    ['学生总数', studentStats.value.total],
    ['男生', studentStats.value.male],
    ['女生', studentStats.value.female],
    ['已购保险', studentStats.value.hasInsurance],
    ['已购社保', studentStats.value.hasSocialSecurity],
    ['生成时间', new Date().toLocaleString('zh-CN')]
  ]
  const ws1 = XLSX.utils.aoa_to_sheet(overviewData)
  ws1['!cols'] = [{ wch: 16 }, { wch: 24 }]
  XLSX.utils.book_append_sheet(wb, ws1, '数据总览')

  // 工作表2：模块数据汇总
  const moduleData: (string | number)[][] = [['模块', '指标', '数值']]
  // 困难认定
  moduleData.push(['困难认定', '认定总数', difficultyStats.value.total])
  for (const level in difficultyStats.value.levels) {
    moduleData.push(['困难认定', level, difficultyStats.value.levels[level]])
  }
  // 成绩管理
  moduleData.push(['成绩管理', '考试数', gradeStats.value.exams])
  moduleData.push(['成绩管理', '当前考试', gradeStats.value.currentExam])
  moduleData.push(['成绩管理', '成绩记录', gradeStats.value.records])
  // 选社团
  moduleData.push(['选社团', '社团数', clubStats.value.totalClubs])
  moduleData.push(['选社团', '总容量', clubStats.value.totalCapacity])
  moduleData.push(['选社团', '学生数', clubStats.value.totalStudents])
  moduleData.push(['选社团', '已选', clubStats.value.totalSelected])
  moduleData.push(['选社团', '未选', clubStats.value.unselected])
  moduleData.push(['选社团', '选择率(%)', clubStats.value.rate])
  // 宿舍管理
  moduleData.push(['宿舍管理', '楼栋数', dormStats.value.totalBuildings])
  moduleData.push(['宿舍管理', '房间数', dormStats.value.totalRooms])
  moduleData.push(['宿舍管理', '床位数', dormStats.value.totalBeds])
  moduleData.push(['宿舍管理', '已住', dormStats.value.occupiedBeds])
  moduleData.push(['宿舍管理', '空置', dormStats.value.vacantBeds])
  moduleData.push(['宿舍管理', '入住率(%)', dormStats.value.occupancyRate])
  // 社保卡
  moduleData.push(['社保卡管理', '卡数', ssStats.value.total])
  moduleData.push(['社保卡管理', '有照片', ssStats.value.withPhoto])
  moduleData.push(['社保卡管理', '有银行', ssStats.value.withBank])
  // 基础信息
  moduleData.push(['基础信息', '学生数', studentStats.value.total])
  moduleData.push(['基础信息', '已购保险', studentStats.value.hasInsurance])
  moduleData.push(['基础信息', '已购社保', studentStats.value.hasSocialSecurity])
  // 卫生值日
  moduleData.push(['卫生值日', '小组数', hygieneStats.value.groups])
  moduleData.push(['卫生值日', '值日成员', hygieneStats.value.members])
  moduleData.push(['卫生值日', '卫生区域', hygieneStats.value.areas])
  moduleData.push(['卫生值日', '已排周数', hygieneStats.value.duties])
  // 考勤管理
  moduleData.push(['考勤管理', '今日考勤异常', attendanceStats.value.abnormal])
  moduleData.push(['考勤管理', '请假记录数', attendanceStats.value.leaves])
  moduleData.push(['考勤管理', '今日请假中', attendanceStats.value.onLeaveToday])

  const ws2 = XLSX.utils.aoa_to_sheet(moduleData)
  ws2['!cols'] = [{ wch: 14 }, { wch: 16 }, { wch: 12 }]
  XLSX.utils.book_append_sheet(wb, ws2, '模块数据汇总')

  XLSX.writeFile(wb, '仪表盘数据_' + toLocalDateString() + '.xlsx')
  ui.showToast('仪表盘数据已导出', 'success')
}
</script>

<template>
  <div class="home-page">
    <!-- 顶部统计看板 -->
    <div class="section-header">
      <h2 class="section-title">数据总览</h2>
      <button class="btn-export" @click="exportDashboard">导出数据</button>
    </div>
    <div class="stats-row">
      <div class="stat-card blue">
        <div class="stat-value">{{ studentStats.total }}</div>
        <div class="stat-label">学生总数</div>
      </div>
      <div class="stat-card green">
        <div class="stat-value">{{ studentStats.male }}</div>
        <div class="stat-label">男生</div>
      </div>
      <div class="stat-card pink">
        <div class="stat-value">{{ studentStats.female }}</div>
        <div class="stat-label">女生</div>
      </div>
      <div class="stat-card orange">
        <div class="stat-value">{{ studentStats.hasInsurance }}</div>
        <div class="stat-label">已购保险</div>
      </div>
      <div class="stat-card cyan">
        <div class="stat-value">{{ studentStats.hasSocialSecurity }}</div>
        <div class="stat-label">已购社保</div>
      </div>
    </div>

    <!-- 模块数据汇总 -->
    <h2 class="section-title">模块数据</h2>
    <div class="module-stats-grid">
      <div class="module-stat-card" @click="navigate('/difficulty')">
        <div class="ms-header"><span class="ms-icon">📋</span><span class="ms-title">困难认定</span></div>
        <div class="ms-body">
          <div class="ms-item"><span>认定总数</span><span class="ms-num">{{ difficultyStats.total }}</span></div>
          <div class="ms-item" v-for="(count, level) in difficultyStats.levels" :key="level">
            <span>{{ level }}</span><span class="ms-num">{{ count }}</span>
          </div>
        </div>
      </div>

      <div class="module-stat-card" @click="navigate('/grade')">
        <div class="ms-header"><span class="ms-icon">📊</span><span class="ms-title">成绩管理</span></div>
        <div class="ms-body">
          <div class="ms-item"><span>考试数</span><span class="ms-num">{{ gradeStats.exams }}</span></div>
          <div class="ms-item"><span>当前考试</span><span class="ms-num text">{{ gradeStats.currentExam }}</span></div>
          <div class="ms-item"><span>成绩记录</span><span class="ms-num">{{ gradeStats.records }}</span></div>
        </div>
      </div>

      <div class="module-stat-card" @click="navigate('/club')">
        <div class="ms-header"><span class="ms-icon">🎭</span><span class="ms-title">选社团</span></div>
        <div class="ms-body">
          <div class="ms-item"><span>社团数</span><span class="ms-num">{{ clubStats.totalClubs }}</span></div>
          <div class="ms-item"><span>总容量</span><span class="ms-num">{{ clubStats.totalCapacity }}</span></div>
          <div class="ms-item"><span>学生数</span><span class="ms-num">{{ clubStats.totalStudents }}</span></div>
          <div class="ms-item"><span>已选</span><span class="ms-num">{{ clubStats.totalSelected }}</span></div>
          <div class="ms-item"><span>未选</span><span class="ms-num">{{ clubStats.unselected }}</span></div>
          <div class="ms-item"><span>选择率</span><span class="ms-num">{{ clubStats.rate }}%</span></div>
        </div>
      </div>

      <div class="module-stat-card" @click="navigate('/dorm')">
        <div class="ms-header"><span class="ms-icon">🏠</span><span class="ms-title">宿舍管理</span></div>
        <div class="ms-body">
          <div class="ms-item"><span>楼栋数</span><span class="ms-num">{{ dormStats.totalBuildings }}</span></div>
          <div class="ms-item"><span>房间数</span><span class="ms-num">{{ dormStats.totalRooms }}</span></div>
          <div class="ms-item"><span>床位数</span><span class="ms-num">{{ dormStats.totalBeds }}</span></div>
          <div class="ms-item"><span>已住</span><span class="ms-num">{{ dormStats.occupiedBeds }}</span></div>
          <div class="ms-item"><span>入住率</span><span class="ms-num">{{ dormStats.occupancyRate }}%</span></div>
        </div>
      </div>

      <div class="module-stat-card" @click="navigate('/social-security')">
        <div class="ms-header"><span class="ms-icon">💳</span><span class="ms-title">社保卡管理</span></div>
        <div class="ms-body">
          <div class="ms-item"><span>卡数</span><span class="ms-num">{{ ssStats.total }}</span></div>
          <div class="ms-item"><span>有照片</span><span class="ms-num">{{ ssStats.withPhoto }}</span></div>
          <div class="ms-item"><span>有银行</span><span class="ms-num">{{ ssStats.withBank }}</span></div>
        </div>
      </div>

      <div class="module-stat-card" @click="navigate('/basic-info')">
        <div class="ms-header"><span class="ms-icon">👥</span><span class="ms-title">基础信息</span></div>
        <div class="ms-body">
          <div class="ms-item"><span>学生数</span><span class="ms-num">{{ studentStats.total }}</span></div>
          <div class="ms-item"><span>已购保险</span><span class="ms-num">{{ studentStats.hasInsurance }}</span></div>
          <div class="ms-item"><span>已购社保</span><span class="ms-num">{{ studentStats.hasSocialSecurity }}</span></div>
        </div>
      </div>

      <div class="module-stat-card" @click="navigate('/hygiene')">
        <div class="ms-header"><span class="ms-icon">🧹</span><span class="ms-title">卫生值日</span></div>
        <div class="ms-body">
          <div class="ms-item"><span>小组数</span><span class="ms-num">{{ hygieneStats.groups }}</span></div>
          <div class="ms-item"><span>值日成员</span><span class="ms-num">{{ hygieneStats.members }}</span></div>
          <div class="ms-item"><span>卫生区域</span><span class="ms-num">{{ hygieneStats.areas }}</span></div>
          <div class="ms-item"><span>卫生委员</span><span class="ms-num">{{ hygieneStats.monitors }}</span></div>
          <div class="ms-item"><span>当前</span><span class="ms-num text">{{ hygieneStats.current }}</span></div>
        </div>
      </div>

      <div class="module-stat-card" @click="navigate('/attendance')">
        <div class="ms-header"><span class="ms-icon">📅</span><span class="ms-title">考勤管理</span></div>
        <div class="ms-body">
          <div class="ms-item"><span>今日异常</span><span class="ms-num" :class="{ warn: attendanceStats.abnormal > 0 }">{{ attendanceStats.abnormal }}</span></div>
          <div class="ms-item"><span>今日请假中</span><span class="ms-num">{{ attendanceStats.onLeaveToday }}</span></div>
          <div class="ms-item"><span>请假记录</span><span class="ms-num">{{ attendanceStats.leaves }}</span></div>
        </div>
      </div>
    </div>

    <!-- 模块入口 -->
    <h2 class="section-title">功能模块</h2>
    <div class="module-grid">
      <div v-for="m in modules" :key="m.path" class="module-card" :class="m.color" @click="navigate(m.path)">
        <div class="module-icon" :class="m.color">{{ m.icon }}</div>
        <div class="module-info">
          <div class="module-label">{{ m.label }}</div>
          <div class="module-desc">{{ m.desc }}</div>
        </div>
        <div class="module-arrow">&rsaquo;</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.home-page { padding: 24px; overflow-y: auto; height: 100%; }
@media (max-width: 900px) {
  .home-page { padding: 12px; }
  .section-header { margin: 14px 0 10px; }
  .section-title { font-size: 16px; }
}
.section-header { display: flex; justify-content: space-between; align-items: center; margin: 20px 0 16px; }
.section-title { font-size: 18px; font-weight: 600; color: var(--gray-700); }
.section-title:first-child, .section-header:first-child .section-title { margin-top: 0; }
.btn-export { padding: 6px 16px; background: #3b82f6; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 13px; }
.btn-export:hover { background: #2563eb; }

.stats-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; }
.stat-card { background: var(--bg-card); border-radius: 10px; padding: 16px 20px; box-shadow: 0 1px 3px rgba(0,0,0,0.08); border-left: 4px solid; }
.stat-card.blue { border-color: var(--primary); }
.stat-card.green { border-color: #16a34a; }
.stat-card.pink { border-color: #ec4899; }
.stat-card.orange { border-color: #d97706; }
.stat-card.cyan { border-color: #0891b2; }
.stat-value { font-size: 28px; font-weight: 700; color: var(--gray-800); }
.stat-label { font-size: 13px; color: var(--gray-500); margin-top: 2px; }

.module-stats-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr)); gap: 12px; }
.module-stat-card { background: var(--bg-card); border-radius: 10px; padding: 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.08); cursor: pointer; transition: all 0.2s; border: 1px solid var(--gray-200); }
.module-stat-card:hover { box-shadow: 0 4px 12px rgba(0,0,0,0.1); transform: translateY(-2px); }
.ms-header { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid var(--gray-100); }
.ms-icon { font-size: 20px; }
.ms-title { font-size: 15px; font-weight: 600; color: var(--gray-700); }
.ms-body { display: flex; flex-direction: column; gap: 6px; }
.ms-item { display: flex; justify-content: space-between; font-size: 13px; color: var(--gray-500); }
.ms-num { font-weight: 600; color: var(--gray-700); }
.ms-num.text { font-size: 12px; max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.module-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr)); gap: 14px; }
.module-card { background: var(--bg-card); border-radius: 10px; padding: 18px 20px; box-shadow: 0 1px 3px rgba(0,0,0,0.08); cursor: pointer; transition: all 0.2s; display: flex; align-items: center; gap: 14px; border: 1px solid var(--gray-200); }
.module-card:hover { box-shadow: 0 4px 12px rgba(0,0,0,0.1); transform: translateY(-2px); }
.module-icon { width: 44px; height: 44px; border-radius: 10px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; font-size: 22px; }
.module-icon.blue { background: var(--primary-light); }
.module-icon.orange { background: var(--warning-light); }
.module-icon.green { background: var(--success-light); }
.module-icon.purple { background: var(--primary-light); }
.module-icon.cyan { background: var(--info-light); }
.module-icon.red { background: var(--danger-light); }
.module-icon.teal { background: var(--success-light); }
.module-icon.amber { background: var(--warning-light); }
.module-icon.indigo { background: var(--primary-light); }
.ms-num.warn { color: var(--danger); }
.module-info { flex: 1; }
.module-label { font-size: 16px; font-weight: 600; color: var(--gray-800); }
.module-desc { font-size: 13px; color: var(--gray-500); margin-top: 4px; }
.module-arrow { font-size: 24px; color: var(--gray-300); }
</style>
