import { defineStore } from 'pinia'
import { ref } from 'vue'
import { STORAGE_KEYS, AUTOSAVE_INTERVAL } from '../../../shared/types/constant'
import { saveModuleData, loadModuleData } from '../../../shared/utils/storage'
import { toLocalDateTimeString } from '../../../shared/utils/formatHelper'
import type { Student } from '../../../shared/types/student'
import type { ScoreRecord, DormRoom, DormBuilding } from '../../../shared/types/common'
import type { Report, ReportRow, ReportField, ReportListMode, ReportData, LegacyReport } from '../types'
import { migrateReportV1toV2 } from '../types'
import { resolveFieldValue } from '../utils/fieldRegistry'
import { clearReportViewState } from '../utils/reportViewState'
import type { RowContext } from '../utils/fieldRegistry'
import { useStudentStore } from '../../../shared/store/useStudentStore'
import { useClubStore } from '../../club/store/useClubStore'
import { useDormStore } from '../../dorm/store/useDormStore'
import { useSocialSecurityStore } from '../../social-security/store/useSocialSecurityStore'
import { useHygieneStore } from '../../hygiene/store/useHygieneStore'
import { useGradeStore } from '../../grade/store/useGradeStore'

function genId(): string {
  return 'report_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)
}

export const useReportStore = defineStore('report', function() {
  const studentStore = useStudentStore()
  const clubStore = useClubStore()
  const dormStore = useDormStore()
  const ssStore = useSocialSecurityStore()
  const hygStore = useHygieneStore()
  const gradeStore = useGradeStore()

  const reports = ref<Report[]>([])

  function init() {
    const data = loadModuleData<ReportData>(STORAGE_KEYS.report)
    const list = data ? (data.reports || []) : []
    reports.value = list.map(function(r) { return migrateReportV1toV2(r as unknown as LegacyReport) })
  }

  // ===== 报表 CRUD =====
  function createReport(title: string): Report {
    const r: Report = {
      id: genId(),
      title: title || '',
      createdAt: toLocalDateTimeString(),
      updatedAt: toLocalDateTimeString(),
      fields: [],
      studentIds: [],
      listMode: 'system'
    }
    reports.value.push(r)
    triggerAutoSave()
    return r
  }

  function updateReport(id: string, patch: Partial<Report>) {
    const r = reports.value.find(function(x) { return x.id === id })
    if (!r) return
    if ('title' in patch) r.title = patch.title || ''
    if ('listMode' in patch) r.listMode = patch.listMode || 'system'
    if (patch.fields) {
      r.fields = patch.fields.slice()
      // 清理已删除自定义列遗留的数据（孤儿值）
      pruneCustomData(r)
    }
    if (patch.studentIds) r.studentIds = patch.studentIds.slice()
    r.updatedAt = toLocalDateTimeString()
    triggerAutoSave()
  }

  /** 删除自定义列后清理 customData 中不再有对应字段的值 */
  function pruneCustomData(r: Report) {
    const customKeys = new Set(r.fields.filter(function(f) { return f.module === '自定义' }).map(function(f) { return f.key }))
    if (!r.customData) return
    let changed = false
    for (const stuId of Object.keys(r.customData)) {
      const vals = r.customData[stuId]
      for (const k of Object.keys(vals)) {
        if (!customKeys.has(k)) { delete vals[k]; changed = true }
      }
      if (Object.keys(vals).length === 0) { delete r.customData[stuId]; changed = true }
    }
    if (changed && Object.keys(r.customData).length === 0) r.customData = undefined
  }

  /** 设置自定义表头单元格的值（立即持久化） */
  function setCustomValue(reportId: string, studentId: string, key: string, value: string) {
    const r = reports.value.find(function(x) { return x.id === reportId })
    if (!r) return
    if (!r.customData) r.customData = {}
    if (!r.customData[studentId]) r.customData[studentId] = {}
    r.customData[studentId][key] = value
    r.updatedAt = toLocalDateTimeString()
    triggerAutoSave()
  }

  function applyFields(id: string, fields: ReportField[]) {
    updateReport(id, { fields })
  }

  function applyStudents(id: string, studentIds: string[], mode: ReportListMode) {
    updateReport(id, { studentIds, listMode: mode })
  }

  function setStudentId(reportId: string, index: number, newId: string) {
    const r = reports.value.find(function(x) { return x.id === reportId })
    if (!r || index < 0 || index >= r.studentIds.length) return
    r.studentIds[index] = newId
    r.updatedAt = toLocalDateTimeString()
    triggerAutoSave()
  }

  function duplicateReport(id: string): Report | null {
    const src = reports.value.find(function(x) { return x.id === id })
    if (!src) return null
    const copy: Report = {
      id: genId(),
      title: src.title ? src.title + '（副本）' : '',
      createdAt: toLocalDateTimeString(),
      updatedAt: toLocalDateTimeString(),
      fields: src.fields.slice(),
      studentIds: src.studentIds.slice(),
      listMode: src.listMode,
      customData: src.customData
        ? JSON.parse(JSON.stringify(src.customData))
        : undefined
    }
    reports.value.push(copy)
    triggerAutoSave()
    return copy
  }

  function deleteReport(id: string) {
    const idx = reports.value.findIndex(function(x) { return x.id === id })
    if (idx < 0) return
    reports.value.splice(idx, 1)
    clearReportViewState(id)
    triggerAutoSave()
  }

  // ===== 行数据构建（实时匹配） =====

  /**
   * 构建一行学生的解析上下文（各模块数据按身份证号码索引；姓名匹配失败按姓名兜底）
   */
  function buildRowContext(s: Student): RowContext {
    const id = s.idNumber || ''
    const name = s.name || ''

    // 选社团：按学籍号匹配 selection，再按 社团ID/名称 resolve 具体社团
    const sel = clubStore.selections.find(function(x) { return x.idNumber === id || (id === '' && x.studentName === name) }) || null
    let club = null
    if (sel) {
      club = sel.clubId
        ? (clubStore.clubs.find(function(c) { return c.id === sel.clubId }) || null)
        : (sel.clubName ? clubStore.clubs.find(function(c) { return c.name === sel.clubName }) || null : null)
    }

    const dorm = dormStore.beds.find(function(b) { return b.idNumber === id }) || null
    const room = dorm
      ? (dormStore.rooms.find(function(r) { return r.id === dorm.roomId }) || null)
      : null
    const building = room
      ? (dormStore.buildings.find(function(b) { return b.id === room.buildingId }) || null)
      : null
    const ss = ssStore.cards.find(function(c) { return c.idNumber === id }) || null
    const hyg = hygStore.members.find(function(m) { return m.idNumber === id }) || null
    const group = hyg && hyg.groupId
      ? (hygStore.groups.find(function(g) { return g.id === hyg.groupId }) || null)
      : null

    const examById = new Map<string, { recById: Map<string, ScoreRecord> }>()
    for (const ex of gradeStore.exams) {
      const recById = new Map<string, ScoreRecord>()
      for (const rec of ex.records) {
        recById.set(rec.idNumber || '', rec)
        if (rec.idNumber !== rec.studentName) recById.set(rec.studentName || '', rec)
      }
      examById.set(ex.id, { recById })
    }

    return { student: s, sel, club, dorm, room, building, ss, hyg, group, examById }
  }

  /** 构建报表所有行（名单顺序 = studentIds 顺序；学生已不在系统则 missing 标记） */
  function buildRows(r: Report): ReportRow[] {
    const byId = new Map<string, Student>()
    studentStore.students.forEach(function(s) { if (s.idNumber) byId.set(s.idNumber, s) })
    const nameToIds = new Map<string, string[]>()
    studentStore.students.forEach(function(s) {
      const n = s.name || ''
      if (!n) return
      if (!nameToIds.has(n)) nameToIds.set(n, [])
      nameToIds.get(n)!.push(s.idNumber || '')
    })

    return r.studentIds.map(function(stuId) {
      const student = byId.get(stuId)
      if (!student) {
        return { studentId: stuId, name: '', missing: true, dupCandidates: [], values: {} }
      }
      const ctx = buildRowContext(student)
      const values: Record<string, string | number> = {}
      const customRow = r.customData?.[stuId] || {}
      for (const f of r.fields) {
        values[f.key] = f.module === '自定义'
          ? (customRow[f.key] ?? '')
          : resolveFieldValue(f.key, ctx)
      }
      const cands = (nameToIds.get(student.name || '') || []).filter(function(x) { return x !== stuId })
      return { studentId: stuId, name: student.name || '', missing: false, dupCandidates: cands, values }
    })
  }

  /** 按姓名匹配学生（custom 名单导入用，实现见 utils/reportImport） */
  // 统一使用 utils/reportImport.ts 的 matchNamesToStudents

  // ===== 自动保存 =====
  let autoSaveTimer: ReturnType<typeof setInterval> | null = null

  function triggerAutoSave() {
    saveModuleData(STORAGE_KEYS.report, { reports: reports.value } as ReportData)
  }

  function startAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    autoSaveTimer = setInterval(function() { triggerAutoSave() }, AUTOSAVE_INTERVAL)
    window.addEventListener('beforeunload', triggerAutoSave)
  }

  function stopAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    window.removeEventListener('beforeunload', triggerAutoSave)
  }

  return {
    reports,
    init, createReport, updateReport, applyFields, applyStudents, setStudentId, setCustomValue,
    duplicateReport, deleteReport, buildRows,
    startAutoSave, stopAutoSave, triggerAutoSave
  }
})
