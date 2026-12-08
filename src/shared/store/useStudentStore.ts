import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Student, FamilyInfo } from '../types/student'
import type { ModalConfig, ToastType } from '../types/common'
import { AUTOSAVE_INTERVAL, FAMILY_MEMBER_MAX } from '../types/constant'
import { loadStudents, saveStudentData, getEmbeddedData, resetAllData, deriveFamilyInfo } from '../utils/storage'
import { getStudentStatus } from '../utils/formatHelper'
import { matchQuery } from '../utils/pinyinSearch'
import { useUIStore } from './useUIStore'

/**
 * 统一学生数据store — 全模块共享的唯一数据源（v4：英文 key，中文表头见 studentSchema）
 * 学生基础信息 + 家庭信息 合并为同一条记录存储；familyInfo 为派生视图（兼容旧逻辑）
 */
export const useStudentStore = defineStore('studentCore', function() {
  const ui = useUIStore()

  const students = ref<Student[]>([])
  const currentIndex = ref(0)
  const currentTab = ref<'basic' | 'family' | 'template'>('basic')
  const searchQuery = ref('')

  const currentStudent = computed(function() { return students.value[currentIndex.value] })

  /** 家庭信息派生视图（v4：由学生记录生成） */
  const familyInfo = computed<FamilyInfo[]>(function() { return deriveFamilyInfo(students.value) })

  const filteredStudents = computed(function() {
    const query = searchQuery.value
    if (!query.trim()) return students.value.map(function(s, i) { return { s, i } })
    return students.value.map(function(s, i) { return { s, i } }).filter(function(item) {
      // 支持拼音首字母：如 "abdl" 匹配 "阿不都拉"
      return matchQuery(query, item.s.name, item.s.idNumber, item.s.seq)
    })
  })

  const stats = computed(function() {
    const result = { complete: 0, partial: 0, empty: 0, total: students.value.length }
    students.value.forEach(function(s) {
      result[getStudentStatus(s)]++
    })
    return result
  })

  /** 初始化：加载 v4 学生数组（旧 v3 中文 key 自动迁移） */
  function init() {
    students.value = loadStudents()
  }

  function selectStudent(index: number) {
    if (index < 0 || index >= students.value.length) return
    currentIndex.value = index
  }

  function switchTab(tab: 'basic' | 'family' | 'template') {
    currentTab.value = tab
  }

  function updateField(field: keyof Student, value: string | number) {
    const student = students.value[currentIndex.value]
    if (!student) return
    ;(student as Record<string, unknown>)[field as string] = value
    triggerAutoSave()
  }

  /** 更新家庭成员字段 */
  function updateMemberField(memberIdx: number, field: string, value: string) {
    const student = students.value[currentIndex.value]
    if (!student) return
    const member = student.familyMembers[memberIdx]
    if (!member) return
    ;(member as Record<string, unknown>)[field] = value
    triggerAutoSave()
  }

  /** 为当前学生新增一个空家庭成员（上限 FAMILY_MEMBER_MAX=6） */
  function addMember() {
    const student = students.value[currentIndex.value]
    if (!student) return
    if (student.familyMembers.length >= FAMILY_MEMBER_MAX) return
    student.familyMembers.push({ name: '', age: '', relation: '', workUnit: '', occupation: '', annualIncome: '', health: '' })
    triggerAutoSave()
  }

  /** 移除当前学生最后一个空家庭成员（保留至少 1 个） */
  function removeEmptyMember() {
    const student = students.value[currentIndex.value]
    if (!student) return
    const members = student.familyMembers
    if (members.length <= 1) return
    const last = members[members.length - 1]
    if (last.name) return
    members.pop()
    triggerAutoSave()
  }

  /** 批量填充健康状态 */
  function batchFillHealth() {
    const student = students.value[currentIndex.value]
    if (!student) return 0
    let count = 0
    student.familyMembers.forEach(function(m) { if (m.name && !m.health) { m.health = '健康'; count++ } })
    triggerAutoSave()
    return count
  }

  /** 批量填充职业 */
  function batchFillProfession() {
    const student = students.value[currentIndex.value]
    if (!student) return 0
    let count = 0
    student.familyMembers.forEach(function(m) { if (m.name && !m.occupation) { m.occupation = '农民'; count++ } })
    triggerAutoSave()
    return count
  }

  /** 仅设置学生列表 */
  function setStudents(list: Student[]) {
    students.value = list
    currentIndex.value = 0
    triggerAutoSave()
  }

  /** 同时设置学生数据（统一导入基础信息表 / 备份时使用，v4 一维数组） */
  function setAllData(data: { students: Student[] }) {
    students.value = data.students
    currentIndex.value = 0
    triggerAutoSave()
  }

  function loadFromData(data: { students: Student[] }) {
    setAllData(data)
  }

  function resetToEmbedded() {
    resetAllData()
    const data = getEmbeddedData()
    students.value = data.students
    currentIndex.value = 0
  }

  // ===== Toast/Modal（委托给useUIStore） =====
  function showToast(msg: string, type?: ToastType) { ui.showToast(msg, type) }
  function showModal(config: ModalConfig) { ui.showModal(config) }
  function closeModal() { ui.closeModal() }

  // 兼容旧组件的状态读取
  const toastMessage = computed(function() { return ui.toastMessage })
  const toastType = computed(function() { return ui.toastType })
  const toastVisible = computed(function() { return ui.toastVisible })
  const modalConfig = computed(function() { return ui.modalConfig })
  const modalVisible = computed(function() { return ui.modalVisible })

  // ===== 自动保存 =====
  let autoSaveTimer: ReturnType<typeof setInterval> | null = null

  function triggerAutoSave() {
    saveStudentData(students.value)
  }

  function startAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    autoSaveTimer = setInterval(function() {
      saveStudentData(students.value)
    }, AUTOSAVE_INTERVAL)
    window.addEventListener('beforeunload', triggerAutoSave)
  }

  function stopAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    window.removeEventListener('beforeunload', triggerAutoSave)
  }

  return {
    students, familyInfo, currentIndex, currentTab, searchQuery,
    currentStudent, filteredStudents, stats,
    toastMessage, toastType, toastVisible, modalConfig, modalVisible,
    init, selectStudent, switchTab, updateField, updateMemberField, addMember, removeEmptyMember,
    batchFillHealth, batchFillProfession,
    setStudents, setAllData, loadFromData, resetToEmbedded,
    showToast, showModal, closeModal,
    startAutoSave, stopAutoSave, triggerAutoSave
  }
})
