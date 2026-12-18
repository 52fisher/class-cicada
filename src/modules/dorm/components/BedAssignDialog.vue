<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import { useStudentStore } from '../../../shared/store/useStudentStore'
import { useDormStore } from '../store/useDormStore'
import StudentPicker from '../../../shared/components/common/StudentPicker.vue'
import type { DormBed } from '../../../shared/types/common'
import type { Student } from '../../../shared/types/student'
import { toLocalDateString } from '../../../shared/utils/formatHelper'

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
const dormStore = useDormStore()

const form = ref({ studentName: '', idNumber: '', classNo: '', checkInDate: toLocalDateString() })

watch(function () { return props.visible }, function (v) {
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

/** 其他床位上的学生：idNumber / 姓名 → 床位（用于提示"已住"） */
const elsewhere = computed(function () {
  const map = new Map<string, DormBed>()
  for (const b of dormStore.beds) {
    if (!b.studentName) continue
    if (props.bed && b.id === props.bed.id) continue
    map.set(b.idNumber || 'name:' + b.studentName, b)
  }
  return map
})

function bedLocation(b: DormBed): string {
  const room = dormStore.rooms.find(function (r) { return r.id === b.roomId })
  const bld = room ? dormStore.buildings.find(function (x) { return x.id === room.buildingId }) : null
  return (bld ? bld.name + ' ' : '') + (room ? room.roomNo + '房' : '') + b.bedNo + '床'
}

/** 候选只保留本楼性别（未填性别的学生一律保留，避免漏人） */
function genderFilter(s: Student): boolean {
  if (!props.buildingGender || !s.gender) return true
  return s.gender === props.buildingGender
}

/** 右侧标签：已在其他床位的学生提示所在位置 */
function bedTag(s: Student): string {
  const b = elsewhere.value.get(s.idNumber || 'name:' + s.name)
  return b ? bedLocation(b) : ''
}

const assignedHint = computed(function () {
  if (!form.value.idNumber) return ''
  const s = studentStore.students.find(function (x) { return x.idNumber === form.value.idNumber })
  if (!s) return ''
  const b = elsewhere.value.get(s.idNumber || 'name:' + s.name)
  return b ? '该生现住 ' + bedLocation(b) + '，保存后将自动从原床位移出' : ''
})

function onPickStudent(s: Student) {
  form.value.classNo = s.classNo || ''
  form.value.checkInDate = form.value.checkInDate || toLocalDateString()
}

/** 手填名单外姓名：清掉可能残留的学籍号/班级 */
function onManualName() {
  form.value.idNumber = ''
  form.value.classNo = ''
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
          <StudentPicker
            v-model:id-number="form.idNumber"
            v-model:name="form.studentName"
            :filter="genderFilter"
            :tag="bedTag"
            :tag-warn="function (s) { return !!bedTag(s) }"
            allow-manual
            aria-label="学生姓名"
            placeholder="点击选择，或输入姓名 / 拼音首字母筛选"
            @select="onPickStudent"
            @manual="onManualName"
          />
          <p class="combo-hint warn" v-if="assignedHint">{{ assignedHint }}</p>
          <p class="combo-hint" v-else-if="buildingGender">仅显示{{ buildingGender }}生</p>
        </div>

        <div class="form-row">
          <label>学籍号</label>
          <input type="text" v-model="form.idNumber" placeholder="选择学生后自动带出">
        </div>
        <div class="form-row">
          <label>班级</label>
          <input type="text" v-model="form.classNo" placeholder="选择学生后自动带出">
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
.edit-dialog { background: var(--bg-card); border-radius: 12px; width: 460px; max-width: 90vw; max-height: 85vh; overflow: hidden; display: flex; flex-direction: column; font-size: 13px; }
.dialog-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid var(--gray-200); }
.dialog-header h3 { font-size: 16px; font-weight: 600; }
.close-btn { border: none; background: none; font-size: 24px; cursor: pointer; color: var(--gray-400); padding: 0; line-height: 1; }
.dialog-body { padding: 20px; overflow-y: auto; flex: 1; }
.form-row { margin-bottom: 14px; }
.form-row label { display: block; font-size: 13px; font-weight: 500; margin-bottom: 6px; color: var(--gray-600); }
.form-row input { width: 100%; padding: 8px 12px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 13px; box-sizing: border-box; font-family: inherit; }
.bed-info { font-size: 13px; color: var(--gray-600); background: var(--gray-50); padding: 8px 12px; border-radius: 6px; }

/* 选人弹层层级由公共组件 self 负责（fixed 定位），此处只管提示文案 */
.combo-hint { margin: 6px 0 0; font-size: 12px; color: var(--gray-500); }
.combo-hint.warn { color: var(--warning, #b45309); }

.dialog-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 16px 20px; border-top: 1px solid var(--gray-200); }
.btn-cancel, .btn-save, .btn-unassign { padding: 8px 16px; border-radius: 6px; font-size: 14px; cursor: pointer; border: none; }
.btn-cancel { background: var(--gray-100); color: var(--gray-600); }
.btn-save { background: var(--primary); color: white; }
.btn-unassign { background: var(--danger-light); color: var(--danger); margin-right: auto; }
.btn-save:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
