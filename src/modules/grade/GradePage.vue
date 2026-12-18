<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, defineAsyncComponent } from 'vue'
import { useGradeStore } from './store/useGradeStore'
import { useUIStore } from '../../shared/store/useUIStore'
import { useStudentStore } from '../../shared/store/useStudentStore'
import { exportExamExcel, exportTemplate } from './utils/gradeExport'
import { parseScoreWorkbook } from './utils/scoreImport'
import { matchQuery } from '../../shared/utils/pinyinSearch'
import ExamConfigDialog from './components/ExamConfigDialog.vue'
import FrozenTh from '../../shared/components/common/FrozenTh.vue'
import ColumnFilter from '../../shared/components/common/ColumnFilter.vue'
import { useFrozenColumns } from '../../shared/composables/useFrozenColumns'
import { useTableSort } from '../../shared/composables/useTableSort'
import { useColumnFilters } from '../../shared/composables/useColumnFilters'
import type { Exam, ScoreRecord } from '../../shared/types/common'
import type { Student } from '../../shared/types/student'

// 图表组件按需加载（chart.js 只在切换到"图表分析"时才加载，避免进入成绩页即解析大库）
const ScoreChart = defineAsyncComponent(function() { return import('./components/ScoreChart.vue') })

const store = useGradeStore()
const ui = useUIStore()
const studentStore = useStudentStore()

const activeTab = ref<'exams' | 'scores' | 'charts'>('exams')
const showExamDialog = ref(false)
const editingExam = ref<Exam | null>(null)
const isEditMode = ref(false)
const fileInput = ref<HTMLInputElement>()

onMounted(function() {
  store.init()
  store.startAutoSave()
  studentStore.init()
})

onUnmounted(function() {
  store.stopAutoSave()
})

// ===== 考试管理 =====
function openAddExam() {
  editingExam.value = null
  isEditMode.value = false
  showExamDialog.value = true
}

function openEditExam(ex: Exam) {
  editingExam.value = JSON.parse(JSON.stringify(ex)) as Exam
  isEditMode.value = true
  showExamDialog.value = true
}

function onExamSave(data: { examName: string; grade: string; examDate: string; subjects: string[] }) {
  if (isEditMode.value && editingExam.value) {
    store.updateExamMeta(editingExam.value.id, data.examName, data.grade, data.examDate, data.subjects)
    ui.showToast('考试信息已更新', 'success')
  } else {
    const ex = store.addExam(data.examName, data.grade, data.examDate, data.subjects)
    // 新建考试后按系统学生顺序自动带入全部学生（序号 1..n）
    store.ensureAllStudents(ex.id, studentStore.students)
    ui.showToast('考试已创建，已按系统顺序带入 ' + ex.records.length + ' 名学生', 'success')
  }
  showExamDialog.value = false
}

/** 切换到指定页签；进入成绩录入时静默补齐学生名单 */
function switchTab(tab: 'exams' | 'scores' | 'charts') {
  activeTab.value = tab
  if (tab === 'scores') ensureRoster()
}

/** 按系统学生名单补齐当前考试（不弹提示，用于进入页签时静默执行） */
function ensureRoster() {
  const ex = store.currentExam
  if (!ex || studentStore.students.length === 0) return
  store.ensureAllStudents(ex.id, studentStore.students)
}

function onDeleteExam(ex: Exam) {
  if (!confirm('确定删除"' + ex.examName + '"？此操作不可撤销。')) return
  store.deleteExam(ex.id)
  ui.showToast('考试已删除', 'info')
}

// ===== 成绩录入 =====
/** 表格冻结列：默认冻结「序号 + 姓名」两列，点表头 📌 可调整（与学生基础信息页同一套逻辑） */
const headRow = ref<HTMLElement | null>(null)
const fc = useFrozenColumns({ storageKey: 'fc_grade_scores', defaultCols: 2 })
fc.bind(headRow)

/** 排序键：seq / studentName / classNo / total / classRank / sub:<科目> */
const sort = useTableSort<ScoreRecord>({
  storageKey: 'sort_grade_scores',
  defaultSort: { key: 'seq', dir: 'asc' },
  typeOf: function(key) {
    if (key === 'seq' || key === 'total' || key === 'classRank') return 'number'
    if (key === 'studentName') return 'pinyin'
    if (key.indexOf('sub:') === 0) return 'number'
    return 'text'
  },
  valueOf: function(r, key) {
    if (key === 'seq') return r.seq
    if (key === 'studentName') return r.studentName
    if (key === 'classNo') return r.classNo || ''
    if (key === 'total') return r.total
    if (key === 'classRank') return r.classRank || null
    if (key.indexOf('sub:') === 0) {
      const v = r.scores[key.slice(4)]
      return typeof v === 'number' ? v : null
    }
    return ''
  }
})

/** 表头列筛选：开「班级」一列（年级统考时一场考试含多个班） */
const cf = useColumnFilters<ScoreRecord>({
  baseRows: function() { return store.filteredRecords },
  getRaw: function(r, field) {
    return field === 'classNo' ? (r.classNo || '') : ''
  }
})

const subjects = computed(function() { return store.currentExam ? store.currentExam.subjects : [] })
/** 动态科目导致列下标浮动，这里统一算一次 */
const colIndex = computed(function() {
  const n = subjects.value.length
  return { total: 3 + n, classRank: 4 + n, action: 5 + n }
})

/**
 * 录入过程中冻结行序：光标停在分数框里时，改分会改变总分/排名，
 * 若实时重排，正在输入的那一行会跳到别处、下一格也对不上人。
 * 聚焦期间保持进入时的顺序，失焦后恢复实时排序。
 */
const sortHold = ref(false)
const heldOrder = ref<string[]>([])

function recordKey(r: ScoreRecord): string {
  return r.idNumber || (r.studentName + '#' + r.seq)
}

function holdSort() {
  if (sortHold.value) return
  heldOrder.value = sort.apply(cf.apply(store.filteredRecords)).map(recordKey)
  sortHold.value = true
}

function releaseSort() {
  sortHold.value = false
}

/** 当前展示行：列筛选 → 排序（录入中保持进入时的行序） */
const scoreRows = computed(function() {
  const base = cf.apply(store.filteredRecords)
  if (!sortHold.value) return sort.apply(base)
  const pos = new Map<string, number>()
  heldOrder.value.forEach(function(k, i) { pos.set(k, i) })
  return base.slice().sort(function(a, b) {
    const ia = pos.has(recordKey(a)) ? pos.get(recordKey(a))! : Number.MAX_SAFE_INTEGER
    const ib = pos.has(recordKey(b)) ? pos.get(recordKey(b))! : Number.MAX_SAFE_INTEGER
    return ia - ib
  })
})

/**
 * 写入单科分数：按记录对象定位真实下标。
 * 表格现在可能已排序或筛选，显示下标 ≠ ex.records 下标，不能再按下标写。
 */
function onScoreInput(record: ScoreRecord, subject: string, value: string) {
  const ex = store.currentExam
  if (!ex) return
  const realIndex = ex.records.indexOf(record)
  if (realIndex < 0) return
  const num = parseFloat(value)
  if (!isNaN(num)) {
    record.scores[subject] = num
  } else if (value === '') {
    delete record.scores[subject]
  }
  // 重新计算总分和排名
  store.updateRecord(ex.id, realIndex, record)
}

function onAddStudentFromList(s: Student) {
  const ex = store.currentExam
  if (!ex) return
  // 检查是否已存在
  const exists = ex.records.some(function(r) { return r.idNumber === s.idNumber })
  if (exists) {
    ui.showToast('该学生已存在成绩记录', 'error')
    return
  }
  const record: ScoreRecord = {
    seq: 0,
    studentName: s.name,
    idNumber: s.idNumber,
    grade: ex.grade,
    classNo: s.classNo || '',
    scores: {},
    total: 0,
    avg: 0,
    classRank: 0,
    gradeRank: 0
  }
  store.addRecord(ex.id, record)
  ui.showToast('已添加：' + s.name, 'success')
}

function onDeleteRecord(record: ScoreRecord) {
  const ex = store.currentExam
  if (!ex) return
  const realIndex = ex.records.indexOf(record)
  if (realIndex < 0) return
  store.deleteRecord(ex.id, realIndex)
  ui.showToast('成绩记录已删除', 'info')
}

// ===== 批量导入 =====
function onImportClick() {
  if (!store.currentExam) {
    ui.showToast('请先选择或创建考试', 'error')
    return
  }
  fileInput.value?.click()
}

async function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  const ex = store.currentExam
  if (!file || !ex) return
  try {
    const parsed = await parseScoreWorkbook(file, ex.subjects)
    if (parsed.rows.length === 0) {
      ui.showToast(parsed.warnings[0] || '未导入有效数据，请检查文件格式', 'error')
      input.value = ''
      return
    }
    // 名单为空时先按系统顺序补齐全部学生，再填成绩
    if (ex.records.length === 0) store.ensureAllStudents(ex.id, studentStore.students)
    const result = store.importScores(ex.id, parsed.rows)

    let msg = '导入完成：匹配 ' + result.matched + ' 人'
    if (result.unmatched.length > 0) {
      msg += '；系统内未找到 ' + result.unmatched.length + ' 人已跳过（' + result.unmatched.slice(0, 6).join('、') + (result.unmatched.length > 6 ? ' 等' : '') + '）'
    }
    if (result.conflicts.length > 0) {
      msg += '；同名无法区分 ' + result.conflicts.length + ' 人已跳过（' + result.conflicts.slice(0, 6).join('、') + (result.conflicts.length > 6 ? ' 等' : '') + '）'
    }
    if (result.emptyCount > 0) msg += '；' + result.emptyCount + ' 人本次无成绩，可手动补录'
    ui.showToast(msg, result.unmatched.length > 0 || result.conflicts.length > 0 ? 'info' : 'success')
  } catch (err) {
    console.error('[grade import]', err)
    ui.showToast('导入失败，请检查文件格式', 'error')
  }
  input.value = ''
}

// ===== 导出 =====
async function onExport() {
  const ex = store.currentExam
  if (!ex || ex.records.length === 0) {
    ui.showToast('暂无成绩数据可导出', 'error')
    return
  }
  await exportExamExcel(ex)
  ui.showToast('成绩已导出', 'success')
}

async function onExportTemplate() {
  const ex = store.currentExam
  if (!ex) {
    ui.showToast('请先选择考试', 'error')
    return
  }
  await exportTemplate()
  ui.showToast('模板已导出', 'success')
}

// ===== 学生列表弹窗（用于添加学生到成绩表） =====
const showStudentPicker = ref(false)
const studentQuery = ref('')
const matchedStudents = computed(function() {
  const q = studentQuery.value.trim().toLowerCase()
  const ex = store.currentExam
  if (!ex) return []
  let list = studentStore.students.filter(function(s) {
    // 排除已添加的
    return !ex.records.some(function(r) { return r.idNumber === s.idNumber })
  })
  if (q) {
    list = list.filter(function(s) {
      // 支持拼音首字母：如 "abdl" 匹配 "阿不都拉"
      return matchQuery(q, s.name, s.idNumber)
    })
  }
  return list.slice(0, 50)
})

function onAddAllStudents() {
  const ex = store.currentExam
  if (!ex) return
  const added = store.ensureAllStudents(ex.id, studentStore.students)
  ui.showToast(added > 0 ? '已按系统顺序补齐 ' + added + ' 名学生' : '学生名单已齐全', 'success')
  showStudentPicker.value = false
}
</script>

<template>
  <div class="grade-page">
    <!-- 顶部工具栏 -->
    <div class="toolbar">
      <div class="tabs">
        <button :class="{ active: activeTab === 'exams' }" @click="switchTab('exams')">考试管理</button>
        <button :class="{ active: activeTab === 'scores' }" @click="switchTab('scores')" :disabled="!store.currentExam">成绩录入</button>
        <button :class="{ active: activeTab === 'charts' }" @click="switchTab('charts')" :disabled="!store.currentExam">图表分析</button>
      </div>
    </div>

    <!-- Tab 1: 考试管理 -->
    <div class="tab-content" v-if="activeTab === 'exams'">
      <div class="toolbar-row">
        <button class="btn-primary" @click="openAddExam">+ 新建考试</button>
      </div>
      <div class="exam-list" v-if="store.exams.length > 0">
        <div
          v-for="ex in store.exams" :key="ex.id"
          class="exam-card"
          :class="{ selected: ex.id === store.currentExamId }"
          @click="store.selectExam(ex.id); switchTab('scores')"
        >
          <div class="exam-info">
            <h4>{{ ex.examName }}</h4>
            <div class="exam-meta">
              <span>{{ ex.grade }}</span>
              <span class="sep">|</span>
              <span>{{ ex.examDate }}</span>
              <span class="sep">|</span>
              <span>{{ ex.records.length }}人</span>
              <span class="sep">|</span>
              <span>{{ ex.subjects.join('、') }}</span>
            </div>
          </div>
          <div class="exam-actions" @click.stop>
            <button class="btn-sm" @click="openEditExam(ex)">编辑</button>
            <button class="btn-sm danger" @click="onDeleteExam(ex)">删除</button>
          </div>
        </div>
      </div>
      <div class="empty-state" v-else>
        <div class="icon">📝</div>
        <h3>暂无考试</h3>
        <p>点击"新建考试"开始</p>
      </div>
    </div>

    <!-- Tab 2: 成绩录入 -->
    <div class="tab-content" v-if="activeTab === 'scores' && store.currentExam">
      <div class="toolbar-row">
        <input type="text" class="search-input" v-model="store.searchQuery" placeholder="搜索学生姓名/学籍号/班级（支持拼音首字母）">
        <button class="btn-sm" @click="showStudentPicker = true">添加学生</button>
        <button class="btn-sm" @click="onAddAllStudents">全部学生</button>
        <button class="btn-sm" @click="onImportClick">导入Excel</button>
        <button class="btn-sm" @click="onExportTemplate">下载模板</button>
        <button class="btn-primary" @click="onExport">导出成绩</button>
        <input ref="fileInput" type="file" accept=".xlsx,.xls" @change="onFileChange" style="display:none">
      </div>

      <!-- 统计栏 -->
      <div class="stats-bar">
        <span>共 {{ store.stats.total }} 人</span>
        <span class="sep">|</span>
        <span>平均总分 {{ store.stats.avgTotal }}</span>
        <span class="sep">|</span>
        <span>最高 {{ store.stats.maxTotal }}</span>
        <span class="sep">|</span>
        <span>最低 {{ store.stats.minTotal }}</span>
        <span class="sep">|</span>
        <span>及格率 {{ store.stats.passRate }}%</span>
        <span class="sep">|</span>
        <span>显示 {{ scoreRows.length }} 人</span>
        <span class="table-hint">点击表头排序 · 📌 冻结列</span>
      </div>

      <!-- 成绩表：表头吸顶 + 序号/姓名冻结 + 表头排序 -->
      <div class="table-wrap" v-if="scoreRows.length > 0">
        <table class="data-table">
          <thead>
            <tr ref="headRow">
              <FrozenTh
                :index="0" :frozen="fc.isFrozen(0)" :boundary="fc.isBoundary(0)" :styleObj="fc.colStyle(0)"
                sortable :sortDir="sort.dirOf('seq')" @toggle="fc.toggle" @sort="sort.toggle('seq')"
              >序号</FrozenTh>
              <FrozenTh
                :index="1" :frozen="fc.isFrozen(1)" :boundary="fc.isBoundary(1)" :styleObj="fc.colStyle(1)"
                sortable :sortDir="sort.dirOf('studentName')" @toggle="fc.toggle" @sort="sort.toggle('studentName')"
              >姓名</FrozenTh>
              <FrozenTh
                :index="2" :frozen="fc.isFrozen(2)" :boundary="fc.isBoundary(2)" :styleObj="fc.colStyle(2)"
                sortable :sortDir="sort.dirOf('classNo')" @toggle="fc.toggle" @sort="sort.toggle('classNo')"
              >班级<ColumnFilter label="班级" :values="cf.options('classNo')" v-model="cf.filters.classNo" /></FrozenTh>
              <FrozenTh
                v-for="(s, si) in subjects" :key="s"
                :index="3 + si" :frozen="fc.isFrozen(3 + si)" :boundary="fc.isBoundary(3 + si)" :styleObj="fc.colStyle(3 + si)"
                sortable :sortDir="sort.dirOf('sub:' + s)" @toggle="fc.toggle" @sort="sort.toggle('sub:' + s)"
              >{{ s }}</FrozenTh>
              <FrozenTh
                :index="colIndex.total" :frozen="fc.isFrozen(colIndex.total)" :boundary="fc.isBoundary(colIndex.total)" :styleObj="fc.colStyle(colIndex.total)"
                sortable :sortDir="sort.dirOf('total')" @toggle="fc.toggle" @sort="sort.toggle('total')"
              >总分</FrozenTh>
              <FrozenTh
                :index="colIndex.classRank" :frozen="fc.isFrozen(colIndex.classRank)" :boundary="fc.isBoundary(colIndex.classRank)" :styleObj="fc.colStyle(colIndex.classRank)"
                sortable :sortDir="sort.dirOf('classRank')" @toggle="fc.toggle" @sort="sort.toggle('classRank')"
              >班排名</FrozenTh>
              <FrozenTh
                :index="colIndex.action" :frozen="fc.isFrozen(colIndex.action)" :boundary="fc.isBoundary(colIndex.action)" :styleObj="fc.colStyle(colIndex.action)"
                @toggle="fc.toggle"
              >操作</FrozenTh>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in scoreRows" :key="recordKey(item)">
              <td :class="fc.colClass(0)" :style="fc.colStyle(0)">{{ item.seq }}</td>
              <td :class="fc.colClass(1)" :style="fc.colStyle(1)" class="name-cell">{{ item.studentName }}</td>
              <td :class="fc.colClass(2)" :style="fc.colStyle(2)">{{ item.classNo }}</td>
              <td
                v-for="(s, si) in subjects" :key="s"
                :class="fc.colClass(3 + si)" :style="fc.colStyle(3 + si)" class="score-cell"
              >
                <input
                  type="number"
                  class="score-input"
                  :value="item.scores[s] ?? ''"
                  @focus="holdSort"
                  @blur="releaseSort"
                  @change="onScoreInput(item, s, ($event.target as HTMLInputElement).value)"
                  step="0.5"
                  min="0"
                >
              </td>
              <td :class="fc.colClass(colIndex.total)" :style="fc.colStyle(colIndex.total)" class="total-cell">{{ item.total }}</td>
              <td :class="fc.colClass(colIndex.classRank)" :style="fc.colStyle(colIndex.classRank)">{{ item.classRank || '-' }}</td>
              <td :class="fc.colClass(colIndex.action)" :style="fc.colStyle(colIndex.action)"><button class="btn-sm danger" @click="onDeleteRecord(item)">删除</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="empty-state" v-else>
        <div class="icon">📊</div>
        <h3>暂无成绩记录</h3>
        <p>点击"添加学生"或"导入Excel"</p>
      </div>
    </div>

    <!-- Tab 3: 图表分析 -->
    <div class="tab-content" v-if="activeTab === 'charts' && store.currentExam">
      <ScoreChart :exam="store.currentExam" />
    </div>

    <!-- 空状态提示 -->
    <div class="empty-state" v-if="activeTab !== 'exams' && !store.currentExam">
      <div class="icon">📝</div>
      <h3>请先选择或创建考试</h3>
      <button class="btn-primary" @click="activeTab = 'exams'">去创建考试</button>
    </div>

    <!-- 考试配置对话框 -->
    <ExamConfigDialog
      :visible="showExamDialog"
      :exam="editingExam"
      :is-edit="isEditMode"
      @close="showExamDialog = false"
      @save="onExamSave"
    />

    <!-- 学生选择器 -->
    <div class="edit-overlay" :class="{ show: showStudentPicker }" @click="showStudentPicker = false">
      <div class="student-picker" @click.stop>
        <div class="dialog-header">
          <h3>添加学生到成绩表</h3>
          <button class="close-btn" @click="showStudentPicker = false">&times;</button>
        </div>
        <div class="picker-body">
          <input type="text" v-model="studentQuery" placeholder="搜索姓名或学籍号（支持拼音首字母）" class="search-input">
          <div class="student-list">
            <div v-for="s in matchedStudents" :key="s.idNumber" class="student-item" @click="onAddStudentFromList(s)">
              <span class="s-name">{{ s.name }}</span>
              <span class="s-class">{{ s.classNo || '' }}</span>
              <span class="s-id">{{ s.idNumber }}</span>
            </div>
            <div class="empty-hint" v-if="matchedStudents.length === 0">无匹配学生或已全部添加</div>
          </div>
        </div>
        <div class="dialog-footer">
          <button class="btn-sm" @click="onAddAllStudents">添加全部未添加学生</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.grade-page { display: flex; flex-direction: column; height: 100%; padding: 16px; }
.toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
.tabs { display: flex; gap: 4px; }
.tabs button {
  padding: 8px 20px; border: 1px solid var(--gray-300); background: var(--bg-card);
  border-radius: 6px 6px 0 0; cursor: pointer; font-size: 14px; color: var(--gray-500);
  border-bottom: none;
}
.tabs button.active { background: var(--primary); color: white; border-color: var(--primary); }
.tabs button:disabled { opacity: 0.5; cursor: not-allowed; }

/* 纵向布局：tab-content 只做列排列，滚动交给内部表格容器，表头 sticky 才有意义
   （此前 tab-content 是 block + overflow:auto，table-wrap 的 flex:1 失效、高度等于内容，
     它就成了“不滚动却创建滚动上下文”的容器，sticky 相对它定位 → 表头跟着页面滚走） */
.tab-content { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: auto; }
.toolbar-row { display: flex; gap: 8px; margin-bottom: 12px; align-items: center; flex-wrap: wrap; }
/* 窄屏（≤430px）时不再把按钮挤成竖排文字，也不再把“导出成绩”裁到屏幕外 */
.toolbar-row .btn-sm, .toolbar-row .btn-primary { flex: 0 0 auto; white-space: nowrap; }
.search-input { padding: 7px 12px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; min-width: 200px; flex: 1 1 220px; }

.btn-primary { padding: 7px 16px; background: #3b82f6; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 14px; }
.btn-primary:hover { background: var(--primary-dark); }
.btn-sm { padding: 5px 12px; border: 1px solid var(--gray-300); background: var(--bg-card); border-radius: 4px; cursor: pointer; font-size: 12px; }
.btn-sm:hover { background: var(--gray-50); }
.btn-sm.danger { color: var(--danger); border-color: var(--danger-light); }
.btn-sm.danger:hover { background: var(--danger-light); }

.stats-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 13px; color: var(--gray-500); margin-bottom: 12px; padding: 8px 12px; background: var(--bg-card); border-radius: 6px; }
.sep { color: var(--gray-300); }
.table-hint { margin-left: auto; font-size: 12px; color: var(--gray-400); white-space: nowrap; }

.exam-list { display: flex; flex-direction: column; gap: 8px; }
.exam-card {
  display: flex; justify-content: space-between; align-items: center;
  padding: 14px 16px; background: var(--bg-card); border: 1px solid var(--gray-200);
  border-radius: 8px; cursor: pointer; transition: all 0.15s;
}
.exam-card:hover { border-color: var(--primary); box-shadow: 0 1px 4px rgba(59,130,246,0.1); }
.exam-card.selected { border-color: var(--primary); background: var(--primary-light); }
.exam-info h4 { font-size: 15px; font-weight: 600; margin-bottom: 4px; }
.exam-meta { font-size: 12px; color: var(--gray-500); }
.exam-meta .sep { margin: 0 6px; }
.exam-actions { display: flex; gap: 6px; }

.table-wrap { flex: 1; min-height: 0; overflow: auto; background: var(--bg-card); border-radius: 8px; border: 1px solid var(--gray-200); }
.data-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; }
thead th {
  background: var(--gray-50); padding: 8px; text-align: center; font-weight: 600;
  color: var(--gray-600); border-bottom: 2px solid var(--gray-200);
  white-space: nowrap; position: sticky; top: 0; z-index: 1;
}
tbody td { padding: 6px 8px; border-bottom: 1px solid var(--gray-100); text-align: center; }
tbody tr:hover { background: var(--gray-50); }
.name-cell { font-weight: 600; white-space: nowrap;}
.score-cell { min-width: 60px; }
.score-input {
  width: 56px; padding: 4px 6px; text-align: center; border: 1px solid var(--gray-200);
  border-radius: 4px; font-size: 13px;
}
.score-input:focus { outline: none; border-color: var(--primary); }
.total-cell { font-weight: 600; color: var(--primary); }

.empty-state { text-align: center; padding: 60px 20px; color: var(--gray-400); flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.empty-state .icon { font-size: 48px; margin-bottom: 16px; }
.empty-state h3 { font-size: 16px; margin-bottom: 8px; color: var(--gray-500); }
.empty-state p { font-size: 13px; }

.edit-overlay {
  position: fixed; top: 0; left: 0; right: 0; bottom: 0;
  background: rgba(0,0,0,0.4); z-index: 1000;
  display: flex; align-items: center; justify-content: center;
  opacity: 0; pointer-events: none; transition: opacity 0.2s;
}
.edit-overlay.show { opacity: 1; pointer-events: auto; }
.student-picker {
  background: var(--bg-card); border-radius: 12px; width: 520px; max-width: 90vw;
  max-height: 80vh; overflow: hidden; display: flex; flex-direction: column;
}
.dialog-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid var(--gray-200); }
.dialog-header h3 { font-size: 16px; font-weight: 600; }
.close-btn { border: none; background: none; font-size: 24px; cursor: pointer; color: var(--gray-400); padding: 0; line-height: 1; }
.picker-body { padding: 16px 20px; overflow-y: auto; flex: 1; }
.picker-body .search-input { width: 100%; box-sizing: border-box; margin-bottom: 12px; }
.student-list { max-height: 400px; overflow-y: auto; }
.student-item {
  display: flex; gap: 12px; align-items: center; padding: 10px 12px;
  border-radius: 6px; cursor: pointer; transition: background 0.1s;
}
.student-item:hover { background: var(--gray-50); }
.s-name { font-weight: 600; min-width: 80px; }
.s-class { font-size: 12px; color: var(--gray-500); min-width: 60px; }
.s-id { font-family: monospace; font-size: 12px; color: var(--gray-400); }
.empty-hint { text-align: center; color: var(--gray-400); padding: 20px; font-size: 13px; }
.dialog-footer { padding: 12px 20px; border-top: 1px solid var(--gray-200); display: flex; justify-content: flex-end; }
</style>
