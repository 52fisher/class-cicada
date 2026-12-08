<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import { GRADE_OPTIONS, DEFAULT_SUBJECTS, GRADE_SUBJECT_RULES } from '../../../shared/types/constant'
import { toLocalDateString } from '../../../shared/utils/formatHelper'

const props = defineProps<{
  visible: boolean
  exam?: { examName: string; grade: string; examDate: string; subjects: string[] } | null
  isEdit: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', data: { examName: string; grade: string; examDate: string; subjects: string[] }): void
}>()

const form = ref({ examName: '', grade: '八年级', examDate: '', subjects: [] as string[] })
const studentNameInput = ref('')

watch(function() { return props.visible }, function(v) {
  if (v) {
    if (props.exam) {
      form.value = {
        examName: props.exam.examName,
        grade: props.exam.grade,
        examDate: props.exam.examDate,
        subjects: [...props.exam.subjects]
      }
    } else {
      form.value = {
        examName: '',
        grade: '八年级',
        examDate: toLocalDateString(),
        subjects: getDefaultSubjects('八年级')
      }
    }
  }
}, { immediate: true })

watch(function() { return form.value.grade }, function(newGrade) {
  // 年级变化时，自动剔除不在该年级的科目
  const hidden = GRADE_SUBJECT_RULES[newGrade] || []
  form.value.subjects = form.value.subjects.filter(function(s) { return !hidden.includes(s) })
  // 如果全部被清空，恢复默认
  if (form.value.subjects.length === 0) {
    form.value.subjects = getDefaultSubjects(newGrade)
  }
})

function getDefaultSubjects(grade: string): string[] {
  const hidden = GRADE_SUBJECT_RULES[grade] || []
  return DEFAULT_SUBJECTS.filter(function(s) { return !hidden.includes(s) })
}

const availableSubjects = computed(function() {
  const hidden = GRADE_SUBJECT_RULES[form.value.grade] || []
  return DEFAULT_SUBJECTS.filter(function(s) { return !hidden.includes(s) })
})

function toggleSubject(s: string) {
  const idx = form.value.subjects.indexOf(s)
  if (idx >= 0) {
    form.value.subjects.splice(idx, 1)
  } else {
    form.value.subjects.push(s)
  }
}

function onSave() {
  if (!form.value.examName.trim()) return
  if (form.value.subjects.length === 0) return
  emit('save', {
    examName: form.value.examName.trim(),
    grade: form.value.grade,
    examDate: form.value.examDate,
    subjects: [...form.value.subjects]
  })
}
</script>

<template>
  <div class="edit-overlay" :class="{ show: props.visible }" @click="emit('close')">
    <div class="edit-dialog" @click.stop>
      <div class="dialog-header">
        <h3>{{ props.isEdit ? '编辑考试' : '新建考试' }}</h3>
        <button class="close-btn" @click="emit('close')">&times;</button>
      </div>

      <div class="dialog-body">
        <div class="form-row">
          <label>考试名称</label>
          <input type="text" v-model="form.examName" placeholder="如：2025年期中考试">
        </div>

        <div class="form-row">
          <label>年级</label>
          <select v-model="form.grade">
            <option v-for="g in GRADE_OPTIONS" :key="g" :value="g">{{ g }}</option>
          </select>
        </div>

        <div class="form-row">
          <label>考试日期</label>
          <input type="date" v-model="form.examDate">
        </div>

        <div class="form-row">
          <label>考试科目</label>
          <div class="subject-chips">
            <button
              v-for="s in availableSubjects"
              :key="s"
              type="button"
              class="chip"
              :class="{ active: form.subjects.includes(s) }"
              @click="toggleSubject(s)"
            >{{ s }}</button>
          </div>
        </div>
      </div>

      <div class="dialog-footer">
        <button class="btn-cancel" @click="emit('close')">取消</button>
        <button class="btn-save" @click="onSave" :disabled="!form.examName.trim() || form.subjects.length === 0">保存</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.edit-overlay {
  position: fixed; top: 0; left: 0; right: 0; bottom: 0;
  background: rgba(0,0,0,0.4); z-index: 1000;
  display: flex; align-items: center; justify-content: center;
  opacity: 0; pointer-events: none; transition: opacity 0.2s;
}
.edit-overlay.show { opacity: 1; pointer-events: auto; }
.edit-dialog {
  background: var(--bg-card); border-radius: 12px; width: 480px; max-width: 90vw;
  max-height: 85vh; overflow: hidden; display: flex; flex-direction: column;
}
.dialog-header {
  display: flex; justify-content: space-between; align-items: center;
  padding: 16px 20px; border-bottom: 1px solid var(--gray-200);
}
.dialog-header h3 { font-size: 16px; font-weight: 600; }
.close-btn {
  border: none; background: none; font-size: 24px; cursor: pointer; color: var(--gray-400);
  padding: 0; line-height: 1;
}
.dialog-body { padding: 20px; overflow-y: auto; flex: 1; }
.form-row { margin-bottom: 16px; }
.form-row label { display: block; font-size: 13px; font-weight: 500; margin-bottom: 6px; color: var(--gray-600); }
.form-row input, .form-row select {
  width: 100%; padding: 8px 12px; border: 1px solid var(--gray-300);
  border-radius: 6px; font-size: 14px; box-sizing: border-box;
}
.form-row input:focus, .form-row select:focus { outline: none; border-color: var(--primary, #3b82f6); }
.subject-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.chip {
  padding: 6px 14px; border: 1px solid var(--gray-300); border-radius: 20px;
  background: var(--bg-card); cursor: pointer; font-size: 13px; transition: all 0.15s;
}
.chip.active { background: var(--primary); color: white; border-color: var(--primary); }
.dialog-footer {
  display: flex; justify-content: flex-end; gap: 10px;
  padding: 16px 20px; border-top: 1px solid var(--gray-200);
}
.btn-cancel, .btn-save {
  padding: 8px 20px; border-radius: 6px; font-size: 14px; cursor: pointer; border: none;
}
.btn-cancel { background: var(--gray-100); color: var(--gray-600); }
.btn-save { background: #3b82f6; color: white; }
.btn-save:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
