<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useReportStore } from '../store/useReportStore'
import { useStudentStore } from '../../../shared/store/useStudentStore'
import { useGradeStore } from '../../grade/store/useGradeStore'
import { staticFieldsByModule, buildGradeFields } from '../utils/fieldRegistry'
import { parsePastedNames, matchNamesToStudents } from '../utils/reportImport'
import { hasDuplicateKeys } from '../utils/reportExport'
import type { ReportField, ReportListMode, CustomFieldType } from '../types'
import { matchQuery } from '../../../shared/utils/pinyinSearch'

const props = defineProps<{ reportId: string | null }>()
const emit = defineEmits<{ (e: 'saved', id: string): void; (e: 'cancel'): void }>()

const reportStore = useReportStore()
const studentStore = useStudentStore()
const gradeStore = useGradeStore()

// ===== 表单状态 =====
const title = ref('')
const listMode = ref<ReportListMode>('system')
const selectedFields = ref<ReportField[]>([])
/** 自定义名单匹配结果（保存时写入报表） */
const customIds = ref<string[]>([])
const importInfo = ref('')

const editing = computed(function() { return props.reportId !== null })
const editingId = computed(function() { return props.reportId })

// ===== 粘贴名单弹窗 =====
const pasteOpen = ref(false)
const pasteText = ref('')

function openPaste() {
  pasteText.value = ''
  importInfo.value = ''
  pasteOpen.value = true
}
function closePaste() {
  pasteOpen.value = false
}
/** 粘贴文本 → 匹配系统学生 → 应用到自定义名单 */
function applyPastedNames() {
  const names = parsePastedNames(pasteText.value)
  if (names.length === 0) { importInfo.value = '未识别到姓名，请每行粘贴一个姓名'; return }
  const res = matchNamesToStudents(names, studentStore.students)
  customIds.value = res.studentIds
  listMode.value = 'custom'
  pasteOpen.value = false
  let msg = '名单 ' + names.length + ' 人，系统内匹配 ' + res.matched + ' 人'
  if (res.unmatched.length > 0) msg += '，未匹配 ' + res.unmatched.length + ' 人（' + res.unmatched.slice(0, 5).join('、') + (res.unmatched.length > 5 ? ' 等' : '') + '）'
  if (res.dupNames.length > 0) msg += '；重名：' + res.dupNames.map(function(d) { return d.name }).slice(0, 5).join('、') + '（已按系统顺序取第一位，可在查看页切换）'
  importInfo.value = msg
}

onMounted(function() {
  if (props.reportId) {
    const r = reportStore.reports.find(function(x) { return x.id === props.reportId })
    if (r) {
      title.value = r.title
      listMode.value = r.listMode
      selectedFields.value = r.fields.slice()
      if (r.listMode === 'custom') customIds.value = r.studentIds.slice()
    }
  }
})

// ===== 左侧字段库 =====
const fieldSearch = ref('')
const openGroups = ref<Record<string, boolean>>({})

const staticGroups = computed(function() { return staticFieldsByModule() })
const gradeFields = computed(function() { return buildGradeFields(gradeStore.exams) })

const allSelectable = computed(function() {
  const list: ReportField[] = []
  for (const g of staticGroups.value) list.push.apply(list, g.fields)
  list.push.apply(list, gradeFields.value)
  return list
})

const visibleFields = computed(function() {
  const q = fieldSearch.value.trim()
  if (!q) return allSelectable.value
  return allSelectable.value.filter(function(f) {
    return f.label.includes(q) || f.module.includes(q) || matchQuery(q, f.label)
  })
})

function isSelected(key: string): boolean {
  return selectedFields.value.some(function(f) { return f.key === key })
}
function toggleGroupOpen(module: string) {
  openGroups.value[module] = !openGroups.value[module]
}
function isGroupOpen(module: string): boolean {
  return openGroups.value[module] !== false // 默认展开
}
function groupVisibleCount(module: string): number {
  return visibleFields.value.filter(function(f) { return f.module === module }).length
}
function addField(f: ReportField) {
  if (!isSelected(f.key)) selectedFields.value.push(f)
}
function addGroupFields(module: string) {
  for (const f of allSelectable.value) {
    if (f.module === module && !isSelected(f.key)) selectedFields.value.push(f)
  }
}
function clearGroupFields(module: string) {
  selectedFields.value = selectedFields.value.filter(function(f) { return f.module !== module })
}

// ===== 右侧已选字段排序 =====
function moveField(index: number, dir: -1 | 1) {
  const i = index
  const j = i + dir
  if (j < 0 || j >= selectedFields.value.length) return
  const arr = selectedFields.value.slice()
  const t = arr[i]; arr[i] = arr[j]; arr[j] = t
  selectedFields.value = arr
}
function removeField(index: number) {
  selectedFields.value = selectedFields.value.slice(0, index).concat(selectedFields.value.slice(index + 1))
}
function clearAll() { selectedFields.value = [] }

// ===== 自定义表头 =====
const customOpen = ref(false)
const customName = ref('')
const customType = ref<CustomFieldType>('text')
const customOptions = ref('')
const customError = ref('')

const customTypeOptions: { val: CustomFieldType; label: string; desc: string }[] = [
  { val: 'text', label: '文本', desc: '单行输入框' },
  { val: 'textarea', label: '多行文本', desc: '长备注（编辑时弹窗）' },
  { val: 'number', label: '数字', desc: '数值输入，可数值排序' },
  { val: 'select', label: '单选', desc: '下拉选项列表（可自定义选项）' },
  { val: 'boolean', label: '布尔值', desc: '下拉选 是/否' },
  { val: 'checkbox', label: '复选框', desc: '勾选 = 是，取消 = 否' },
  { val: 'date', label: '日期', desc: '日期选择器' }
]

function openCustom() {
  customName.value = ''
  customType.value = 'text'
  customOptions.value = ''
  customError.value = ''
  customOpen.value = true
}
function closeCustom() { customOpen.value = false }

function addCustomField() {
  const name = customName.value.trim()
  if (!name) { customError.value = '请填写表头名称'; return }
  if (selectedFields.value.some(function(f) { return f.label === name })) { customError.value = '表头名称已存在，请更换'; return }
  if (customType.value === 'select') {
    const opts = customOptions.value.split(/\r?\n|[,，、;；]/).map(function(x) { return x.trim() }).filter(function(x) { return x })
    if (opts.length === 0) { customError.value = '单选类型请至少填写一个选项（每行一个）'; return }
    const dup = opts.filter(function(x, i) { return opts.indexOf(x) !== i })
    if (dup.length > 0) { customError.value = '选项存在重复：' + dup.join('、'); return }
  }
  const key = 'custom:' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)
  const opts = customType.value === 'select'
    ? customOptions.value.split(/\r?\n|[,，、;；]/).map(function(x) { return x.trim() }).filter(function(x) { return x })
    : undefined
  const f: ReportField = {
    key,
    label: name,
    module: '自定义',
    sortType: customType.value === 'number' ? 'number' : 'text',
    custom: { type: customType.value, options: opts }
  }
  selectedFields.value = selectedFields.value.concat([f])
  customOpen.value = false
}

// ===== 名单 =====
function useSystemList() {
  listMode.value = 'system'
  customIds.value = []
  importInfo.value = ''
}

// ===== 保存 =====
function canSave(): boolean {
  if (selectedFields.value.length === 0) return false
  if (listMode.value === 'custom' && customIds.value.length === 0) return false
  return true
}
function onSave() {
  if (!canSave()) return
  if (hasDuplicateKeys(selectedFields.value)) { importInfo.value = '保存失败：表头存在重复字段'; return }
  let id = editingId.value
  if (id) {
    reportStore.applyFields(id, selectedFields.value)
    if (listMode.value === 'system') {
      reportStore.applyStudents(id, studentStore.students.map(function(s) { return s.idNumber || '' }).filter(function(x) { return x }), 'system')
    } else {
      reportStore.applyStudents(id, customIds.value, 'custom')
    }
    reportStore.updateReport(id, { title: title.value, listMode: listMode.value })
  } else {
    const r = reportStore.createReport(title.value)
    reportStore.applyFields(r.id, selectedFields.value)
    if (listMode.value === 'system') {
      reportStore.applyStudents(r.id, studentStore.students.map(function(s) { return s.idNumber || '' }).filter(function(x) { return x }), 'system')
    } else {
      reportStore.applyStudents(r.id, customIds.value, 'custom')
    }
    id = r.id
  }
  emit('saved', id)
}

const sortTypeLabel: Record<string, string> = { number: '数值', text: '字典序', pinyin: '拼音' }
function customTypeLabel(t?: CustomFieldType): string {
  const found = customTypeOptions.find(function(x) { return x.val === t })
  return found ? found.label : '自定义'
}
</script>

<template>
  <div class="designer">
    <div class="d-head">
      <h3>{{ editing ? '编辑报表' : '新增报表' }}</h3>
      <span class="d-hint">提示：报表标题显示在首行；留空则表头从第一行开始</span>
    </div>

    <!-- 基本信息 -->
    <div class="d-card">
      <div class="d-card-title">1. 报表标题</div>
      <input v-model="title" class="d-input title-input" placeholder="如：2026年秋季学期困难学生资助名单（留空则表头从第一行开始）" />
    </div>

    <!-- 学生名单 -->
    <div class="d-card">
      <div class="d-card-title">2. 学生名单</div>
      <div class="d-mode-row">
        <label class="mode-item">
          <input type="radio" :checked="listMode === 'system'" @change="useSystemList" />
          <span>引用系统学生名单（全部 {{ studentStore.students.length }} 人，按系统顺序）</span>
        </label>
        <label class="mode-item">
          <input type="radio" :checked="listMode === 'custom'" @change="() => {}" />
          <span>自定义名单（粘贴姓名，学生须在系统内，顺序以粘贴为准）</span>
        </label>
        <button class="btn btn-primary" @click="openPaste">粘贴学生名单</button>
      </div>
      <div v-if="listMode === 'custom'" class="mode-custom">
        <span class="mode-tag">自定义名单：已匹配 {{ customIds.length }} 人（顺序以粘贴为准）</span>
      </div>
      <div v-else class="mode-custom">
        <span class="mode-tag">系统名单：报表随学生信息自动更新</span>
      </div>
      <div v-if="importInfo" class="import-info" :class="{ 'import-error': importInfo.indexOf('失败') === 0 }">{{ importInfo }}</div>

      <!-- 粘贴名单弹窗 -->
      <div v-if="pasteOpen" class="paste-mask" @click.self="closePaste">
        <div class="paste-panel">
          <div class="paste-head">
            <span>粘贴学生名单</span>
            <button class="fp-close" @click="closePaste">✕</button>
          </div>
          <p class="paste-hint">每行一个姓名（可带序号前缀或多余字段，自动清洗）；顺序即报表显示顺序。</p>
          <textarea v-model="pasteText" class="paste-textarea" placeholder="阿不都拉&#10;买买提&#10;古丽努尔"></textarea>
          <div class="paste-foot">
            <button class="btn" @click="closePaste">取消</button>
            <button class="btn btn-primary" :disabled="!pasteText.trim()" @click="applyPastedNames">匹配并应用</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 表头设计 -->
    <div class="d-card d-design">
      <div class="d-card-title">
        3. 表头设计
        <span class="d-count">已选 {{ selectedFields.length }} 项</span>
        <span class="spacer"></span>
        <button class="btn btn-primary small" @click="openCustom">＋ 自定义列</button>
        <button class="btn btn-danger small" @click="clearAll">清空全部</button>
      </div>
      <div class="d-design-body">
        <!-- 左侧：字段库 -->
        <div class="d-left">
          <input v-model="fieldSearch" class="d-input" placeholder="搜索字段（支持拼音首字母）" />
          <div class="d-groups">
            <div v-for="g in staticGroups" :key="g.module" class="d-group">
              <div class="d-group-head" @click="toggleGroupOpen(g.module)">
                <span class="d-caret">{{ isGroupOpen(g.module) ? '▾' : '▸' }}</span>
                <span class="d-group-name">{{ g.module }}</span>
                <span class="d-group-count">{{ groupVisibleCount(g.module) }}/{{ g.fields.length }}</span>
                <span class="spacer"></span>
                <button class="btn small" @click.stop="addGroupFields(g.module)">全选</button>
                <button class="btn small" @click.stop="clearGroupFields(g.module)">清空</button>
              </div>
              <div v-if="isGroupOpen(g.module)" class="d-group-fields">
                <div v-for="f in visibleFields.filter(function(x) { return x.module === g.module })" :key="f.key" class="d-field-row">
                  <span class="d-field-label">{{ f.label }}</span>
                  <span class="d-sort-tag" :class="'sort-' + f.sortType">{{ sortTypeLabel[f.sortType] }}</span>
                  <button v-if="!isSelected(f.key)" class="btn small add" @click="addField(f)">＋ 添加</button>
                  <span v-else class="d-added">已选 ✓</span>
                </div>
              </div>
            </div>
            <div v-if="gradeFields.length > 0" class="d-group">
              <div class="d-group-head" @click="toggleGroupOpen('成绩管理')">
                <span class="d-caret">{{ isGroupOpen('成绩管理') ? '▾' : '▸' }}</span>
                <span class="d-group-name">成绩管理（按考试展开）</span>
                <span class="d-group-count">{{ groupVisibleCount('成绩管理') }}/{{ gradeFields.length }}</span>
                <span class="spacer"></span>
                <button class="btn small" @click.stop="addGroupFields('成绩管理')">全选</button>
                <button class="btn small" @click.stop="clearGroupFields('成绩管理')">清空</button>
              </div>
              <div v-if="isGroupOpen('成绩管理')" class="d-group-fields">
                <div v-for="f in visibleFields.filter(function(x) { return x.module === '成绩管理' })" :key="f.key" class="d-field-row">
                  <span class="d-field-label">{{ f.label }}</span>
                  <span class="d-sort-tag sort-number">数值</span>
                  <button v-if="!isSelected(f.key)" class="btn small add" @click="addField(f)">＋ 添加</button>
                  <span v-else class="d-added">已选 ✓</span>
                </div>
              </div>
            </div>
            <div v-if="visibleFields.length === 0" class="d-empty-tip">无匹配字段</div>
          </div>
        </div>

        <!-- 右侧：已选表头 -->
        <div class="d-right">
          <div class="d-right-title">已选表头（拖动顺序：↑↓ 调整）</div>
          <div class="d-selected">
            <div v-for="(f, i) in selectedFields" :key="f.key" class="d-sel-row">
              <span class="d-sel-no">{{ i + 1 }}</span>
              <span class="d-sel-label">{{ f.label }}</span>
              <span v-if="f.module === '自定义'" class="d-custom-tag" :title="'类型：' + customTypeLabel(f.custom?.type)">{{ customTypeLabel(f.custom?.type) }}</span>
              <span v-else class="d-sel-mod">{{ f.module }}</span>
              <span class="d-sort-tag" :class="'sort-' + f.sortType">{{ sortTypeLabel[f.sortType] }}</span>
              <button class="btn small" :disabled="i === 0" @click="moveField(i, -1)">↑</button>
              <button class="btn small" :disabled="i === selectedFields.length - 1" @click="moveField(i, 1)">↓</button>
              <button class="btn small danger" @click="removeField(i)">✕</button>
            </div>
            <div v-if="selectedFields.length === 0" class="d-empty-tip">尚未添加表头，请从左侧选择字段或点击"＋ 自定义列"</div>
          </div>
        </div>
      </div>
    </div>

    <!-- 自定义列弹窗 -->
    <div v-if="customOpen" class="paste-mask" @click.self="closeCustom">
      <div class="paste-panel custom-panel">
        <div class="paste-head">
          <span>添加自定义列</span>
          <button class="fp-close" @click="closeCustom">✕</button>
        </div>
        <div class="cp-field">
          <label class="cp-label">表头名称</label>
          <input v-model="customName" class="d-input" placeholder="如：是否住宿、联系电话、备注…" />
        </div>
        <div class="cp-field">
          <label class="cp-label">数据类型</label>
          <div class="cp-types">
            <label v-for="t in customTypeOptions" :key="t.val" class="cp-type" :class="{ active: customType === t.val }">
              <input type="radio" :checked="customType === t.val" @change="customType = t.val" />
              <span class="cp-type-name">{{ t.label }}</span>
              <span class="cp-type-desc">{{ t.desc }}</span>
            </label>
          </div>
        </div>
        <div v-if="customType === 'select'" class="cp-field">
          <label class="cp-label">选项列表（每行一个，或顿号/逗号分隔）</label>
          <textarea v-model="customOptions" class="paste-textarea cp-options" placeholder="住宿&#10;不住宿"></textarea>
        </div>
        <div v-if="customError" class="cp-error">{{ customError }}</div>
        <div class="paste-foot">
          <button class="btn" @click="closeCustom">取消</button>
          <button class="btn btn-primary" @click="addCustomField">添加列</button>
        </div>
      </div>
    </div>

    <!-- 底部操作 -->
    <div class="d-foot">
      <button class="btn" @click="emit('cancel')">取消</button>
      <button class="btn btn-primary" :disabled="!canSave()" @click="onSave">保存报表</button>
    </div>
  </div>
</template>

<style scoped>
.designer { padding: 14px 18px; display: flex; flex-direction: column; height: 100%; }
.d-head { display: flex; align-items: baseline; gap: 12px; margin-bottom: 10px; }
.d-head h3 { font-size: 17px; }
.d-hint { font-size: 12px; color: var(--gray-400); }
.d-card { background: var(--bg-card); border-radius: 8px; padding: 12px 14px; margin-bottom: 10px; box-shadow: 0 1px 3px rgba(0,0,0,0.06); }
.d-card-title { font-size: 14px; font-weight: 600; margin-bottom: 10px; display: flex; align-items: center; gap: 8px; }
.d-input { padding: 6px 10px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 13px; width: 100%; font-family: inherit; }
.title-input { max-width: 520px; }
.d-mode-row { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.mode-item { display: flex; align-items: center; gap: 6px; font-size: 13px; cursor: pointer; }
.mode-custom { margin-top: 8px; }
.mode-tag { font-size: 12px; color: var(--primary-dark); background: var(--primary-light); padding: 4px 10px; border-radius: 6px; }
.import-info { margin-top: 8px; font-size: 12px; color: var(--gray-600); background: var(--gray-50); border-radius: 6px; padding: 6px 10px; }
.import-error { color: var(--danger); }
.d-count { font-size: 12px; color: var(--gray-400); margin-left: 6px; }
.btn.small { padding: 2px 8px; font-size: 12px; }
.btn.danger { color: var(--danger); border-color: var(--danger); background: var(--bg-card); }
.btn.danger:hover { background: var(--danger-light); }
.btn.add { color: var(--success); border-color: var(--success); }
.btn.add:hover { background: var(--success-light); }
.btn:disabled { opacity: 0.4; cursor: not-allowed; }
.d-design { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.d-design-body { display: flex; gap: 12px; flex: 1; min-height: 0; }
.d-left { flex: 3; display: flex; flex-direction: column; gap: 8px; min-width: 0; border-right: 1px solid var(--gray-100); padding-right: 12px; }
.d-right { flex: 2; display: flex; flex-direction: column; min-width: 0; }
.d-right-title { font-size: 13px; font-weight: 600; margin-bottom: 8px; color: var(--gray-600); }
.d-groups { flex: 1; overflow: auto; }
.d-group { border: 1px solid var(--gray-200); border-radius: 8px; margin-bottom: 8px; }
.d-group-head { display: flex; align-items: center; gap: 6px; padding: 7px 10px; cursor: pointer; background: var(--gray-50); border-radius: 8px 8px 0 0; font-size: 13px; }
.d-caret { color: var(--gray-400); font-size: 11px; }
.d-group-name { font-weight: 600; }
.d-group-count { font-size: 11px; color: var(--gray-400); }
.d-group-fields { max-height: 260px; overflow: auto; padding: 4px 6px; }
.d-field-row { display: flex; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 6px; }
.d-field-row:hover { background: var(--gray-50); }
.d-field-label { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.d-sort-tag { font-size: 11px; padding: 1px 6px; border-radius: 8px; }
.sort-number { background: var(--info-light); color: var(--info); }
.sort-text { background: var(--gray-100); color: var(--gray-500); }
.sort-pinyin { background: var(--warning-light); color: var(--warning); }
.d-added { font-size: 12px; color: var(--success); }
.d-selected { flex: 1; overflow: auto; }
.d-sel-row { display: flex; align-items: center; gap: 6px; padding: 5px 8px; border: 1px solid var(--gray-200); border-radius: 6px; margin-bottom: 5px; background: var(--bg-card); }
.d-sel-no { color: var(--gray-400); font-size: 12px; width: 20px; }
.d-sel-label { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.d-sel-mod { font-size: 11px; color: var(--gray-400); white-space: nowrap; }
.d-empty-tip { color: var(--gray-400); text-align: center; padding: 20px 0; font-size: 12px; }
.d-foot { display: flex; justify-content: flex-end; gap: 8px; padding-top: 8px; }
.spacer { flex: 1; }
.paste-mask { position: fixed; inset: 0; background: rgba(0,0,0,0.35); display: flex; align-items: center; justify-content: center; z-index: 60; }
.paste-panel { background: var(--bg-card); border-radius: 10px; padding: 16px; width: 420px; max-width: 90vw; box-shadow: 0 10px 32px rgba(0,0,0,0.2); }
.paste-head { display: flex; justify-content: space-between; align-items: center; font-size: 15px; font-weight: 600; margin-bottom: 6px; }
.fp-close { border: none; background: none; cursor: pointer; color: var(--gray-400); font-size: 14px; }
.paste-hint { font-size: 12px; color: var(--gray-500); margin-bottom: 8px; }
.paste-textarea { width: 100%; height: 200px; border: 1px solid var(--gray-300); border-radius: 6px; padding: 8px 10px; font-size: 13px; font-family: inherit; resize: vertical; }
.paste-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
.d-custom-tag { font-size: 11px; padding: 1px 6px; border-radius: 8px; background: var(--success-light); color: var(--success); white-space: nowrap; }
.custom-panel { width: 460px; }
.cp-field { margin-bottom: 10px; }
.cp-label { display: block; font-size: 12px; color: var(--gray-500); margin-bottom: 5px; }
.cp-types { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
.cp-type { display: flex; align-items: center; gap: 6px; border: 1px solid var(--gray-200); border-radius: 6px; padding: 6px 8px; cursor: pointer; font-size: 12px; }
.cp-type.active { border-color: var(--primary); background: var(--primary-light); }
.cp-type-name { font-weight: 600; white-space: nowrap; }
.cp-type-desc { color: var(--gray-400); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-options { height: 110px; }
.cp-error { color: var(--danger); font-size: 12px; margin-bottom: 8px; }
</style>
