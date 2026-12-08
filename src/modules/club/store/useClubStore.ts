import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Club, ClubSelection } from '../../../shared/types/common'
import { STORAGE_KEYS, AUTOSAVE_INTERVAL } from '../../../shared/types/constant'
import { saveModuleData, loadModuleData } from '../../../shared/utils/storage'
import { normalizeClub, normalizeSelection } from '../../../shared/utils/migrate'
import { matchQuery } from '../../../shared/utils/pinyinSearch'

function genId(prefix: string): string {
  return prefix + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)
}

export interface ClubData {
  clubs: Club[]
  selections: ClubSelection[]
}

export const useClubStore = defineStore('club', function() {
  const clubs = ref<Club[]>([])
  const selections = ref<ClubSelection[]>([])
  const searchQuery = ref('')

  const stats = computed(function() {
    const totalClubs = clubs.value.length
    const totalCapacity = clubs.value.reduce(function(s, c) { return s + c.capacity }, 0)
    const totalSelected = selections.value.filter(function(s) { return s.clubName }).length
    const unselected = selections.value.length - totalSelected
    return {
      totalClubs, totalCapacity, totalSelected, unselected,
      totalStudents: selections.value.length,
      rate: selections.value.length > 0 ? Math.round((totalSelected / selections.value.length) * 1000) / 10 : 0
    }
  })

  /** 解析某条选择记录对应的具体社团（优先社团ID；ID失效或旧数据无ID时按名称取第一个匹配） */
  function resolveClub(s: ClubSelection): Club | undefined {
    if (s.clubId) {
      const c = clubs.value.find(function(x) { return x.id === s.clubId })
      if (c) return c
    }
    if (!s.clubName) return undefined
    return clubs.value.find(function(c) { return c.name === s.clubName })
  }

  /** 获取某条选择记录对应的社团ID（未解析到返回''） */
  function getSelectionClubId(selectionIndex: number): string {
    const s = selections.value[selectionIndex]
    if (!s || !s.clubName) return ''
    const c = resolveClub(s)
    return c ? c.id : ''
  }

  /** 获取某条选择记录对应的具体社团（未选/未解析返回undefined，用于显示负责老师、活动地点） */
  function getSelectionClub(selectionIndex: number): Club | undefined {
    const s = selections.value[selectionIndex]
    if (!s || !s.clubName) return undefined
    return resolveClub(s)
  }

  /** 社团容量统计 — 按具体社团（id）计数，已选人数 + 剩余名额 */
  const clubStats = computed(function() {
    return clubs.value.map(function(c) {
      const count = selections.value.filter(function(s) { return resolveClub(s)?.id === c.id }).length
      return {
        club: c,
        selected: count,
        remaining: c.capacity - count,
        rate: c.capacity > 0 ? Math.round((count / c.capacity) * 100) : 0,
        isFull: count >= c.capacity
      }
    })
  })

  /** 获取某社团（按id）剩余名额 */
  function getClubRemaining(clubId: string): number {
    const club = clubs.value.find(function(c) { return c.id === clubId })
    if (!club) return 0
    const count = selections.value.filter(function(s) { return resolveClub(s)?.id === clubId }).length
    return club.capacity - count
  }

  /** 搜索过滤后的选社团记录 */
  const filteredSelections = computed(function() {
    const q = searchQuery.value
    if (!q.trim()) return selections.value.map(function(s, i) { return { s, i } })
    return selections.value
      .map(function(s, i) { return { s, i } })
      .filter(function(item) {
        // 支持拼音首字母（学生姓名/班级/社团名）
        return matchQuery(q, item.s.studentName, item.s.idNumber, item.s.grade, item.s.classNo, item.s.clubName)
      })
  })

  /** 按具体社团分组的选择结果（key为社团ID，同名社团区分老师） */
  const selectionsByClub = computed(function() {
    const m = new Map<string, ClubSelection[]>()
    for (const s of selections.value) {
      const c = resolveClub(s)
      const key = c ? c.id : 'unselected'
      if (!m.has(key)) m.set(key, [])
      m.get(key)!.push(s)
    }
    return m
  })

  function init() {
    const data = loadModuleData<ClubData>(STORAGE_KEYS.club)
    if (data) {
      // 旧版中文 key 自动迁移
      const needMigrate = (data.clubs || []).some(function(c) { return '社团名称' in (c as unknown as Record<string, unknown>) }) || (data.selections || []).some(function(s) { return '学生姓名' in (s as unknown as Record<string, unknown>) })
      clubs.value = (data.clubs || []).map(function(c) { return normalizeClub(c) })
      selections.value = (data.selections || []).map(function(s) { return normalizeSelection(s) })
      // 清理失效的社团ID，保证回退按名称匹配
      selections.value = selections.value.map(function(s) {
        if (s.clubId && !clubs.value.some(function(c) { return c.id === s.clubId })) {
          return { ...s, clubId: '' }
        }
        return s
      })
      if (needMigrate) triggerAutoSave()
    }
  }

  // ===== 社团 CRUD =====
  function addClub(name: string, teacher: string, capacity: number, location: string, remark: string): Club {
    const c: Club = {
      id: genId('club'),
      name, teacher, capacity, location, remark
    }
    clubs.value.push(c)
    triggerAutoSave()
    return c
  }

  function updateClub(id: string, name: string, teacher: string, capacity: number, location: string, remark: string) {
    const c = clubs.value.find(function(x) { return x.id === id })
    if (!c) return
    c.name = name
    c.teacher = teacher
    c.capacity = capacity
    c.location = location
    c.remark = remark
    triggerAutoSave()
  }

  function deleteClub(id: string) {
    const idx = clubs.value.findIndex(function(c) { return c.id === id })
    if (idx < 0) return
    const club = clubs.value[idx]
    clubs.value.splice(idx, 1)
    // 清除选择了该社团的学生选择（按ID，旧数据按名称回退）
    for (const s of selections.value) {
      if ((s.clubId && s.clubId === club.id) || (!s.clubId && s.clubName === club.name)) {
        s.clubName = ''
        s.clubId = ''
      }
    }
    triggerAutoSave()
  }

  /**
   * 批量导入社团（替换或追加）
   * 社团名称可重复（多个老师带同名社团），以"社团名称 + 负责老师"作为去重键：
   * 相同键则更新容量/地点/备注，不同键（含老师为空）则新增，避免重复导入产生冗余社团
   */
  function batchImportClubs(list: Club[], replace: boolean) {
    const mergeKey = function(c: Club): string { return c.name + '|' + (c.teacher || '') }
    const applyRow = function(target: Club, row: Club) {
      target.capacity = row.capacity
      if (row.location) target.location = row.location
      if (row.remark) target.remark = row.remark
    }

    if (replace) {
      // 导入列表内部按 名称+老师 去重合并
      const map = new Map<string, Club>()
      for (const c of list) {
        const key = mergeKey(c)
        const prev = map.get(key)
        if (prev) applyRow(prev, c)
        else map.set(key, Object.assign({}, c))
      }
      clubs.value = Array.from(map.values())
    } else {
      const map = new Map<string, Club>()
      clubs.value.forEach(function(c) { map.set(mergeKey(c), c) })
      for (const c of list) {
        const key = mergeKey(c)
        const existing = map.get(key)
        if (existing) applyRow(existing, c)
        else {
          const nc = Object.assign({}, c)
          map.set(key, nc)
          clubs.value.push(nc)
        }
      }
    }
    triggerAutoSave()
  }

  // ===== 学生选社团 =====
  /** 从学生库初始化选社团名单 */
  function initSelectionsFromStudents(students: { name: string; idNumber: string; grade: string; classNo: string }[]) {
    const existing = new Set(selections.value.map(function(s) { return s.idNumber }))
    let idx = selections.value.length
    for (const s of students) {
      if (existing.has(s.idNumber)) continue
      selections.value.push({
        seq: ++idx,
        studentName: s.name,
        idNumber: s.idNumber,
        grade: s.grade,
        classNo: s.classNo,
        clubName: '',
        clubId: ''
      })
    }
    triggerAutoSave()
  }

  /** 同步学生信息到选社团名单（按学籍号匹配，更新姓名/年级/班级，保证年级班级等数据显示最新） */
  function syncStudentInfo(students: { name: string; idNumber: string; grade: string; classNo?: string }[]): number {
    const byId = new Map<string, { name: string; grade: string; classNo?: string }>()
    students.forEach(function(s) { if (s.idNumber) byId.set(s.idNumber, s) })
    let synced = 0
    for (const s of selections.value) {
      const stu = byId.get(s.idNumber)
      if (!stu) continue
      if (stu.grade && stu.grade !== s.grade) { s.grade = stu.grade; synced++ }
      if (stu.classNo && stu.classNo !== s.classNo) { s.classNo = stu.classNo; synced++ }
      if (stu.name && stu.name !== s.studentName) { s.studentName = stu.name; synced++ }
    }
    if (synced > 0) triggerAutoSave()
    return synced
  }

  /** 学生选择社团（按社团ID，区分同名社团）— 检查剩余名额 */
  function selectClub(selectionIndex: number, clubId: string): boolean {
    const club = clubs.value.find(function(c) { return c.id === clubId })
    if (!club) return false
    if (selectionIndex < 0 || selectionIndex >= selections.value.length) return false
    const s = selections.value[selectionIndex]
    // 检查剩余名额（换社团时实时释放，getClubRemaining 按具体社团计数）
    const remaining = getClubRemaining(clubId)
    const current = resolveClub(s)?.id
    if (current !== clubId && remaining <= 0) return false // 满了

    s.clubName = club.name
    s.clubId = club.id
    triggerAutoSave()
    return true
  }

  /** 取消选择 */
  function unselectClub(selectionIndex: number) {
    if (selectionIndex < 0 || selectionIndex >= selections.value.length) return
    selections.value[selectionIndex].clubName = ''
    selections.value[selectionIndex].clubId = ''
    triggerAutoSave()
  }

  function setSelections(list: ClubSelection[]) {
    selections.value = list
    triggerAutoSave()
  }

  function setAllData(data: ClubData) {
    clubs.value = (data.clubs || []).map(function(c) { return normalizeClub(c) })
    selections.value = (data.selections || []).map(function(s) { return normalizeSelection(s) }).map(function(s) {
      if (s.clubId && !clubs.value.some(function(c) { return c.id === s.clubId })) {
        return { ...s, clubId: '' }
      }
      return s
    })
    triggerAutoSave()
  }

  /** 随机分配未选学生到容量未满的社团（Fisher-Yates洗牌 + 轮转填充，尽量均衡，按具体社团分配） */
  function randomAssignUnselected(): { assigned: number; skipped: number } {
    const unselected = selections.value.filter(function(s) { return !s.clubName })
    if (unselected.length === 0) return { assigned: 0, skipped: 0 }

    const pool = clubs.value.filter(function(c) { return getClubRemaining(c.id) > 0 }).map(function(c) { return c.id })
    if (pool.length === 0) return { assigned: 0, skipped: unselected.length }

    // Fisher-Yates 洗牌
    const shuffled = pool.slice()
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      const tmp = shuffled[i]
      shuffled[i] = shuffled[j]
      shuffled[j] = tmp
    }

    let assigned = 0
    let pi = 0
    for (const s of unselected) {
      let found: string | null = null
      for (let k = 0; k < shuffled.length; k++) {
        const clubId = shuffled[(pi + k) % shuffled.length]
        if (getClubRemaining(clubId) > 0) {
          found = clubId
          pi = (pi + k + 1) % shuffled.length
          break
        }
      }
      if (!found) break
      const club = clubs.value.find(function(c) { return c.id === found })
      if (!club) break
      s.clubName = club.name
      s.clubId = club.id
      assigned++
    }
    triggerAutoSave()
    return { assigned, skipped: unselected.length - assigned }
  }

  // ===== 自动保存 =====
  let autoSaveTimer: ReturnType<typeof setInterval> | null = null

  function triggerAutoSave() {
    saveModuleData(STORAGE_KEYS.club, {
      clubs: clubs.value,
      selections: selections.value
    } as ClubData)
  }

  function startAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    autoSaveTimer = setInterval(function() {
      triggerAutoSave()
    }, AUTOSAVE_INTERVAL)
    window.addEventListener('beforeunload', triggerAutoSave)
  }

  function stopAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    window.removeEventListener('beforeunload', triggerAutoSave)
  }

  return {
    clubs, selections, searchQuery,
    stats, clubStats, filteredSelections, selectionsByClub,
    getClubRemaining, getSelectionClubId, getSelectionClub,
    init, addClub, updateClub, deleteClub, batchImportClubs,
    initSelectionsFromStudents, syncStudentInfo, selectClub, unselectClub, setSelections, setAllData,
    randomAssignUnselected,
    startAutoSave, stopAutoSave, triggerAutoSave
  }
})
