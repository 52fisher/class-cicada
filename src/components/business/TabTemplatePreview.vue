<script setup lang="ts">
import { computed, ref, reactive, nextTick } from 'vue'
import { useStudentStore } from '../../shared/store/useStudentStore'
import {
  renderTemplateHTML, exportWord, exportPDF,
  getTemplateSettings, saveTemplateSettings,
  computeDefaultAcademicYear, computeDefaultSemester
} from '../../utils/exportFile'
import type { TemplateSettings } from '../../utils/exportFile'

const store = useStudentStore()
const renderArea = ref<HTMLElement>()

// 模板页面信息设置（学校名称/学年/学期/所在班级），持久化于 localStorage
const settings = ref<TemplateSettings>(getTemplateSettings())

const student = computed(function() { return store.currentStudent })
const idx = computed(function() { return store.currentIndex })
const total = computed(function() { return store.students.length })
const templateHtml = computed(function() {
  if (!student.value) return ''
  return renderTemplateHTML(student.value, settings.value)
})

// ===== 页面信息设置弹窗 =====
const showSettings = ref(false)
const form = reactive<TemplateSettings>({ schoolName: '', schoolYear: '', semester: '', className: '' })

function onOpenSettings() {
  const cur = getTemplateSettings()
  form.schoolName = cur.schoolName
  form.schoolYear = cur.schoolYear
  form.semester = cur.semester
  form.className = cur.className
  showSettings.value = true
}

function onResetSettings() {
  form.schoolName = ''
  form.schoolYear = computeDefaultAcademicYear()
  form.semester = computeDefaultSemester()
  form.className = ''
}

function onSaveSettings() {
  saveTemplateSettings({ ...form })
  settings.value = getTemplateSettings()
  showSettings.value = false
  store.showToast('页面信息设置已保存', 'success')
}

async function onExportWord() {
  if (!student.value) return
  exportWord(student.value)
  store.showToast('已导出 ' + student.value.name + ' 的Word文档', 'success')
}

/** 导出前隐藏分割线可视化样式，导出后恢复 */
function setExportingMode(on: boolean) {
  if (!renderArea.value) return
  renderArea.value.querySelectorAll('.page-break-before').forEach(function(el) {
    if (on) el.classList.add('exporting')
    else el.classList.remove('exporting')
  })
}

async function onExportPDF() {
  if (!student.value) return
  if (!renderArea.value) { store.showToast('请先切换到模板预览', 'error'); return }
  store.showToast('正在生成PDF...', 'info')
  setExportingMode(true)
  try {
    await nextTick()
    await exportPDF(student.value, renderArea.value)
    store.showToast('PDF已导出', 'success')
  } catch(err) {
    store.showToast('PDF导出失败: ' + (err as Error).message, 'error')
  } finally {
    setExportingMode(false)
  }
}

async function onExportAllWord() {
  for (let i = 0; i < store.students.length; i++) {
    exportWord(store.students[i])
    await new Promise(function(r) { setTimeout(r, 300) })
  }
  store.showToast('已批量导出 ' + store.students.length + ' 个Word文档', 'success')
}

async function onExportAllPDF() {
  store.showToast('开始批量导出PDF...', 'info')
  const originalIdx = store.currentIndex
  store.switchTab('template')
  for (let i = 0; i < store.students.length; i++) {
    store.selectStudent(i)
    await new Promise(function(r) { setTimeout(r, 200) })
    await nextTick()
    if (!renderArea.value) continue
    setExportingMode(true)
    try {
      await nextTick()
      const { exportPDF } = await import('../../utils/exportFile')
      await exportPDF(store.students[i], renderArea.value)
      await new Promise(function(r) { setTimeout(r, 500) })
    } catch(e) { console.error(e) }
    setExportingMode(false)
  }
  store.selectStudent(originalIdx)
  store.showToast('已批量导出 ' + store.students.length + ' 个PDF', 'success')
}
</script>

<template>
  <template v-if="student">
    <!-- 导航栏 -->
    <div class="nav-bar">
      <div class="student-info">第 <strong>{{ idx + 1 }}</strong> / {{ total }} 名学生 — <strong>{{ student.name || '未命名' }}</strong></div>
      <div>
        <button class="btn btn-sm" :disabled="idx === 0" @click="store.selectStudent(idx - 1)">上一名</button>
        <button class="btn btn-sm" :disabled="idx === total - 1" @click="store.selectStudent(idx + 1)">下一名</button>
      </div>
    </div>

    <!-- 导出操作 -->
    <div class="template-actions">
      <button class="btn btn-primary" @click="onExportWord">导出当前Word</button>
      <button class="btn btn-danger" @click="onExportPDF">导出当前PDF</button>
      <button class="btn btn-success" @click="onExportAllWord">批量导出全部Word</button>
      <button class="btn" @click="onExportAllPDF">批量导出全部PDF</button>
      <button class="btn" @click="onOpenSettings">页面信息设置</button>
      <div class="student-selector">
        <span>跳转：</span>
        <select @change="store.selectStudent(parseInt(($event.target as HTMLSelectElement).value))">
          <option v-for="(s, i) in store.students" :key="i" :value="i" :selected="i === idx">{{ s.seq }}. {{ s.name }}</option>
        </select>
      </div>
    </div>

    <!-- 页面信息设置弹窗 -->
    <div v-if="showSettings" class="settings-overlay" @click.self="showSettings = false">
      <div class="settings-card">
        <div class="settings-header">
          <span>页面信息设置</span>
          <button class="btn btn-sm" @click="showSettings = false">✕</button>
        </div>
        <div class="settings-body">
          <div class="form-field">
            <label>学校名称</label>
            <input type="text" v-model="form.schoolName" placeholder="如：XX中学（默认为空）">
          </div>
          <div class="form-field">
            <label>学年</label>
            <input type="text" v-model="form.schoolYear" :placeholder="'默认：' + computeDefaultAcademicYear()">
          </div>
          <div class="form-field">
            <label>学期</label>
            <select v-model="form.semester">
              <option value="第一学期">第一学期（8-12月默认）</option>
              <option value="第二学期">第二学期（3-7月默认）</option>
            </select>
          </div>
          <div class="form-field">
            <label>所在班级</label>
            <input type="text" v-model="form.className" placeholder="如：八年级7班（默认为空）">
          </div>
        </div>
        <div class="settings-footer">
          <button class="btn btn-sm" @click="onResetSettings">恢复默认</button>
          <span class="settings-hint">学年/学期未设置时按当前日期自动计算</span>
          <button class="btn btn-sm" @click="showSettings = false">取消</button>
          <button class="btn btn-sm btn-primary" @click="onSaveSettings">保存</button>
        </div>
      </div>
    </div>

    <!-- 模板渲染区域 -->
    <div ref="renderArea" id="template-render-area" v-html="templateHtml"></div>
  </template>
</template>

<style scoped>
.nav-bar { display: flex; justify-content: space-between; align-items: center; padding: 12px 0; }
.nav-bar .student-info {  color: var(--gray-600); }
.nav-bar .student-info strong { color: var(--gray-800); }
.template-actions { display: flex; gap: 8px; margin-bottom: 16px; flex-wrap: wrap; align-items: center; }
.student-selector { display: flex; align-items: center; gap: 8px; }
.student-selector select { padding: 6px 10px; border: 1px solid var(--gray-300); border-radius: 5px;  }
.btn { padding: 7px 14px; border: 1px solid var(--gray-300); border-radius: 6px; background: var(--bg-card); color: var(--gray-700);  cursor: pointer; transition: all 0.15s; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.btn:hover { background: var(--gray-50); border-color: var(--gray-400); }
.btn:active { transform: translateY(1px); }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-primary { background: var(--primary); border-color: var(--primary); color: white; }
.btn-primary:hover { background: var(--primary-dark); border-color: var(--primary-dark); }
.btn-success { background: var(--success); border-color: var(--success); color: white; }
.btn-success:hover { background: #15803d; border-color: #15803d; }
.btn-danger { background: var(--danger); border-color: var(--danger); color: white; }
.btn-danger:hover { background: #b91c1c; border-color: #b91c1c; }
.btn-sm { padding: 4px 10px;  }

/* 页面信息设置弹窗 */
.settings-overlay {
  position: fixed; inset: 0; z-index: 1000;
  background: rgba(0, 0, 0, 0.45);
  display: flex; align-items: center; justify-content: center;
}
.settings-card {
  width: 460px; max-width: calc(100vw - 40px);
  background: var(--bg-card); border-radius: 10px;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.18);
  overflow: hidden;
}
.settings-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 16px; background: var(--gray-50);
  border-bottom: 1px solid var(--gray-200);
  font-weight: 700; color: var(--gray-800);
}
.settings-body { padding: 16px; display: flex; flex-direction: column; gap: 12px; }
.settings-body .form-field { display: flex; flex-direction: column; gap: 5px; }
.settings-body .form-field label { font-size: 12px; font-weight: 600; color: var(--gray-600); }
.settings-body .form-field input, .settings-body .form-field select {
  padding: 7px 10px; border: 1px solid var(--gray-300); border-radius: 5px;
  font-size: 13px; outline: none; transition: border-color 0.15s;
}
.settings-body .form-field input:focus, .settings-body .form-field select:focus {
  border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-light);
}
.settings-footer {
  display: flex; align-items: center; gap: 8px;
  padding: 12px 16px; background: var(--gray-50);
  border-top: 1px solid var(--gray-200);
}
.settings-footer .settings-hint { font-size: 12px; color: var(--gray-500); margin-right: auto; }

/* 模板预览样式 — 模拟A4纸张效果（始终白底黑字，不受日间/夜间主题影响） */
:deep(.template-preview) {
  background: #ffffff !important;
  color: #000000 !important;
  padding: 1.2cm 0.93cm 0 1.1cm;
  max-width: 21cm;
  margin: 0 auto;
  box-shadow: 0 1px 4px rgba(0,0,0,0.08);
  border-radius: 4px;
}
:deep(.doc-template) { font-size: 7.5pt; font-family: "宋体"; color: #000000; }
:deep(.doc-template h2) { text-align: center; margin: 10px 0; color: #000000; }
:deep(.doc-template p) { margin: 6px 0; color: #000000; }
:deep(.doc-template table) { width: 100%; border-collapse: collapse; margin: 8px 0; }
:deep(.doc-template table td) { border: 1px solid #333; padding: 1px 3px; vertical-align: middle; color: #000000; }
:deep(.doc-template table th) { border: 1px solid #333; color: #000000; }
:deep(.doc-template div[style*="page-break"]) { page-break-after: always; }
:deep(.doc-template table td.section-header) { background: #e8e8e8; font-weight: bold; text-align: center; }
:deep(.doc-template table td.label) { background: #f5f5f5; font-weight: 600; text-align: center; }
:deep(.doc-template table td.data) { text-align: center; }
:deep(.doc-template .title-line) { text-align: center; font-weight: bold; margin: 8px 0; color: #000000; }

/* A4页面分割线可视化 — 模拟实际打印时的页面分割位置 打印时应该要隐藏*/
:deep(.page-break-before) {
  position: relative;
  height: 0;
  page-break-after: always;
  border-top: 2px dashed #dc2626 !important;
  margin: 8px 0;
}
:deep(.page-break-before)::after {
  content: '—— A4 第1页结束 / 第2页开始 ——';
  position: absolute;
  top: -12px;
  left: 50%;
  transform: translateX(-50%);

  color: var(--danger);
  background: var(--bg-card);
  padding: 0 8px;
  white-space: nowrap;
  font-weight: 600;
}
/* 导出模式：隐藏分割线可视化样式，保留page-break */
:deep(.page-break-before.exporting) {
  border-top: none !important;
  margin: 0 !important;
  height: 0 !important;
}
:deep(.page-break-before.exporting)::after {
  display: none !important;
}
</style>
