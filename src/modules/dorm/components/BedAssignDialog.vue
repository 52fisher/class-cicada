<script setup lang="ts">
import { ref, watch, computed, nextTick } from 'vue'
import { useStudentStore } from '../../../shared/store/useStudentStore'
import { useDormStore } from '../store/useDormStore'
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
const dormStore = useDormStore()

const form = ref({ studentName: '', idNumber: '', classNo: '', checkInDate: toLocalDateString() })
/** 下拉是否展开 */
const open = ref(false)
/** 用户正在输入的关键词（只取输入行为，不拿已有姓名当筛选词） */
const typed = ref('')
/** 键盘高亮项 */
const activeIdx = ref(0)
const inputEl = ref<HTMLInputElement>()
const listEl = ref<HTMLUListElement>()

watch(function () { return props.visible }, function (v) {
  if (v && props.bed) {
    form.value = {
      studentName: props.bed.studentName,
      idNumber: props.bed.idNumber,
      classNo: props.bed.classNo,
      checkInDate: props.bed.checkInDate || toLocalDateString()
    }
    open.value = false
    typed.value = ''
    activeIdx.value = 0
    studentStore.init()
  } else if (!v) {
    open.value = false
    typed.value = ''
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

function locatedAt(s: Student): string {
  const b = elsewhere.value.get(s.idNumber || 'name:' + s.name)
  return b ? bedLocation(b) : ''
}

const matchedStudents = computed(function () {
  const q = typed.value.trim().toLowerCase()
  let list = studentStore.students.filter(function (s) {
    if (props.buildingGender && s.gender && s.gender !== props.buildingGender) return false
    return true
  })
  if (q) {
    list = list.filter(function (s) {
      // 支持拼音首字母：如 "abdl" 匹配 "阿不都拉"
      return matchQuery(q, s.name, s.idNumber, s.classNo)
    })
  }
  // 已在其他床位的学生排在后面，避免误选
  const sorted = list.slice().sort(function (a, b) {
    const la = locatedAt(a) ? 1 : 0
    const lb = locatedAt(b) ? 1 : 0
    return la - lb
  })
  return sorted.slice(0, 80)
})

/** 输入框下方提示 */
const hintText = computed(function () {
  if (!open.value) return ''
  const q = typed.value.trim()
  if (!q) return ''
  const exact = studentStore.students.some(function (s) { return s.name === q })
  if (exact) return ''
  if (matchedStudents.value.length === 0) return '名单里没有「' + q + '」，保存时按手填姓名记录'
  return ''
})

const assignedHint = computed(function () {
  if (!form.value.idNumber) return ''
  const s = studentStore.students.find(function (x) { return x.idNumber === form.value.idNumber })
  if (!s) return ''
  const loc = locatedAt(s)
  return loc ? '该生现住 ' + loc + '，保存后将自动从原床位移出' : ''
})

function onFocus() {
  open.value = true
  typed.value = ''
  activeIdx.value = 0
}

function onInput() {
  typed.value = form.value.studentName
  open.value = true
  activeIdx.value = 0
  // 手动改名后，旧的学籍号/班级不再可信
  const hit = studentStore.students.find(function (s) { return s.name === form.value.studentName })
  if (hit) {
    form.value.idNumber = hit.idNumber || ''
    form.value.classNo = hit.classNo || ''
  }
}

function onBlur() {
  // 延迟关闭，留出点击选项的时间（选项用 mousedown.prevent 已提前处理）
  window.setTimeout(function () {
    open.value = false
    typed.value = ''
    autoFillByName()
  }, 120)
}

function autoFillByName() {
  const name = form.value.studentName.trim()
  if (!name) return
  const hits = studentStore.students.filter(function (s) { return s.name === name })
  if (hits.length === 1) {
    form.value.idNumber = hits[0].idNumber || ''
    form.value.classNo = hits[0].classNo || ''
  }
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (open.value) { open.value = false; typed.value = '' } else { emit('close') }
    return
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    if (!open.value) { open.value = true; return }
    const total = matchedStudents.value.length
    if (!total) return
    const delta = e.key === 'ArrowDown' ? 1 : -1
    activeIdx.value = (activeIdx.value + delta + total) % total
    scrollActiveIntoView()
    return
  }
  if (e.key === 'Enter') {
    if (open.value && matchedStudents.value.length) {
      e.preventDefault()
      pickStudent(matchedStudents.value[Math.min(activeIdx.value, matchedStudents.value.length - 1)])
    }
  }
}

function scrollActiveIntoView() {
  nextTick(function () {
    const root = listEl.value
    if (!root) return
    const el = root.querySelector('.combo-item.active') as HTMLElement | null
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' })
  })
}

function pickStudent(s: Student) {
  form.value.studentName = s.name
  form.value.idNumber = s.idNumber || ''
  form.value.classNo = s.classNo || ''
  form.value.checkInDate = form.value.checkInDate || toLocalDateString()
  open.value = false
  typed.value = ''
}

function clearName() {
  form.value.studentName = ''
  form.value.idNumber = ''
  form.value.classNo = ''
  typed.value = ''
  open.value = true
  inputEl.value?.focus()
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
          <div class="combo" :class="{ open }">
            <input
              ref="inputEl"
              class="combo-input"
              type="text"
              v-model="form.studentName"
              autocomplete="off"
              placeholder="点击选择，或输入姓名 / 拼音首字母筛选"
              @focus="onFocus"
              @input="onInput"
              @keydown="onKeydown"
              @blur="onBlur"
            >
            <button v-if="form.studentName" type="button" class="combo-clear" title="清空姓名" @mousedown.prevent @click="clearName">×</button>
            <span class="combo-arrow">▾</span>

            <ul class="combo-list" v-if="open" ref="listEl">
              <li
                v-for="(s, i) in matchedStudents"
                :key="s.idNumber || s.name"
                class="combo-item"
                :class="{ active: i === activeIdx }"
                @mousedown.prevent="pickStudent(s)"
                @mousemove="activeIdx = i"
              >
                <span class="ci-name">{{ s.name }}</span>
                <span class="ci-meta">{{ s.gender }}<template v-if="s.classNo"> · {{ s.classNo }}</template></span>
                <span class="ci-tag" v-if="locatedAt(s)">{{ locatedAt(s) }}</span>
              </li>
              <li class="combo-empty" v-if="matchedStudents.length === 0">没有匹配的学生</li>
              <li class="combo-foot" v-if="matchedStudents.length > 0">共 {{ matchedStudents.length }} 人 · ↑↓ 选择 · Enter 确认</li>
            </ul>
          </div>
          <p class="combo-hint" v-if="hintText">{{ hintText }}</p>
          <p class="combo-hint warn" v-if="assignedHint">{{ assignedHint }}</p>
          <p class="combo-hint" v-else-if="!hintText && open && buildingGender">仅显示{{ buildingGender }}生</p>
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

/* ===== 单框下拉选择（点击即展开，输入即筛选） ===== */
.combo { position: relative; }
.combo-input { padding-right: 52px; }
.combo-input:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 2px var(--primary-light); }
.combo-arrow { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); color: var(--gray-400); font-size: 11px; pointer-events: none; }
.combo-clear { position: absolute; right: 28px; top: 50%; transform: translateY(-50%); border: none; background: none; color: var(--gray-400); font-size: 15px; line-height: 1; padding: 2px 4px; cursor: pointer; border-radius: 4px; }
.combo-clear:hover { color: var(--danger); background: var(--gray-100); }
.combo-list { position: absolute; z-index: 20; left: 0; right: 0; top: calc(100% + 4px); margin: 0; padding: 4px 0; list-style: none; background: var(--bg-card); border: 1px solid var(--gray-200); border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,0.12); max-height: 258px; overflow-y: auto; }
.combo-item { display: flex; align-items: center; gap: 8px; padding: 7px 12px; cursor: pointer; font-size: 13px; line-height: 1.3; }
.combo-item.active { background: var(--primary-light); }
.ci-name { font-weight: 600; font-size: 13px; color: var(--text); }
.ci-meta { font-size: 12px; color: var(--gray-500); }
.ci-tag { margin-left: auto; font-size: 11px; color: var(--gray-500); background: var(--gray-100); border-radius: 10px; padding: 1px 7px; white-space: nowrap; }
.combo-empty { padding: 14px; text-align: center; font-size: 12px; color: var(--gray-400); }
.combo-foot { position: sticky; bottom: -4px; padding: 6px 12px; font-size: 11px; color: var(--gray-400); background: var(--bg-card); border-top: 1px solid var(--gray-100); }
.combo-hint { margin: 6px 0 0; font-size: 12px; color: var(--gray-500); }
.combo-hint.warn { color: var(--warning, #b45309); }

.dialog-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 16px 20px; border-top: 1px solid var(--gray-200); }
.btn-cancel, .btn-save, .btn-unassign { padding: 8px 16px; border-radius: 6px; font-size: 14px; cursor: pointer; border: none; }
.btn-cancel { background: var(--gray-100); color: var(--gray-600); }
.btn-save { background: var(--primary); color: white; }
.btn-unassign { background: var(--danger-light); color: var(--danger); margin-right: auto; }
.btn-save:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
