import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { DormBuilding, DormRoom, DormBed } from '../../../shared/types/common'
import { STORAGE_KEYS, AUTOSAVE_INTERVAL } from '../../../shared/types/constant'
import { saveModuleData, loadModuleData } from '../../../shared/utils/storage'
import { normalizeBuilding, normalizeRoom, normalizeBed } from '../../../shared/utils/migrate'
import { matchQuery } from '../../../shared/utils/pinyinSearch'

/** 生成唯一ID */
function genId(prefix: string): string {
  return prefix + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)
}

export interface DormData {
  buildings: DormBuilding[]
  rooms: DormRoom[]
  beds: DormBed[]
}

export const useDormStore = defineStore('dorm', function() {
  const buildings = ref<DormBuilding[]>([])
  const rooms = ref<DormRoom[]>([])
  const beds = ref<DormBed[]>([])

  const currentBuildingId = ref('')
  const searchQuery = ref('')

  const currentBuilding = computed(function() {
    return buildings.value.find(function(b) { return b.id === currentBuildingId.value }) || null
  })

  /** 当前楼栋的房间列表 */
  const currentRooms = computed(function() {
    if (!currentBuildingId.value) return []
    return rooms.value.filter(function(r) { return r.buildingId === currentBuildingId.value })
  })

  /** 按楼层分组的房间 */
  const roomsByFloor = computed(function() {
    const result = new Map<number, DormRoom[]>()
    for (const r of currentRooms.value) {
      if (!result.has(r.floor)) result.set(r.floor, [])
      result.get(r.floor)!.push(r)
    }
    return result
  })

  /** 床位统计 */
  const stats = computed(function() {
    const totalBeds = beds.value.length
    const occupiedBeds = beds.value.filter(function(b) { return b.studentName }).length
    const totalRooms = rooms.value.length
    const totalBuildings = buildings.value.length
    return { totalBuildings, totalRooms, totalBeds, occupiedBeds, vacantBeds: totalBeds - occupiedBeds, occupancyRate: totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 1000) / 10 : 0 }
  })

  /** 搜索结果 — 床位/学生维度 */
  const searchResults = computed(function() {
    const q = searchQuery.value
    if (!q.trim()) return []
    return beds.value.filter(function(b) {
      // 支持拼音首字母（学生姓名/班级）
      return matchQuery(q, b.studentName, b.idNumber, b.classNo, b.bedNo)
    })
  })

  function init() {
    const data = loadModuleData<DormData>(STORAGE_KEYS.dorm)
    if (data && (data.buildings || data.rooms || data.beds)) {
      buildings.value = (data.buildings || []).map(function(b) { return normalizeBuilding(b) })
      rooms.value = (data.rooms || []).map(function(r) { return normalizeRoom(r) })
      beds.value = (data.beds || []).map(function(b) { return normalizeBed(b) })
      if (buildings.value.length > 0) currentBuildingId.value = buildings.value[0].id
    }
  }

  function selectBuilding(id: string) {
    currentBuildingId.value = id
  }

  // ===== 楼栋 CRUD =====
  function addBuilding(name: string, floors: number, gender: string, remark: string): DormBuilding {
    const b: DormBuilding = {
      id: genId('bld'),
      name: name, floorCount: floors, gender: gender, remark: remark
    }
    buildings.value.push(b)
    currentBuildingId.value = b.id
    triggerAutoSave()
    return b
  }

  function updateBuilding(id: string, name: string, floors: number, gender: string, remark: string) {
    const b = buildings.value.find(function(x) { return x.id === id })
    if (!b) return
    b.name = name
    b.floorCount = floors
    b.gender = gender
    b.remark = remark
    triggerAutoSave()
  }

  function deleteBuilding(id: string) {
    const idx = buildings.value.findIndex(function(b) { return b.id === id })
    if (idx < 0) return
    // 删除关联的房间和床位
    const roomIds = rooms.value.filter(function(r) { return r.buildingId === id }).map(function(r) { return r.id })
    beds.value = beds.value.filter(function(b) { return !roomIds.includes(b.roomId) })
    rooms.value = rooms.value.filter(function(r) { return r.buildingId !== id })
    buildings.value.splice(idx, 1)
    if (currentBuildingId.value === id) {
      currentBuildingId.value = buildings.value.length > 0 ? buildings.value[0].id : ''
    }
    triggerAutoSave()
  }

  // ===== 房间 CRUD =====
  function addRoom(buildingId: string, floor: number, roomNo: string, bedCount: number, remark: string): DormRoom {
    const r: DormRoom = {
      id: genId('room'),
      buildingId: buildingId, floor: floor, roomNo: roomNo, bedCount: bedCount, remark: remark
    }
    rooms.value.push(r)
    // 自动创建床位
    for (let i = 1; i <= bedCount; i++) {
      beds.value.push({
        id: genId('bed'),
        roomId: r.id, bedNo: String(i),
        studentName: '', idNumber: '', classNo: '', checkInDate: ''
      })
    }
    triggerAutoSave()
    return r
  }

  /** 批量生成房间（如同一楼层多个房间） */
  function batchAddRooms(buildingId: string, floor: number, startNo: number, count: number, bedsPerRoom: number) {
    for (let i = 0; i < count; i++) {
      const roomNo = String(startNo + i)
      addRoom(buildingId, floor, roomNo, bedsPerRoom, '')
    }
    triggerAutoSave()
  }

  function updateRoom(id: string, floor: number, roomNo: string, bedCount: number, remark: string) {
    const r = rooms.value.find(function(x) { return x.id === id })
    if (!r) return
    r.floor = floor
    r.roomNo = roomNo
    const oldBedCount = r.bedCount
    r.bedCount = bedCount
    r.remark = remark
    // 调整床位数
    if (bedCount > oldBedCount) {
      for (let i = oldBedCount + 1; i <= bedCount; i++) {
        beds.value.push({
          id: genId('bed'),
          roomId: r.id, bedNo: String(i),
          studentName: '', idNumber: '', classNo: '', checkInDate: ''
        })
      }
    } else if (bedCount < oldBedCount) {
      const roomBeds = beds.value.filter(function(b) { return b.roomId === id })
      for (let i = bedCount; i < oldBedCount; i++) {
        const bed = roomBeds[i]
        if (bed) {
          const bIdx = beds.value.findIndex(function(x) { return x.id === bed.id })
          if (bIdx >= 0) beds.value.splice(bIdx, 1)
        }
      }
    }
    triggerAutoSave()
  }

  function deleteRoom(id: string) {
    const idx = rooms.value.findIndex(function(r) { return r.id === id })
    if (idx < 0) return
    beds.value = beds.value.filter(function(b) { return b.roomId !== id })
    rooms.value.splice(idx, 1)
    triggerAutoSave()
  }

  // ===== 床位/分配管理 =====
  function getRoomBeds(roomId: string): DormBed[] {
    return beds.value.filter(function(b) { return b.roomId === roomId })
  }

  function assignStudent(bedId: string, name: string, idNo: string, className: string, date: string) {
    const bed = beds.value.find(function(b) { return b.id === bedId })
    if (!bed) return
    // 同一学生不允许同时占两个床位：先从其他床位挪走
    clearStudentFromOtherBeds(bedId, idNo, name)
    bed.studentName = name
    bed.idNumber = idNo
    bed.classNo = className
    bed.checkInDate = date
    triggerAutoSave()
  }

  /** 把某学生从除 keepBedId 之外的床位清空（学籍号优先，其次同名） */
  function clearStudentFromOtherBeds(keepBedId: string, idNo: string, name: string) {
    if (!idNo && !name) return
    for (const b of beds.value) {
      if (b.id === keepBedId || !b.studentName) continue
      const sameId = idNo && b.idNumber === idNo
      const sameName = !idNo && name && b.studentName === name
      if (sameId || sameName) {
        b.studentName = ''
        b.idNumber = ''
        b.classNo = ''
        b.checkInDate = ''
      }
    }
  }

  /** 该学生当前所在的床位（不在宿舍返回 null） */
  function findStudentBed(idNo: string, name: string): DormBed | null {
    if (idNo) {
      const hit = beds.value.find(function(b) { return b.studentName && b.idNumber === idNo })
      if (hit) return hit
    }
    if (name) {
      const hit = beds.value.find(function(b) { return b.studentName === name })
      if (hit) return hit
    }
    return null
  }

  /**
   * 拖拽换床：目标为空 → 移动；目标有人 → 两人对调。
   * 返回 'move' / 'swap' / 'none'，方便页面给出对应提示。
   */
  function moveOrSwapBeds(fromId: string, toId: string): 'move' | 'swap' | 'none' {
    if (!fromId || !toId || fromId === toId) return 'none'
    const from = beds.value.find(function(b) { return b.id === fromId })
    const to = beds.value.find(function(b) { return b.id === toId })
    if (!from || !to || !from.studentName) return 'none'
    const swapped = !!to.studentName
    const carried = {
      studentName: from.studentName, idNumber: from.idNumber,
      classNo: from.classNo, checkInDate: from.checkInDate
    }
    from.studentName = to.studentName
    from.idNumber = to.idNumber
    from.classNo = to.classNo
    from.checkInDate = to.checkInDate
    to.studentName = carried.studentName
    to.idNumber = carried.idNumber
    to.classNo = carried.classNo
    to.checkInDate = carried.checkInDate
    triggerAutoSave()
    return swapped ? 'swap' : 'move'
  }


  function unassignStudent(bedId: string) {
    const bed = beds.value.find(function(b) { return b.id === bedId })
    if (!bed) return
    bed.studentName = ''
    bed.idNumber = ''
    bed.classNo = ''
    bed.checkInDate = ''
    triggerAutoSave()
  }

  /** 批量设置床位数据（导入用） */
  function setBeds(newBeds: DormBed[]) {
    beds.value = newBeds
    triggerAutoSave()
  }

  /** 批量设置全部数据 */
  function setAllData(data: DormData) {
    buildings.value = (data.buildings || []).map(function(b) { return normalizeBuilding(b) })
    rooms.value = (data.rooms || []).map(function(r) { return normalizeRoom(r) })
    beds.value = (data.beds || []).map(function(b) { return normalizeBed(b) })
    if (buildings.value.length > 0) currentBuildingId.value = buildings.value[0].id
    triggerAutoSave()
  }

  // ===== 自动保存 =====
  let autoSaveTimer: ReturnType<typeof setInterval> | null = null

  function triggerAutoSave() {
    saveModuleData(STORAGE_KEYS.dorm, {
      buildings: buildings.value,
      rooms: rooms.value,
      beds: beds.value
    } as DormData)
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
    buildings, rooms, beds, currentBuildingId, searchQuery,
    currentBuilding, currentRooms, roomsByFloor, stats, searchResults,
    init, selectBuilding,
    addBuilding, updateBuilding, deleteBuilding,
    addRoom, batchAddRooms, updateRoom, deleteRoom,
    getRoomBeds, assignStudent, unassignStudent, setBeds, setAllData,
    clearStudentFromOtherBeds, findStudentBed, moveOrSwapBeds,
    startAutoSave, stopAutoSave, triggerAutoSave
  }
})
