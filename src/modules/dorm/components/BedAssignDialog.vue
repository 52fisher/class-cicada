<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import { useStudentStore } from '../../../shared/store/useStudentStore'
import type { DormBed } from '../../../shared/types/common'
import type { Student } from '../../../shared/types/student'
import { toLocalDateString } from '../../../shared/utils/formatHelper'
import { matchQuery } from '../../../shared/utils/pinyinSearch'

const props = defineProps<{
  visible: boolean
  bed: DormBed | null
  buildingGender: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'assign', data: { studentName: string; idNumber: string; classNo: string; checkInDate: string }): void
  (e: 'unassign'): void
}>()

const studentStore = useStudentStore()
const form = ref({ studentName: '', idNumber: '', classNo: '', checkInDate: toLocalDateString() })
const query = ref('')
const showPicker = ref(false)

watch(function() { return props.visible }, function(v) {
  if (v && props.bed) {
    form.value = {
      studentName: props.bed.studentName,
      idNumber: props.bed.idNumber,
      classNo: props.bed.classNo,
      checkInDate: props.bed.checkInDate || toLocalDateString()
    }
    studentStore.init()
  }
}, { immediate: true })

const matchedStudents = computed(function() {
  const q = query.value.trim().toLowerCase()
  let list = studentStore.students.filter(function(s) {
    // 楼栋性别过滤
    if (props.buildingGender && s.gender && s.gender !== props.buildingGender) return false
    return true
  })
  if (q) {
    list = list.filter(function(s) {
      // 支持拼音首字母：如 "abdl" 匹配 "阿不都拉"
      return matchQuery(q, s.name, s.idNumber)
    })
  }
  return list.slice(0, 50)
})

function pickStudent(s: Student) {
  form.value.studentName = s.name
  form.value.idNumber = s.idNumber
  form.value.classNo = s.classNo || ''
  showPicker.value = false
  query.value = ''
}

function onSave() {
  emit('assign', { ...form.value })
}
</script>

<template>
  <div class="edit-overlay" :class="{ show: props.visible }" @click="emit('close')">
    <div class="edit-dialog" @click.stop>
      <div class="dialog-header">
        <h3>床位分配</h3>
        <button class="close-btn" @click="emit('close')">&times;</button>
      </div>
      <div class="dialog-body">
        <div class="form-row" v-if="bed">
          <label>床位信息</label>
          <div class="bed-info">床号 {{ bed.bedNo }}</div>
        </div>
        <div class="form-row">
          <label>学生姓名</label>
          <div class="input-wrap">
            <input type="text" v-model="form.studentName" @focus="showPicker = true" placeholder="点击选择或手动输入">
            <button type="button" class="pick-btn" @click="showPicker = !showPicker">选择学生</button>
          </div>
          <div class="student-picker" v-if="showPicker">
            <input type="text" v-model="query" placeholder="搜索姓名或学籍号（支持拼音首字母）" class="picker-search">
            <div class="student-list">
              <div v-for="s in matchedStudents" :key="s.idNumber" class="student-item" @click="pickStudent(s)">
                <span class="s-name">{{ s.name }}</span>
                <span class="s-gender">{{ s.gender }}</span>
                <span class="s-class">{{ s.classNo || '' }}</span>
              </div>
              <div class="empty-hint" v-if="matchedStudents.length === 0">无匹配学生</div>
            </div>
          </div>
        </div>
        <div class="form-row">
          <label>学籍号</label>
          <input type="text" v-model="form.idNumber">
        </div>
        <div class="form-row">
          <label>班级</label>
          <input type="text" v-model="form.classNo">
        </div>
        <div class="form-row">
          <label>入住日期</label>
          <input type="date" v-model="form.checkInDate">
        </div>
      </div>
      <div class="dialog-footer">
        <button class="btn-unassign" v-if="bed?.studentName" @click="emit('unassign')">清空</button>
        <button class="btn-cancel" @click="emit('close')">取消</button>
        <button class="btn-save" @click="onSave" :disabled="!form.studentName.trim()">保存</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.edit-overlay { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.4); z-index: 1000; display: flex; align-items: center; justify-content: center; opacity: 0; pointer-events: none; transition: opacity 0.2s; }
.edit-overlay.show { opacity: 1; pointer-events: auto; }
.edit-dialog { background: var(--bg-card); border-radius: 12px; width: 460px; max-width: 90vw; max-height: 85vh; overflow: hidden; display: flex; flex-direction: column; }
.dialog-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid var(--gray-200); }
.dialog-header h3 { font-size: 16px; font-weight: 600; }
.close-btn { border: none; background: none; font-size: 24px; cursor: pointer; color: var(--gray-400); padding: 0; line-height: 1; }
.dialog-body { padding: 20px; overflow-y: auto; flex: 1; }
.form-row { margin-bottom: 14px; }
.form-row label { display: block; font-size: 13px; font-weight: 500; margin-bottom: 6px; color: var(--gray-600); }
.form-row input { width: 100%; padding: 8px 12px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; box-sizing: border-box; }
.input-wrap { display: flex; gap: 8px; }
.input-wrap input { flex: 1; }
.pick-btn { padding: 8px 14px; background: var(--gray-100); border: 1px solid var(--gray-300); border-radius: 6px; font-size: 13px; cursor: pointer; white-space: nowrap; }
.bed-info { font-size: 14px; color: var(--gray-600); background: var(--gray-50); padding: 8px 12px; border-radius: 6px; }
.student-picker { margin-top: 8px; border: 1px solid var(--gray-200); border-radius: 6px; overflow: hidden; }
.picker-search { width: 100%; padding: 8px 12px; border: none; border-bottom: 1px solid var(--gray-200); font-size: 13px; box-sizing: border-box; }
.picker-search:focus { outline: none; }
.student-list { max-height: 220px; overflow-y: auto; }
.student-item { display: flex; gap: 12px; align-items: center; padding: 8px 12px; cursor: pointer; }
.student-item:hover { background: var(--gray-50); }
.s-name { font-weight: 600; min-width: 60px; }
.s-gender { font-size: 12px; color: var(--gray-500); min-width: 30px; }
.s-class { font-size: 12px; color: var(--gray-500); }
.empty-hint { text-align: center; color: var(--gray-400); padding: 16px; font-size: 13px; }
.dialog-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 16px 20px; border-top: 1px solid var(--gray-200); }
.btn-cancel, .btn-save, .btn-unassign { padding: 8px 16px; border-radius: 6px; font-size: 14px; cursor: pointer; border: none; }
.btn-cancel { background: var(--gray-100); color: var(--gray-600); }
.btn-save { background: var(--primary); color: white; }
.btn-unassign { background: var(--danger-light); color: var(--danger); }
.btn-save:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
