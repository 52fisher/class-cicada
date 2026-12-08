<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, defineAsyncComponent } from 'vue'
import { useGradeStore } from './store/useGradeStore'
import { useUIStore } from '../../shared/store/useUIStore'
import { useStudentStore } from '../../shared/store/useStudentStore'
import { exportExamExcel, exportTemplate } from './utils/gradeExport'
import { parseScoreWorkbook } from './utils/scoreImport'
import { matchQuery } from '../../shared/utils/pinyinSearch'
import ExamConfigDialog from './components/ExamConfigDialog.vue'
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
const editingScores = ref<Record<string, string>>({}) // 临时编辑缓存 key: recordIndex_subject

const scoreTableData = computed(function() {
  const ex = store.currentExam
  if (!ex) return { records: [] as { r: ScoreRecord; i: number }[], subjects: [] as string[] }
  return {
    records: store.filteredRecords.map(function(r, i) { return { r, i } }),
    subjects: ex.subjects
  }
})

function onScoreInput(recordIndex: number, subject: string, value: string) {
  const ex = store.currentExam
  if (!ex) return
  const realIndex = ex.records.findIndex(function(r) {
    return r.idNumber === store.filteredRecords[recordIndex].idNumber &&
           r.studentName === store.filteredRecords[recordIndex].studentName
  })
  if (realIndex < 0) return
  const r = ex.records[realIndex]
  const num = parseFloat(value)
  if (!isNaN(num)) {
    r.scores[subject] = num
  } else if (value === '') {
    delete r.scores[subject]
  }
  // 重新计算总分和排名
  store.updateRecord(ex.id, realIndex, r)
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

function onDeleteRecord(index: number) {
  const ex = store.currentExam
  if (!ex) return
  store.deleteRecord(ex.id, index)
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
      </div>

      <!-- 成绩表 -->
      <div class="table-wrap" v-if="scoreTableData.records.length > 0">
        <table class="data-table">
          <thead>
            <tr>
              <th>序号</th>
              <th>姓名</th>
              <th>班级</th>
              <th v-for="s in scoreTableData.subjects" :key="s">{{ s }}</th>
              <th>总分</th>
              <th>班排名</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in scoreTableData.records" :key="item.r.idNumber || item.r.seq">
              <td>{{ item.r.seq }}</td>
              <td class="name-cell">{{ item.r.studentName }}</td>
              <td>{{ item.r.classNo }}</td>
              <td v-for="s in scoreTableData.subjects" :key="s" class="score-cell">
                <input
                  type="number"
                  class="score-input"
                  :value="item.r.scores[s] ?? ''"
                  @change="onScoreInput(item.i, s, ($event.target as HTMLInputElement).value)"
                  step="0.5"
                  min="0"
                >
              </td>
              <td class="total-cell">{{ item.r.total }}</td>
              <td>{{ item.r.classRank || '-' }}</td>
              <td><button class="btn-sm danger" @click="onDeleteRecord(item.i)">删除</button></td>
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

.tab-content { flex: 1; overflow: auto; }
.toolbar-row { display: flex; gap: 8px; margin-bottom: 12px; align-items: center; }
.search-input { padding: 7px 12px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; min-width: 200px; }

.btn-primary { padding: 7px 16px; background: #3b82f6; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 14px; }
.btn-primary:hover { background: var(--primary-dark); }
.btn-sm { padding: 5px 12px; border: 1px solid var(--gray-300); background: var(--bg-card); border-radius: 4px; cursor: pointer; font-size: 12px; }
.btn-sm:hover { background: var(--gray-50); }
.btn-sm.danger { color: var(--danger); border-color: var(--danger-light); }
.btn-sm.danger:hover { background: var(--danger-light); }

.stats-bar { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--gray-500); margin-bottom: 12px; padding: 8px 12px; background: var(--bg-card); border-radius: 6px; }
.sep { color: var(--gray-300); }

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

.table-wrap { flex: 1; overflow: auto; background: var(--bg-card); border-radius: 8px; border: 1px solid var(--gray-200); }
.data-table { width: 100%; border-collapse: collapse; font-size: 13px; }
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
