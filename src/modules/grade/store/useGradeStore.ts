import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Exam, ScoreRecord } from '../../../shared/types/common'
import type { Student } from '../../../shared/types/student'
import type { ImportedScoreRow } from '../utils/scoreImport'
import { STORAGE_KEYS, AUTOSAVE_INTERVAL, DEFAULT_SUBJECTS, GRADE_SUBJECT_RULES } from '../../../shared/types/constant'
import { saveModuleData, loadModuleData } from '../../../shared/utils/storage'
import { normalizeExam } from '../../../shared/utils/migrate'
import { matchQuery } from '../../../shared/utils/pinyinSearch'

/** 根据年级返回可用科目（剔除该年级不考的科目） */
export function getSubjectsForGrade(grade: string): string[] {
  const hidden = GRADE_SUBJECT_RULES[grade] || []
  return DEFAULT_SUBJECTS.filter(function(s) { return !hidden.includes(s) })
}

/** 计算单条记录的总分和平均分 */
export function calcRecord(r: ScoreRecord, subjects: string[]): ScoreRecord {
  let total = 0
  let count = 0
  for (const s of subjects) {
    const v = r.scores[s]
    if (typeof v === 'number' && !isNaN(v)) {
      total += v
      count++
    }
  }
  r.total = Math.round(total * 100) / 100
  r.avg = count > 0 ? Math.round((total / count) * 100) / 100 : 0
  return r
}

/** 重新计算排名（班排名 + 年级排名） */
export function recalcRanks(records: ScoreRecord[]): void {
  // 年级排名
  const sorted = [...records].sort(function(a, b) { return b.total - a.total })
  const gradeRankMap = new Map<string, number>()
  sorted.forEach(function(r, i) {
    gradeRankMap.set(r.idNumber || r.studentName, i + 1)
  })
  // 班排名：按班级分组（班级归一化，"7班"/"07"/"7" 视为同一班）
  const classMap = new Map<string, ScoreRecord[]>()
  for (const r of records) {
    const cls = classNum(r.classNo) || (r.classNo ? 'raw:' + r.classNo : 'raw:无班级')
    if (!classMap.has(cls)) classMap.set(cls, [])
    classMap.get(cls)!.push(r)
  }
  const classRankMap = new Map<string, number>()
  classMap.forEach(function(list) {
    list.sort(function(a, b) { return b.total - a.total })
    list.forEach(function(r, i) {
      classRankMap.set(r.idNumber || r.studentName, i + 1)
    })
  })
  // 写回
  for (const r of records) {
    const key = r.idNumber || r.studentName
    r.gradeRank = gradeRankMap.get(key) || 0
    r.classRank = classRankMap.get(key) || 0
  }
}

/** 班级归一化：取数字部分比较（"07" / "7班" / "7" 视为同班） */
function classNum(classNo: string): string {
  const m = String(classNo || '').match(/\d+/)
  return m ? String(parseInt(m[0], 10)) : ''
}

/** 按当前记录顺序重编序号 1..n（保证连续，不出现 1/3/5 跳号） */
function reindexSeq(records: ScoreRecord[]): void {
  records.forEach(function(r, i) { r.seq = i + 1 })
}

/** 按系统学生顺序重排记录并重编序号（系统内不存在的记录排到末尾） */
function reorderByStudents(records: ScoreRecord[], students: Student[]): void {
  const order = new Map<string, number>()
  students.forEach(function(s, i) { if (s.idNumber) order.set(s.idNumber, i) })
  records.sort(function(a, b) {
    const ia = order.has(a.idNumber) ? order.get(a.idNumber)! : Number.MAX_SAFE_INTEGER
    const ib = order.has(b.idNumber) ? order.get(b.idNumber)! : Number.MAX_SAFE_INTEGER
    return ia - ib
  })
  reindexSeq(records)
}

/** 按考试年级筛出参与学生（年级为空或都未填年级时用全部） */
function studentsForExam(students: Student[], grade: string): Student[] {
  if (!grade) return students.slice()
  const matched = students.filter(function(s) { return !s.grade || s.grade === grade })
  return matched.length > 0 ? matched : students.slice()
}

export const useGradeStore = defineStore('grade', function() {
  const exams = ref<Exam[]>([])
  const currentExamId = ref('')
  const searchQuery = ref('')

  const currentExam = computed(function() {
    return exams.value.find(function(e) { return e.id === currentExamId.value }) || null
  })

  const filteredRecords = computed(function() {
    const ex = currentExam.value
    if (!ex) return []
    const q = searchQuery.value
    if (!q.trim()) return ex.records
    return ex.records.filter(function(r) {
      // 支持拼音首字母（学生姓名/班级）
      return matchQuery(q, r.studentName, r.idNumber, r.classNo)
    })
  })

  const stats = computed(function() {
    const ex = currentExam.value
    if (!ex || ex.records.length === 0) {
      return { total: 0, avgTotal: 0, maxTotal: 0, minTotal: 0, passRate: 0, subjectAvgs: {} as Record<string, number> }
    }
    const records = ex.records
    let sumTotal = 0
    let maxT = -Infinity
    let minT = Infinity
    let passCount = 0
    const subjectSums: Record<string, number> = {}
    const subjectCounts: Record<string, number> = {}
    for (const r of records) {
      sumTotal += r.total
      if (r.total > maxT) maxT = r.total
      if (r.total < minT) minT = r.total
      if (r.avg >= 60) passCount++
      for (const s of ex.subjects) {
        const v = r.scores[s]
        if (typeof v === 'number' && !isNaN(v)) {
          subjectSums[s] = (subjectSums[s] || 0) + v
          subjectCounts[s] = (subjectCounts[s] || 0) + 1
        }
      }
    }
    const subjectAvgs: Record<string, number> = {}
    for (const s of ex.subjects) {
      const c = subjectCounts[s] || 0
      subjectAvgs[s] = c > 0 ? Math.round((subjectSums[s] / c) * 100) / 100 : 0
    }
    return {
      total: records.length,
      avgTotal: Math.round((sumTotal / records.length) * 100) / 100,
      maxTotal: maxT,
      minTotal: minT,
      passRate: Math.round((passCount / records.length) * 1000) / 10,
      subjectAvgs
    }
  })

  function init() {
    const data = loadModuleData<Exam[]>(STORAGE_KEYS.grade)
    if (data && data.length > 0) {
      exams.value = data.map(function(e) { return normalizeExam(e) })
      if (exams.value.length > 0) currentExamId.value = exams.value[0].id
    }
  }

  function selectExam(id: string) {
    currentExamId.value = id
  }

  function addExam(name: string, grade: string, date: string, subjects: string[]): Exam {
    const ex: Exam = {
      id: 'exam_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      examName: name,
      grade: grade,
      examDate: date,
      subjects: subjects,
      records: []
    }
    exams.value.unshift(ex)
    currentExamId.value = ex.id
    triggerAutoSave()
    return ex
  }

  function updateExamMeta(id: string, name: string, grade: string, date: string, subjects: string[]) {
    const ex = exams.value.find(function(e) { return e.id === id })
    if (!ex) return
    ex.examName = name
    ex.grade = grade
    ex.examDate = date
    ex.subjects = subjects
    // 移除不在新科目列表中的分数
    for (const r of ex.records) {
      for (const key of Object.keys(r.scores)) {
        if (!subjects.includes(key)) delete r.scores[key]
      }
      calcRecord(r, subjects)
    }
    recalcRanks(ex.records)
    triggerAutoSave()
  }

  function deleteExam(id: string) {
    const idx = exams.value.findIndex(function(e) { return e.id === id })
    if (idx < 0) return
    exams.value.splice(idx, 1)
    if (currentExamId.value === id) {
      currentExamId.value = exams.value.length > 0 ? exams.value[0].id : ''
    }
    triggerAutoSave()
  }

  function setRecords(examId: string, records: ScoreRecord[]) {
    const ex = exams.value.find(function(e) { return e.id === examId })
    if (!ex) return
    for (const r of records) calcRecord(r, ex.subjects)
    recalcRanks(records)
    reindexSeq(records)
    ex.records = records
    triggerAutoSave()
  }

  function updateRecord(examId: string, index: number, record: ScoreRecord) {
    const ex = exams.value.find(function(e) { return e.id === examId })
    if (!ex || index < 0 || index >= ex.records.length) return
    calcRecord(record, ex.subjects)
    ex.records[index] = record
    recalcRanks(ex.records)
    triggerAutoSave()
  }

  function addRecord(examId: string, record: ScoreRecord) {
    const ex = exams.value.find(function(e) { return e.id === examId })
    if (!ex) return
    calcRecord(record, ex.subjects)
    ex.records.push(record)
    reindexSeq(ex.records)
    recalcRanks(ex.records)
    triggerAutoSave()
  }

  function deleteRecord(examId: string, index: number) {
    const ex = exams.value.find(function(e) { return e.id === examId })
    if (!ex || index < 0 || index >= ex.records.length) return
    ex.records.splice(index, 1)
    reindexSeq(ex.records)
    recalcRanks(ex.records)
    triggerAutoSave()
  }

  /**
   * 按系统学生名单补齐成绩记录（新建考试 / 进入成绩录入时调用）
   * - 只补该考试年级的学生，已存在的不重复添加
   * - 记录按系统学生顺序排列，序号统一重排 1..n（修复原「1、3、5」跳号）
   * @returns 本次新增人数
   */
  function ensureAllStudents(examId: string, students: Student[]): number {
    const ex = exams.value.find(function(e) { return e.id === examId })
    if (!ex) return 0
    const pool = studentsForExam(students, ex.grade)
    const existing = new Set<string>()
    for (const r of ex.records) { if (r.idNumber) existing.add(r.idNumber) }
    let added = 0
    for (const s of pool) {
      if (!s.idNumber || existing.has(s.idNumber)) continue
      ex.records.push({
        seq: 0,
        studentName: s.name,
        idNumber: s.idNumber,
        grade: s.grade || ex.grade,
        classNo: s.classNo || '',
        scores: {},
        total: 0,
        avg: 0,
        classRank: 0,
        gradeRank: 0
      })
      existing.add(s.idNumber)
      added++
    }
    reorderByStudents(ex.records, pool)
    recalcRanks(ex.records)
    triggerAutoSave()
    return added
  }

  /**
   * 用导入数据填充成绩（学籍号优先；无学籍号按姓名 + 班级归一化匹配）
   * - 系统内不存在的学生：跳过并计入 unmatched（不新增记录）
   * - 同名且班级无法唯一确定：计入 conflicts
   * - 只写入本场考试启用的科目
   */
  function importScores(examId: string, rows: ImportedScoreRow[]): {
    matched: number; unmatched: string[]; conflicts: string[]; emptyCount: number
  } {
    const ex = exams.value.find(function(e) { return e.id === examId })
    if (!ex) return { matched: 0, unmatched: [], conflicts: [], emptyCount: 0 }

    const byId = new Map<string, ScoreRecord>()
    const byName = new Map<string, ScoreRecord[]>()
    for (const r of ex.records) {
      if (r.idNumber) byId.set(r.idNumber, r)
      const list = byName.get(r.studentName) || []
      list.push(r)
      byName.set(r.studentName, list)
    }

    let matched = 0
    const unmatched: string[] = []
    const conflicts: string[] = []

    for (const row of rows) {
      let target: ScoreRecord | null = null
      if (row.idNumber && byId.has(row.idNumber)) {
        target = byId.get(row.idNumber)!
      } else {
        const list = byName.get(row.name) || []
        if (list.length === 1) {
          target = list[0]
        } else if (list.length > 1) {
          const cn = classNum(row.classNo)
          const sameClass = cn ? list.filter(function(r) { return classNum(r.classNo) === cn }) : []
          if (sameClass.length === 1) target = sameClass[0]
          else conflicts.push(row.name + (row.classNo ? '（' + row.classNo + '）' : ''))
        }
      }
      if (!target) {
        unmatched.push(row.name + (row.classNo ? '（' + row.classNo + '）' : ''))
        continue
      }
      for (const s of Object.keys(row.scores)) {
        if (ex.subjects.indexOf(s) >= 0) target.scores[s] = row.scores[s]
      }
      matched++
    }

    for (const r of ex.records) calcRecord(r, ex.subjects)
    recalcRanks(ex.records)
    const emptyCount = ex.records.filter(function(r) { return Object.keys(r.scores).length === 0 }).length
    triggerAutoSave()
    return { matched, unmatched, conflicts, emptyCount }
  }

  // ===== 自动保存 =====
  let autoSaveTimer: ReturnType<typeof setInterval> | null = null

  function triggerAutoSave() {
    saveModuleData(STORAGE_KEYS.grade, exams.value)
  }

  function startAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    autoSaveTimer = setInterval(function() {
      saveModuleData(STORAGE_KEYS.grade, exams.value)
    }, AUTOSAVE_INTERVAL)
    window.addEventListener('beforeunload', triggerAutoSave)
  }

  function stopAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    window.removeEventListener('beforeunload', triggerAutoSave)
  }

  return {
    exams, currentExamId, searchQuery,
    currentExam, filteredRecords, stats,
    init, selectExam, addExam, updateExamMeta, deleteExam,
    setRecords, updateRecord, addRecord, deleteRecord,
    ensureAllStudents, importScores,
    startAutoSave, stopAutoSave, triggerAutoSave
  }
})
