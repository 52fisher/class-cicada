<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Bar, Doughnut, Radar } from 'vue-chartjs'
import {
  Chart as ChartJS,
  Title, Tooltip, Legend,
  BarElement, CategoryScale, LinearScale, ArcElement,
  RadialLinearScale, PointElement, LineElement, Filler
} from 'chart.js'
import type { ChartOptions } from 'chart.js'
import type { Exam } from '../../../shared/types/common'

ChartJS.register(
  Title, Tooltip, Legend,
  BarElement, CategoryScale, LinearScale, ArcElement,
  RadialLinearScale, PointElement, LineElement, Filler
)

const props = defineProps<{ exam: Exam | null }>()

/* ---------- 主题色（canvas 不吃 CSS 变量，需要取计算值；主题切换时刷新） ---------- */
const themeTick = ref(0)
let observer: MutationObserver | null = null

onMounted(function() {
  observer = new MutationObserver(function() { themeTick.value++ })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
})
onBeforeUnmount(function() {
  observer?.disconnect()
  observer = null
})

function cssVar(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback
  const v = window.getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return v || fallback
}

const palette = computed(function() {
  // 依赖 themeTick：主题切换后重新取色
  themeTick.value
  return {
    text: cssVar('--text-light', '#6b7280'),
    textStrong: cssVar('--text', '#1f2937'),
    grid: cssVar('--border', '#e6e8ee')
  }
})

/* ---------- 基础数据 ---------- */
/** 满分（按每科 100 分计） */
const fullTotal = computed(function() {
  const ex = props.exam
  return ex ? ex.subjects.length * 100 : 0
})

/** 有效记录：至少录了一门成绩（未录入的空记录不参与统计，避免拉低平均分） */
const validRecords = computed(function() {
  const ex = props.exam
  if (!ex) return []
  return ex.records.filter(function(r) {
    return ex.subjects.some(function(s) {
      const v = r.scores[s]
      return typeof v === 'number' && !isNaN(v)
    })
  })
})

const validCount = computed(function() { return validRecords.value.length })

const avgTotal = computed(function() {
  if (validCount.value === 0) return 0
  const sum = validRecords.value.reduce(function(a, r) { return a + (r.total || 0) }, 0)
  return round1(sum / validCount.value)
})

const maxTotal = computed(function() {
  if (validCount.value === 0) return 0
  return Math.max.apply(null, validRecords.value.map(function(r) { return r.total || 0 }))
})

const minTotal = computed(function() {
  if (validCount.value === 0) return 0
  return Math.min.apply(null, validRecords.value.map(function(r) { return r.total || 0 }))
})

/** 及格率 / 优秀率：按「单科均分」口径（与成绩页统计栏一致，avg >= 60 / >= 85） */
const passCount = computed(function() {
  return validRecords.value.filter(function(r) { return (r.avg || 0) >= 60 }).length
})
const passRate = computed(function() {
  return validCount.value > 0 ? round1(passCount.value / validCount.value * 100) : 0
})
const excellentCount = computed(function() {
  return validRecords.value.filter(function(r) { return (r.avg || 0) >= 85 }).length
})
const excellentRate = computed(function() {
  return validCount.value > 0 ? round1(excellentCount.value / validCount.value * 100) : 0
})

function round1(n: number): number {
  return Math.round(n * 10) / 10
}
function round2(n: number): number {
  return Math.round(n * 100) / 100
}

/** 班级归一：07 / 7班 / 7 → '7'，与班级排名口径一致 */
function classKey(raw: string): string {
  const m = String(raw || '').match(/\d+/)
  return m ? String(parseInt(m[0], 10)) : (String(raw || '').trim() || '未分班')
}

/* ---------- 各科统计 ---------- */
interface SubjectStat {
  name: string
  count: number
  avg: number
  max: number
  min: number
  passRate: number
  excellentRate: number
  scoreRate: number
}

const subjectStats = computed<SubjectStat[]>(function() {
  const ex = props.exam
  if (!ex) return []
  return ex.subjects.map(function(s) {
    const vals = validRecords.value.map(function(r) { return r.scores[s] })
      .filter(function(v): v is number { return typeof v === 'number' && !isNaN(v) })
    if (vals.length === 0) {
      return { name: s, count: 0, avg: 0, max: 0, min: 0, passRate: 0, excellentRate: 0, scoreRate: 0 }
    }
    const sum = vals.reduce(function(a, b) { return a + b }, 0)
    const avg = sum / vals.length
    return {
      name: s,
      count: vals.length,
      avg: round2(avg),
      max: Math.max.apply(null, vals),
      min: Math.min.apply(null, vals),
      passRate: round1(vals.filter(function(v) { return v >= 60 }).length / vals.length * 100),
      excellentRate: round1(vals.filter(function(v) { return v >= 85 }).length / vals.length * 100),
      scoreRate: round1(avg)
    }
  })
})

/** 最强 / 最弱科目（按平均分） */
const bestSubject = computed(function() {
  const list = subjectStats.value.filter(function(s) { return s.count > 0 })
  if (list.length === 0) return null
  return list.reduce(function(a, b) { return b.avg > a.avg ? b : a })
})
const worstSubject = computed(function() {
  const list = subjectStats.value.filter(function(s) { return s.count > 0 })
  if (list.length === 0) return null
  return list.reduce(function(a, b) { return b.avg < a.avg ? b : a })
})

/* ---------- 总分分数段 ---------- */
const bands = [
  { key: 'excellent', label: '优秀', sub: '≥85%', min: 85 },
  { key: 'good', label: '良好', sub: '70-84%', min: 70 },
  { key: 'pass', label: '及格', sub: '60-69%', min: 60 },
  { key: 'fail', label: '不及格', sub: '<60%', min: -1 }
]

interface BandStat { key: string; label: string; sub: string; count: number; ratio: number }

const bandStats = computed<BandStat[]>(function() {
  const total = fullTotal.value || 1
  // 区间统计（不是「累计命中」）：优秀 ≥85% / 良好 70-84% / 及格 60-69% / 不及格 <60%
  const counts = [0, 0, 0, 0]
  for (const r of validRecords.value) {
    const rate = (r.total || 0) / total * 100
    if (rate >= 85) counts[0]++
    else if (rate >= 70) counts[1]++
    else if (rate >= 60) counts[2]++
    else counts[3]++
  }
  return bands.map(function(b, i) {
    return {
      key: b.key, label: b.label, sub: b.sub, count: counts[i],
      ratio: validCount.value > 0 ? round1(counts[i] / validCount.value * 100) : 0
    }
  })
})

/* ---------- 班级平均总分 ---------- */
interface ClassStat { key: string; label: string; count: number; avg: number }

const classStats = computed<ClassStat[]>(function() {
  const map = new Map<string, { label: string; sum: number; count: number }>()
  for (const r of validRecords.value) {
    const k = classKey(r.classNo)
    const label = String(r.classNo || '').trim() || '未分班'
    const cur = map.get(k) || { label, sum: 0, count: 0 }
    cur.sum += (r.total || 0)
    cur.count++
    map.set(k, cur)
  }
  return Array.from(map.entries()).map(function(e) {
    return { key: e[0], label: e[1].label, count: e[1].count, avg: e[1].count > 0 ? round1(e[1].sum / e[1].count) : 0 }
  }).sort(function(a, b) { return b.avg - a.avg })
})

const hasMultiClass = computed(function() { return classStats.value.length > 1 })

/* ---------- 前 10 名 ---------- */
const topStudents = computed(function() {
  return validRecords.value.slice().sort(function(a, b) { return (b.total || 0) - (a.total || 0) }).slice(0, 10)
})

/* ---------- 图表数据 ---------- */
const distData = computed(function() {
  return {
    labels: bandStats.value.map(function(b) { return b.label }),
    datasets: [{
      label: '人数',
      data: bandStats.value.map(function(b) { return b.count }),
      backgroundColor: ['#3aa675', '#4f6ef7', '#f59e0b', '#ef4444'],
      borderRadius: 6,
      maxBarThickness: 46
    }]
  }
})

const subjectAvgData = computed(function() {
  return {
    labels: subjectStats.value.map(function(s) { return s.name }),
    datasets: [{
      label: '平均分',
      data: subjectStats.value.map(function(s) { return s.avg }),
      backgroundColor: '#4f6ef7',
      borderRadius: 5,
      maxBarThickness: 22
    }]
  }
})

const subjectPassData = computed(function() {
  return {
    labels: subjectStats.value.map(function(s) { return s.name }),
    datasets: [{
      label: '及格率 %',
      data: subjectStats.value.map(function(s) { return s.passRate }),
      backgroundColor: subjectStats.value.map(function(s) { return s.passRate >= 80 ? '#3aa675' : s.passRate >= 60 ? '#f59e0b' : '#ef4444' }),
      borderRadius: 5,
      maxBarThickness: 22
    }]
  }
})

const radarData = computed(function() {
  return {
    labels: subjectStats.value.map(function(s) { return s.name }),
    datasets: [{
      label: '平均得分率 %',
      data: subjectStats.value.map(function(s) { return s.scoreRate }),
      backgroundColor: 'rgba(79, 110, 247, 0.18)',
      borderColor: '#4f6ef7',
      borderWidth: 1.5,
      pointBackgroundColor: '#4f6ef7',
      pointRadius: 3
    }]
  }
})

const classData = computed(function() {
  return {
    labels: classStats.value.map(function(c) { return c.label }),
    datasets: [{
      label: '班级平均总分',
      data: classStats.value.map(function(c) { return c.avg }),
      backgroundColor: '#6d8bff',
      borderRadius: 6,
      maxBarThickness: 46
    }]
  }
})

const topData = computed(function() {
  return {
    labels: topStudents.value.map(function(r) { return r.studentName }),
    datasets: [{
      label: '总分',
      data: topStudents.value.map(function(r) { return r.total || 0 }),
      backgroundColor: '#537bc4',
      borderRadius: 5,
      maxBarThickness: 20
    }]
  }
})

const passDonutData = computed(function() {
  const fail = validCount.value - passCount.value
  return {
    labels: ['及格', '不及格'],
    datasets: [{
      data: [passCount.value, fail],
      backgroundColor: ['#3aa675', '#ef4444'],
      borderColor: cssVar('--bg-card', '#ffffff'),
      borderWidth: 2
    }]
  }
})

/* ---------- 图表配置 ---------- */
const verticalBarOptions = computed<ChartOptions<'bar'>>(function() {
  const p = palette.value
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    plugins: {
      legend: { display: false },
      tooltip: { enabled: true }
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { color: p.text, font: { size: 11 }, maxRotation: 0, autoSkip: false }
      },
      y: {
        beginAtZero: true,
        ticks: { color: p.text, font: { size: 11 }, precision: 0 },
        grid: { color: p.grid }
      }
    }
  }
})

const horizontalNumberOptions = computed<ChartOptions<'bar'>>(function() {
  const p = palette.value
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    indexAxis: 'y' as const,
    plugins: { legend: { display: false } },
    scales: {
      x: {
        beginAtZero: true,
        ticks: { color: p.text, font: { size: 11 }, precision: 0 },
        grid: { color: p.grid }
      },
      y: {
        grid: { display: false },
        ticks: { color: p.text, font: { size: 11 }, autoSkip: false }
      }
    }
  }
})

const horizontalPercentOptions = computed<ChartOptions<'bar'>>(function() {
  const p = palette.value
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    indexAxis: 'y' as const,
    plugins: { legend: { display: false } },
    scales: {
      x: {
        beginAtZero: true,
        max: 100,
        ticks: { color: p.text, font: { size: 11 }, callback: function(v) { return v + '%' } },
        grid: { color: p.grid }
      },
      y: {
        grid: { display: false },
        ticks: { color: p.text, font: { size: 11 }, autoSkip: false }
      }
    }
  }
})

const radarOptions = computed<ChartOptions<'radar'>>(function() {
  const p = palette.value
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    plugins: { legend: { display: false } },
    scales: {
      r: {
        min: 0,
        max: 100,
        ticks: { stepSize: 20, color: p.text, font: { size: 10 }, backdropColor: 'transparent' },
        pointLabels: { color: p.text, font: { size: 11 } },
        grid: { color: p.grid },
        angleLines: { color: p.grid }
      }
    }
  }
})

const pieOptions = computed<ChartOptions<'doughnut'>>(function() {
  const p = palette.value
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    cutout: '58%',
    plugins: {
      legend: { position: 'bottom' as const, labels: { color: p.text, font: { size: 11 }, boxWidth: 10, padding: 10 } }
    }
  }
})

/* ---------- 文字解读（点击「解读」展开） ---------- */
const expanded = ref<Record<string, boolean>>({})
function toggleInsight(key: string) {
  expanded.value[key] = !expanded.value[key]
}

const distSummary = computed(function() {
  if (validCount.value === 0) return '暂无有效成绩'
  const pass = bandStats.value.filter(function(b) { return b.key !== 'fail' }).reduce(function(a, b) { return a + b.count }, 0)
  return '总分得分率 ≥60% 共 ' + pass + ' 人（' + round1(pass / validCount.value * 100) + '%），优秀 ' + excellentCount.value + ' 人'
})

const distInsight = computed(function() {
  if (validCount.value === 0) return '暂无数据。'
  const lines: string[] = []
  lines.push('本次共 ' + validCount.value + ' 人有成绩，总分满分 ' + fullTotal.value + ' 分。平均总分 ' + avgTotal.value + ' 分，最高 ' + maxTotal.value + ' 分，最低 ' + minTotal.value + ' 分，极差 ' + round1(maxTotal.value - minTotal.value) + ' 分。')
  const fail = bandStats.value[3].count
  const excellent = bandStats.value[0].count
  lines.push('不及格 ' + fail + ' 人（' + bandStats.value[3].ratio + '%），优秀 ' + excellent + ' 人（' + bandStats.value[0].ratio + '%）。')
  if (fail / Math.max(validCount.value, 1) >= 0.2) {
    lines.push('不及格比例偏高，建议对后段学生按薄弱学科分组补差。')
  } else if (excellent / Math.max(validCount.value, 1) >= 0.2) {
    lines.push('优秀层已形成规模，可增加拓展性任务，避免尖子生「陪跑」。')
  } else {
    lines.push('整体呈中间大、两头小的分布，教学重心可放在及格线与良好线的抬升。')
  }
  return lines.join(' ')
})

const subjectSummary = computed(function() {
  if (!bestSubject.value || !worstSubject.value) return '暂无有效成绩'
  return '最高 ' + bestSubject.value.name + ' ' + bestSubject.value.avg + ' 分，最低 ' + worstSubject.value.name + ' ' + worstSubject.value.avg + ' 分'
})

const subjectInsight = computed(function() {
  if (!bestSubject.value || !worstSubject.value) return '暂无数据。'
  const gap = round1(bestSubject.value.avg - worstSubject.value.avg)
  const lines = [
    '各科平均分最高为 ' + bestSubject.value.name + '（' + bestSubject.value.avg + ' 分），最低为 ' + worstSubject.value.name + '（' + worstSubject.value.avg + ' 分），相差 ' + gap + ' 分。',
    '平均分低于 60 分的科目：' + (subjectStats.value.filter(function(s) { return s.count > 0 && s.avg < 60 }).map(function(s) { return s.name }).join('、') || '无') + '。'
  ]
  const spread = subjectStats.value.filter(function(s) { return s.count > 0 })
  const mean = spread.reduce(function(a, s) { return a + s.avg }, 0) / Math.max(spread.length, 1)
  const sd = Math.sqrt(spread.reduce(function(a, s) { return a + Math.pow(s.avg - mean, 2) }, 0) / Math.max(spread.length, 1))
  lines.push('科目间平均分标准差 ' + round1(sd) + ' 分，' + (sd >= 8 ? '学科发展不均衡，需关注弱科的课堂效率与作业反馈。' : '各科发展较为均衡。'))
  return lines.join(' ')
})

const passSummary = computed(function() {
  const list = subjectStats.value.filter(function(s) { return s.count > 0 })
  if (list.length === 0) return '暂无有效成绩'
  const low = list.reduce(function(a, b) { return b.passRate < a.passRate ? b : a })
  return '最低 ' + low.name + ' ' + low.passRate + '%，整体 ' + passRate.value + '%'
})

const passInsight = computed(function() {
  const list = subjectStats.value.filter(function(s) { return s.count > 0 })
  if (list.length === 0) return '暂无数据。'
  const low = list.slice().sort(function(a, b) { return a.passRate - b.passRate }).slice(0, 2)
  const lines = [
    '及格率最低的科目是 ' + low[0].name + '（' + low[0].passRate + '%）' + (low[1] ? '，其次是 ' + low[1].name + '（' + low[1].passRate + '%）' : '') + '。',
    '优秀率（≥85 分）最高的是 ' + list.slice().sort(function(a, b) { return b.excellentRate - a.excellentRate })[0].name + '（' + list.slice().sort(function(a, b) { return b.excellentRate - a.excellentRate })[0].excellentRate + '%）。'
  ]
  lines.push(low[0].passRate < 60 ? '建议优先对 ' + low[0].name + ' 做基础题专项训练，先把及格线拉上来。' : '各科及格率均在 60% 以上，可把重心转向优秀率的提升。')
  return lines.join(' ')
})

const radarSummary = computed(function() {
  if (subjectStats.value.filter(function(s) { return s.count > 0 }).length === 0) return '暂无有效成绩'
  const rates = subjectStats.value.filter(function(s) { return s.count > 0 }).map(function(s) { return s.scoreRate })
  const lo = Math.min.apply(null, rates)
  const hi = Math.max.apply(null, rates)
  return '得分率区间 ' + round1(lo) + '%–' + round1(hi) + '%'
})

const radarInsight = computed(function() {
  const list = subjectStats.value.filter(function(s) { return s.count > 0 })
  if (list.length === 0) return '暂无数据。'
  const mean = list.reduce(function(a, s) { return a + s.scoreRate }, 0) / list.length
  const sd = Math.sqrt(list.reduce(function(a, s) { return a + Math.pow(s.scoreRate - mean, 2) }, 0) / list.length)
  const maxS = list.reduce(function(a, b) { return b.scoreRate > a.scoreRate ? b : a })
  const minS = list.reduce(function(a, b) { return b.scoreRate < a.scoreRate ? b : a })
  return '各科平均得分率 ' + round1(mean) + '%，标准差 ' + round1(sd) + '%。最突出的是 ' + maxS.name + '（' + maxS.scoreRate + '%），最薄弱的是 ' + minS.name + '（' + minS.scoreRate + '%）。'
    + (sd >= 10 ? '雷达图明显不圆，说明学科结构失衡，需针对薄弱科制定阶段性目标。' : '雷达图较接近正多边形，学科结构基本均衡。')
})

const classSummary = computed(function() {
  if (!hasMultiClass.value) return '仅一个班级'
  return classStats.value[0].label + ' 最高 ' + classStats.value[0].avg + ' 分，' + classStats.value[classStats.value.length - 1].label + ' 最低 ' + classStats.value[classStats.value.length - 1].avg + ' 分'
})

const classInsight = computed(function() {
  if (!hasMultiClass.value) return '本次成绩只涉及一个班级，无班级横向对比。'
  const top = classStats.value[0]
  const bottom = classStats.value[classStats.value.length - 1]
  return '共 ' + classStats.value.length + ' 个班级参与统计。' + top.label + ' 平均 ' + top.avg + ' 分（' + top.count + ' 人），'
    + bottom.label + ' 平均 ' + bottom.avg + ' 分（' + bottom.count + ' 人），班均相差 ' + round1(top.avg - bottom.avg) + ' 分。'
    + ((top.avg - bottom.avg) >= 20 ? '差距偏大，建议对照两班的同科得分率找差异点。' : '班级间差距在可控范围。')
})

const topSummary = computed(function() {
  if (topStudents.value.length === 0) return '暂无有效成绩'
  const first = topStudents.value[0]
  return '第一名 ' + first.studentName + ' ' + (first.total || 0) + ' 分'
})

const topInsight = computed(function() {
  if (topStudents.value.length === 0) return '暂无数据。'
  const first = topStudents.value[0]
  const tenth = topStudents.value[topStudents.value.length - 1]
  const lines = [
    '榜首 ' + first.studentName + ' 总分 ' + (first.total || 0) + ' 分，高出平均总分 ' + round1((first.total || 0) - avgTotal.value) + ' 分。',
    '第 ' + topStudents.value.length + ' 名 ' + tenth.studentName + ' 总分 ' + (tenth.total || 0) + ' 分，前十名门槛比平均分高 ' + round1((tenth.total || 0) - avgTotal.value) + ' 分。'
  ]
  const weak = subjectStats.value.filter(function(s) { return s.count > 0 }).reduce(function(a, b) { return b.avg < a.avg ? b : a }, subjectStats.value[0])
  if (weak) lines.push('前十名学生也可对照班级最弱科 ' + weak.name + ' 的单科分，判断是否存在偏科。')
  return lines.join(' ')
})

const donutSummary = computed(function() {
  return '及格 ' + passCount.value + ' 人，不及格 ' + (validCount.value - passCount.value) + ' 人'
})

const donutInsight = computed(function() {
  if (validCount.value === 0) return '暂无数据。'
  return '按单科均分 60 分口径，及格率 ' + passRate.value + '%，优秀率（均分 ≥85）' + excellentRate.value + '%。'
    + (passRate.value < 60 ? '整体及格率不足六成，建议先做基础达标排查。' : '整体及格率正常，可关注「及格但不出彩」的中间层。')
})
</script>

<template>
  <div class="chart-page" v-if="exam && validCount > 0">
    <!-- 关键指标 -->
    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">参考人数</div>
        <div class="kpi-value">{{ validCount }}<span class="kpi-unit">人</span></div>
      </div>
      <div class="kpi">
        <div class="kpi-label">平均总分</div>
        <div class="kpi-value">{{ avgTotal }}<span class="kpi-unit">/{{ fullTotal }}</span></div>
      </div>
      <div class="kpi">
        <div class="kpi-label">最高分</div>
        <div class="kpi-value">{{ maxTotal }}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">最低分</div>
        <div class="kpi-value">{{ minTotal }}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">及格率</div>
        <div class="kpi-value">{{ passRate }}<span class="kpi-unit">%</span></div>
      </div>
      <div class="kpi">
        <div class="kpi-label">优秀率</div>
        <div class="kpi-value">{{ excellentRate }}<span class="kpi-unit">%</span></div>
      </div>
    </div>

    <div class="chart-grid">
      <!-- 总分分数段 -->
      <section class="chart-card">
        <header class="card-head">
          <div class="card-title-wrap">
            <h4>总分分数段分布</h4>
            <p class="card-hint">{{ distSummary }}</p>
          </div>
          <button class="insight-btn" :class="{ open: expanded.dist }" @click="toggleInsight('dist')">解读<span class="caret">▾</span></button>
        </header>
        <div class="insight" v-if="expanded.dist">{{ distInsight }}</div>
        <div class="chart-wrap"><Bar :data="distData" :options="verticalBarOptions" /></div>
      </section>

      <!-- 各科平均分 -->
      <section class="chart-card">
        <header class="card-head">
          <div class="card-title-wrap">
            <h4>各科平均分</h4>
            <p class="card-hint">{{ subjectSummary }}</p>
          </div>
          <button class="insight-btn" :class="{ open: expanded.subject }" @click="toggleInsight('subject')">解读<span class="caret">▾</span></button>
        </header>
        <div class="insight" v-if="expanded.subject">{{ subjectInsight }}</div>
        <div class="chart-wrap"><Bar :data="subjectAvgData" :options="horizontalNumberOptions" /></div>
      </section>

      <!-- 各科及格率 -->
      <section class="chart-card">
        <header class="card-head">
          <div class="card-title-wrap">
            <h4>各科及格率</h4>
            <p class="card-hint">{{ passSummary }}</p>
          </div>
          <button class="insight-btn" :class="{ open: expanded.pass }" @click="toggleInsight('pass')">解读<span class="caret">▾</span></button>
        </header>
        <div class="insight" v-if="expanded.pass">{{ passInsight }}</div>
        <div class="chart-wrap"><Bar :data="subjectPassData" :options="horizontalPercentOptions" /></div>
      </section>

      <!-- 学科均衡雷达 -->
      <section class="chart-card">
        <header class="card-head">
          <div class="card-title-wrap">
            <h4>学科均衡度（得分率）</h4>
            <p class="card-hint">{{ radarSummary }}</p>
          </div>
          <button class="insight-btn" :class="{ open: expanded.radar }" @click="toggleInsight('radar')">解读<span class="caret">▾</span></button>
        </header>
        <div class="insight" v-if="expanded.radar">{{ radarInsight }}</div>
        <div class="chart-wrap"><Radar :data="radarData" :options="radarOptions" /></div>
      </section>

      <!-- 班级对比（单班时不占位） -->
      <section class="chart-card" v-if="hasMultiClass">
        <header class="card-head">
          <div class="card-title-wrap">
            <h4>班级平均总分对比</h4>
            <p class="card-hint">{{ classSummary }}</p>
          </div>
          <button class="insight-btn" :class="{ open: expanded.cls }" @click="toggleInsight('cls')">解读<span class="caret">▾</span></button>
        </header>
        <div class="insight" v-if="expanded.cls">{{ classInsight }}</div>
        <div class="chart-wrap"><Bar :data="classData" :options="verticalBarOptions" /></div>
      </section>

      <!-- 及格情况 -->
      <section class="chart-card">
        <header class="card-head">
          <div class="card-title-wrap">
            <h4>及格情况占比</h4>
            <p class="card-hint">{{ donutSummary }}</p>
          </div>
          <button class="insight-btn" :class="{ open: expanded.donut }" @click="toggleInsight('donut')">解读<span class="caret">▾</span></button>
        </header>
        <div class="insight" v-if="expanded.donut">{{ donutInsight }}</div>
        <div class="chart-wrap"><Doughnut :data="passDonutData" :options="pieOptions" /></div>
      </section>

      <!-- 前 10 名 -->
      <section class="chart-card wide">
        <header class="card-head">
          <div class="card-title-wrap">
            <h4>总分前十名</h4>
            <p class="card-hint">{{ topSummary }}</p>
          </div>
          <button class="insight-btn" :class="{ open: expanded.top }" @click="toggleInsight('top')">解读<span class="caret">▾</span></button>
        </header>
        <div class="insight" v-if="expanded.top">{{ topInsight }}</div>
        <div class="chart-wrap"><Bar :data="topData" :options="horizontalNumberOptions" /></div>
      </section>
    </div>
  </div>

  <div class="empty-chart" v-else>
    <div class="icon">📊</div>
    <p>{{ exam && exam.records.length > 0 ? '成绩尚未录入完整，暂无法生成图表' : '暂无成绩数据，无法生成图表' }}</p>
  </div>
</template>

<style scoped>
.chart-page { padding: 16px; display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.kpi-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; }
.kpi { background: var(--bg-card); border: 1px solid var(--gray-200); border-radius: 8px; padding: 10px 12px; min-width: 0; }
.kpi-label { font-size: 11px; color: var(--text-light); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kpi-value { font-size: 20px; font-weight: 700; color: var(--text); margin-top: 2px; font-variant-numeric: tabular-nums; line-height: 1.2; }
.kpi-unit { font-size: 11px; font-weight: 400; color: var(--text-light); margin-left: 2px; }

.chart-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; min-width: 0; }
.chart-card {
  background: var(--bg-card);
  border-radius: 8px;
  border: 1px solid var(--gray-200);
  padding: 12px 14px;
  min-width: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.chart-card.wide { grid-column: 1 / -1; }
.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin-bottom: 8px; }
.card-title-wrap { min-width: 0; }
.card-head h4 { font-size: 14px; color: var(--gray-700); margin-bottom: 3px; }
.card-hint { font-size: 11.5px; color: var(--text-light); line-height: 1.5; }
.insight-btn {
  flex: none; border: 1px solid var(--gray-200); background: var(--bg-page); color: var(--text-light);
  border-radius: 999px; padding: 3px 10px; font-size: 11px; cursor: pointer; white-space: nowrap;
  display: inline-flex; align-items: center; gap: 4px;
}
.insight-btn:hover { border-color: var(--primary); color: var(--primary); }
.insight-btn.open { background: var(--primary-light); color: var(--primary); border-color: var(--primary); }
.insight-btn .caret { font-size: 10px; transition: transform 0.15s; }
.insight-btn.open .caret { transform: rotate(180deg); }
.insight {
  margin-bottom: 8px; padding: 8px 10px; border-radius: 6px;
  background: var(--primary-light); color: var(--text);
  font-size: 12px; line-height: 1.7;
}
.chart-wrap { position: relative; width: 100%; height: 240px; min-width: 0; }

.empty-chart { text-align: center; padding: 60px 20px; color: var(--gray-400); }
.empty-chart .icon { font-size: 48px; margin-bottom: 12px; }

/* 移动端：单列 + 压缩高度，canvas 随容器宽度自适应，不出现横向滚动 */
@media (max-width: 900px) {
  .chart-page { padding: 10px; gap: 10px; }
  .kpi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .chart-grid { grid-template-columns: 1fr; gap: 10px; }
  .chart-card { padding: 10px 12px; }
  .chart-wrap { height: 210px; }
}
@media (max-width: 420px) {
  .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .kpi { padding: 8px 10px; }
  .kpi-value { font-size: 18px; }
  .chart-card { padding: 9px 10px; }
  .card-head h4 { font-size: 13px; }
  .chart-wrap { height: 180px; }
  .card-hint { font-size: 11px; }
  .insight { font-size: 11.5px; }
}
</style>
