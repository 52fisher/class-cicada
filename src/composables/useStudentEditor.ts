import { computed } from 'vue'
import { useStudentStore } from '../shared/store/useStudentStore'
import { getPredictions } from '../shared/utils/formatHelper'
import { calcPerCapitaIncome, extractBirthFromId, extractGenderFromId } from '../shared/utils/formatHelper'
import type { PredictionResult } from '../shared/types/student'

/**
 * 业务组合函数：封装学生编辑相关的计算和操作逻辑
 */
export function useStudentEditor() {
  const store = useStudentStore()

  /** 当前学生的智能预测数据 */
  const predictions = computed<PredictionResult | null>(function() {
    const student = store.currentStudent
    if (!student) return null
    return getPredictions(student, store.familyInfo)
  })

  /** 当前学生人均年收入 */
  const perCapitaIncome = computed(function() {
    const student = store.currentStudent
    if (!student) return 0
    return calcPerCapitaIncome(student)
  })

  /** 家庭成员数 */
  const memberCount = computed(function() {
    const student = store.currentStudent
    if (!student) return 0
    return student.familyMembers.filter(function(m) { return m.name }).length
  })

  /** 家庭总收入 */
  const totalIncome = computed(function() {
    const student = store.currentStudent
    if (!student) return 0
    return student.familyMembers.reduce(function(sum, m) { return sum + (parseFloat(m.annualIncome) || 0) }, 0)
  })

  /** 应用单条基本信息预测 */
  function applyPredBasic(index: number) {
    if (!predictions.value || !predictions.value.basic[index]) return
    const p = predictions.value.basic[index]
    store.updateField(p.field, p.value)
    store.showToast('已应用预测: ' + p.field + ' = ' + p.value, 'success')
  }

  /** 应用单条家庭成员预测 */
  function applyPredMember(index: number) {
    if (!predictions.value || !predictions.value.members[index]) return
    const mp = predictions.value.members[index]
    const student = store.currentStudent
    if (!student) return
    const member = student.familyMembers[mp.memberIdx]
    if (!member) return
    Object.keys(mp.fields).forEach(function(k) {
      ;(member as Record<string, unknown>)[k] = (mp.fields as Record<string, unknown>)[k]
    })
    store.triggerAutoSave()
    store.showToast('已应用家庭成员预测', 'success')
  }

  /** 一键应用全部预测 */
  function applyAllPredictions() {
    const student = store.currentStudent
    if (!student) return
    const preds = getPredictions(student, store.familyInfo)
    if (!preds) return
    preds.basic.forEach(function(p) { store.updateField(p.field, p.value) })
    preds.members.forEach(function(mp) {
      const member = student.familyMembers[mp.memberIdx]
      if (!member) return
      Object.keys(mp.fields).forEach(function(k) {
        ;(member as Record<string, unknown>)[k] = (mp.fields as Record<string, unknown>)[k]
      })
    })
    store.triggerAutoSave()
    store.showToast('已应用全部预测', 'success')
  }

  /** 从身份证提取出生年月 */
  function autoFillBirth() {
    const student = store.currentStudent
    if (!student) return
    const birth = extractBirthFromId(student.idNumber)
    if (birth) {
      store.updateField('birthDate', birth)
      store.showToast('已从身份证提取birthDate: ' + birth, 'success')
    }
  }

  /** 从身份证提取性别和出生年月 */
  function autoFillFromId() {
    const student = store.currentStudent
    if (!student) return
    const birth = extractBirthFromId(student.idNumber)
    const gender = extractGenderFromId(student.idNumber)
    if (birth) store.updateField('birthDate', birth)
    if (gender) store.updateField('gender', gender)
    store.showToast('已从身份证提取性别和出生年月', 'success')
  }

  return {
    predictions, perCapitaIncome, memberCount, totalIncome,
    applyPredBasic, applyPredMember, applyAllPredictions,
    autoFillBirth, autoFillFromId
  }
}
