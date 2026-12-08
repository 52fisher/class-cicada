<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useDormStore } from './store/useDormStore'
import { useUIStore } from '../../shared/store/useUIStore'
import { useStudentStore } from '../../shared/store/useStudentStore'
import { exportDormExcel, exportTemplate, importDormExcel } from './utils/dormExport'
import BuildingDialog from './components/BuildingDialog.vue'
import RoomBatchDialog from './components/RoomBatchDialog.vue'
import BedAssignDialog from './components/BedAssignDialog.vue'
import type { DormBuilding, DormBed } from '../../shared/types/common'

const store = useDormStore()
const ui = useUIStore()
const studentStore = useStudentStore()

const activeTab = ref<'buildings' | 'rooms' | 'search'>('buildings')
const showBuildingDialog = ref(false)
const editingBuilding = ref<DormBuilding | null>(null)
const isEditBuilding = ref(false)
const showBatchDialog = ref(false)
const showBedDialog = ref(false)
const editingBed = ref<DormBed | null>(null)
const fileInput = ref<HTMLInputElement>()

onMounted(function() {
  store.init()
  store.startAutoSave()
  studentStore.init()
})

onUnmounted(function() {
  store.stopAutoSave()
})

// ===== 楼栋管理 =====
function openAddBuilding() {
  editingBuilding.value = null
  isEditBuilding.value = false
  showBuildingDialog.value = true
}

function openEditBuilding(b: DormBuilding) {
  editingBuilding.value = JSON.parse(JSON.stringify(b)) as DormBuilding
  isEditBuilding.value = true
  showBuildingDialog.value = true
}

function onBuildingSave(data: { name: string; floorCount: number; gender: string; remark: string }) {
  if (isEditBuilding.value && editingBuilding.value) {
    store.updateBuilding(editingBuilding.value.id, data.name, data.floorCount, data.gender, data.remark)
    ui.showToast('楼栋已更新', 'success')
  } else {
    store.addBuilding(data.name, data.floorCount, data.gender, data.remark)
    ui.showToast('楼栋已创建', 'success')
  }
  showBuildingDialog.value = false
}

function onDeleteBuilding(b: DormBuilding) {
  if (!confirm('确定删除"' + b.name + '"？将同时删除该楼所有房间和床位，此操作不可撤销。')) return
  store.deleteBuilding(b.id)
  ui.showToast('楼栋已删除', 'info')
}

// ===== 房间管理 =====
function openBatchRooms() {
  if (!store.currentBuilding) {
    ui.showToast('请先选择楼栋', 'error')
    return
  }
  showBatchDialog.value = true
}

function onBatchAdd(data: { floor: number; 起始房号: number; 房间数: number; bedsPerRoom: number }) {
  if (!store.currentBuilding) return
  store.batchAddRooms(store.currentBuilding.id, data.floor, data.起始房号, data.房间数, data.bedsPerRoom)
  ui.showToast('已批量生成 ' + data.房间数 + ' 个房间', 'success')
  showBatchDialog.value = false
}

function onDeleteRoom(roomId: string, roomNo: string) {
  if (!confirm('确定删除房间 ' + roomNo + '？')) return
  store.deleteRoom(roomId)
  ui.showToast('房间已删除', 'info')
}

// 获取房间床位数（含已分配）
function getRoomStats(roomId: string, bedCount: number) {
  const beds = store.getRoomBeds(roomId)
  const occupied = beds.filter(function(b) { return b.studentName }).length
  return { total: bedCount, occupied, vacant: bedCount - occupied }
}

// ===== 床位分配 =====
function openBedAssign(bed: DormBed) {
  editingBed.value = JSON.parse(JSON.stringify(bed)) as DormBed
  showBedDialog.value = true
}

function onBedAssign(data: { studentName: string; idNumber: string; classNo: string; checkInDate: string }) {
  if (!editingBed.value) return
  store.assignStudent(editingBed.value.id, data.studentName, data.idNumber, data.classNo, data.checkInDate)
  ui.showToast('床位分配成功', 'success')
  showBedDialog.value = false
}

function onBedUnassign() {
  if (!editingBed.value) return
  store.unassignStudent(editingBed.value.id)
  ui.showToast('已清空床位', 'info')
  showBedDialog.value = false
}

// ===== 导入导出 =====
function onImportClick() {
  fileInput.value?.click()
}

async function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const data = await importDormExcel(file)
    if (data.buildings.length === 0 && data.rooms.length === 0) {
      ui.showToast('未导入有效数据', 'error')
      return
    }
    store.setAllData(data)
    ui.showToast('导入成功：' + data.buildings.length + '栋楼/' + data.rooms.length + '间房/' + data.beds.length + '床位', 'success')
  } catch {
    ui.showToast('导入失败，请检查文件格式', 'error')
  }
  input.value = ''
}

async function onExport() {
  if (store.beds.length === 0) {
    ui.showToast('暂无数据可导出', 'error')
    return
  }
  await exportDormExcel(store.buildings, store.rooms, store.beds)
  ui.showToast('已导出宿舍分配表', 'success')
}

async function onExportTemplate() {
  await exportTemplate()
  ui.showToast('模板已导出', 'success')
}

// 楼栋统计
function getBuildingStats(b: DormBuilding) {
  const bRooms = store.rooms.filter(function(r) { return r.buildingId === b.id })
  const roomIds = bRooms.map(function(r) { return r.id })
  const bBeds = store.beds.filter(function(bed) { return roomIds.includes(bed.roomId) })
  const occupied = bBeds.filter(function(bed) { return bed.studentName }).length
  return { rooms: bRooms.length, beds: bBeds.length, occupied }
}

// 按楼层排序的房间
const sortedFloors = computed<number[]>(function() {
  const m = store.roomsByFloor
  return Array.from(m.keys()).sort(function(a: number, b: number) { return a - b })
})
</script>

<template>
  <div class="dorm-page">
    <!-- 顶部工具栏 -->
    <div class="toolbar">
      <div class="tabs">
        <button :class="{ active: activeTab === 'buildings' }" @click="activeTab = 'buildings'">楼栋管理</button>
        <button :class="{ active: activeTab === 'rooms' }" @click="activeTab = 'rooms'" :disabled="!store.currentBuilding">房间床位</button>
        <button :class="{ active: activeTab === 'search' }" @click="activeTab = 'search'">学生查询</button>
      </div>
      <div class="toolbar-actions">
        <button class="btn-sm" @click="onImportClick">导入Excel</button>
        <button class="btn-sm" @click="onExportTemplate">下载模板</button>
        <button class="btn-primary" @click="onExport">导出分配表</button>
        <input ref="fileInput" type="file" accept=".xlsx,.xls" @change="onFileChange" style="display:none">
      </div>
    </div>

    <!-- 统计栏 -->
    <div class="stats-bar">
      <span>楼栋 {{ store.stats.totalBuildings }}</span>
      <span class="sep">|</span>
      <span>房间 {{ store.stats.totalRooms }}</span>
      <span class="sep">|</span>
      <span>床位 {{ store.stats.totalBeds }}</span>
      <span class="sep">|</span>
      <span>已住 {{ store.stats.occupiedBeds }}</span>
      <span class="sep">|</span>
      <span>空置 {{ store.stats.vacantBeds }}</span>
      <span class="sep">|</span>
      <span>入住率 {{ store.stats.occupancyRate }}%</span>
    </div>

    <!-- Tab 1: 楼栋管理 -->
    <div class="tab-content" v-if="activeTab === 'buildings'">
      <div class="toolbar-row">
        <button class="btn-primary" @click="openAddBuilding">+ 新建楼栋</button>
      </div>
      <div class="building-list" v-if="store.buildings.length > 0">
        <div
          v-for="b in store.buildings" :key="b.id"
          class="building-card"
          :class="{ selected: b.id === store.currentBuildingId }"
          @click="store.selectBuilding(b.id); activeTab = 'rooms'"
        >
          <div class="building-info">
            <div class="building-header">
              <h4>{{ b.name }}</h4>
              <span class="gender-tag" :class="b.gender">{{ b.gender }}</span>
            </div>
            <div class="building-meta">
              <span>{{ b.floorCount }}层</span>
              <span class="sep">|</span>
              <span>{{ getBuildingStats(b).rooms }}间房</span>
              <span class="sep">|</span>
              <span>{{ getBuildingStats(b).beds }}床位</span>
              <span class="sep">|</span>
              <span>已住{{ getBuildingStats(b).occupied }}人</span>
              <span v-if="b.remark" class="sep">|</span>
              <span v-if="b.remark">{{ b.remark }}</span>
            </div>
          </div>
          <div class="building-actions" @click.stop>
            <button class="btn-sm" @click="openEditBuilding(b)">编辑</button>
            <button class="btn-sm danger" @click="onDeleteBuilding(b)">删除</button>
          </div>
        </div>
      </div>
      <div class="empty-state" v-else>
        <div class="icon">🏫</div>
        <h3>暂无楼栋</h3>
        <p>点击"新建楼栋"开始</p>
      </div>
    </div>

    <!-- Tab 2: 房间床位 -->
    <div class="tab-content" v-if="activeTab === 'rooms' && store.currentBuilding">
      <div class="toolbar-row">
        <h3>{{ store.currentBuilding.name }} — 床位图</h3>
        <button class="btn-primary" @click="openBatchRooms">批量生成房间</button>
      </div>
      <div class="floor-container" v-if="sortedFloors.length > 0">
        <div v-for="floor in sortedFloors" :key="floor" class="floor-section">
          <div class="floor-title">第 {{ floor }} 层</div>
          <div class="room-grid">
            <div
              v-for="room in store.roomsByFloor.get(floor)"
              :key="room.id"
              class="room-card"
            >
              <div class="room-header">
                <span class="room-no">{{ room.roomNo }}</span>
                <span class="room-stats">{{ getRoomStats(room.id, room.bedCount).occupied }}/{{ room.bedCount }}</span>
                <button class="btn-tiny danger" @click="onDeleteRoom(room.id, room.roomNo)">×</button>
              </div>
              <div class="bed-grid">
                <div
                  v-for="bed in store.getRoomBeds(room.id)" :key="bed.id"
                  class="bed-cell"
                  :class="{ occupied: bed.studentName }"
                  @click="openBedAssign(bed)"
                >
                  <span class="bed-no">{{ bed.bedNo }}</span>
                  <span class="bed-name" v-if="bed.studentName">{{ bed.studentName }}</span>
                  <span class="bed-empty" v-else>空</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="empty-state" v-else>
        <div class="icon">🚪</div>
        <h3>暂无房间</h3>
        <p>点击"批量生成房间"快速创建</p>
      </div>
    </div>

    <!-- Tab 3: 学生查询 -->
    <div class="tab-content" v-if="activeTab === 'search'">
      <div class="toolbar-row">
        <input type="text" class="search-input" v-model="store.searchQuery" placeholder="搜索学生姓名/学籍号/班级/床号（支持拼音首字母）">
      </div>
      <div class="table-wrap" v-if="store.searchResults.length > 0">
        <table class="data-table">
          <thead>
            <tr>
              <th>楼名</th><th>楼层</th><th>房间号</th><th>床号</th>
              <th>学生姓名</th><th>学籍号</th><th>班级</th><th>入住日期</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="bed in store.searchResults" :key="bed.id">
              <td>{{ store.buildings.find(b => b.id === (store.rooms.find(r => r.id === bed.roomId)?.buildingId))?.name || '-' }}</td>
              <td>{{ store.rooms.find(r => r.id === bed.roomId)?.floor || '-' }}</td>
              <td>{{ store.rooms.find(r => r.id === bed.roomId)?.roomNo || '-' }}</td>
              <td>{{ bed.bedNo }}</td>
              <td class="name-cell">{{ bed.studentName }}</td>
              <td class="id-cell">{{ bed.idNumber }}</td>
              <td>{{ bed.classNo }}</td>
              <td>{{ bed.checkInDate }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="empty-state" v-else>
        <div class="icon">🔍</div>
        <h3>输入关键词查询</h3>
        <p>搜索已分配床位的学生</p>
      </div>
    </div>

    <!-- 空状态 -->
    <div class="empty-state" v-if="activeTab === 'rooms' && !store.currentBuilding">
      <div class="icon">🏫</div>
      <h3>请先选择楼栋</h3>
      <button class="btn-primary" @click="activeTab = 'buildings'">去选择楼栋</button>
    </div>

    <!-- 对话框 -->
    <BuildingDialog
      :visible="showBuildingDialog"
      :building="editingBuilding"
      :is-edit="isEditBuilding"
      @close="showBuildingDialog = false"
      @save="onBuildingSave"
    />
    <RoomBatchDialog
      :visible="showBatchDialog"
      :building="store.currentBuilding"
      @close="showBatchDialog = false"
      @batch-add="onBatchAdd"
    />
    <BedAssignDialog
      :visible="showBedDialog"
      :bed="editingBed"
      :building-gender="store.currentBuilding?.gender || ''"
      @close="showBedDialog = false"
      @assign="onBedAssign"
      @unassign="onBedUnassign"
    />
  </div>
</template>

<style scoped>
.dorm-page { display: flex; flex-direction: column; height: 100%; padding: 16px; }
.toolbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 12px; flex-wrap: wrap; }
.tabs { display: flex; gap: 4px; }
.tabs button { padding: 8px 20px; border: 1px solid var(--gray-300); background: var(--bg-card); border-radius: 6px 6px 0 0; cursor: pointer; font-size: 14px; color: var(--gray-500); border-bottom: none; }
.tabs button.active { background: var(--primary); color: white; border-color: var(--primary); }
.tabs button:disabled { opacity: 0.5; cursor: not-allowed; }
.toolbar-actions { display: flex; gap: 8px; }

.tab-content { flex: 1; overflow: auto; }
.toolbar-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 12px; }
.toolbar-row h3 { font-size: 16px; font-weight: 600; }
.search-input { padding: 7px 12px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; min-width: 280px; }

.btn-primary { padding: 7px 16px; background: #3b82f6; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 14px; }
.btn-primary:hover { background: var(--primary-dark); }
.btn-sm { padding: 5px 12px; border: 1px solid var(--gray-300); background: var(--bg-card); border-radius: 4px; cursor: pointer; font-size: 12px; }
.btn-sm:hover { background: var(--gray-50); }
.btn-sm.danger { color: var(--danger); border-color: var(--danger-light); }
.btn-sm.danger:hover { background: var(--danger-light); }
.btn-tiny { padding: 0 4px; border: none; background: none; color: var(--danger); cursor: pointer; font-size: 16px; line-height: 1; }

.stats-bar { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--gray-500); margin-bottom: 12px; padding: 8px 12px; background: var(--bg-card); border-radius: 6px; }
.sep { color: var(--gray-300); }

.building-list { display: flex; flex-direction: column; gap: 8px; }
.building-card { display: flex; justify-content: space-between; align-items: center; padding: 14px 16px; background: var(--bg-card); border: 1px solid var(--gray-200); border-radius: 8px; cursor: pointer; transition: all 0.15s; }
.building-card:hover { border-color: var(--primary); box-shadow: 0 1px 4px rgba(59,130,246,0.1); }
.building-card.selected { border-color: var(--primary); background: var(--primary-light); }
.building-header { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.building-header h4 { font-size: 15px; font-weight: 600; }
.gender-tag { font-size: 11px; padding: 2px 8px; border-radius: 10px; }
.gender-tag.男 { background: var(--primary-light); color: var(--primary-dark); }
.gender-tag.女 { background: var(--danger-light); color: var(--danger); }
.building-meta { font-size: 12px; color: var(--gray-500); }
.building-actions { display: flex; gap: 6px; }

.floor-container { display: flex; flex-direction: column; gap: 16px; }
.floor-section { background: var(--bg-card); border-radius: 8px; border: 1px solid var(--gray-200); overflow: hidden; }
.floor-title { font-size: 13px; font-weight: 600; color: var(--gray-600); padding: 8px 16px; background: var(--gray-50); border-bottom: 1px solid var(--gray-200); }
.room-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px; padding: 12px; }
.room-card { border: 1px solid var(--gray-200); border-radius: 6px; overflow: hidden; }
.room-header { display: flex; align-items: center; gap: 8px; padding: 6px 10px; background: var(--gray-50); border-bottom: 1px solid var(--gray-200); }
.room-no { font-weight: 600; font-size: 14px; }
.room-stats { font-size: 11px; color: var(--gray-500); margin-left: auto; }
.bed-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(70px, 1fr)); gap: 4px; padding: 6px; }
.bed-cell { padding: 6px 4px; border-radius: 4px; cursor: pointer; text-align: center; border: 1px solid var(--gray-200); transition: all 0.1s; }
.bed-cell:hover { border-color: var(--primary); }
.bed-cell.occupied { background: var(--primary-light); border-color: var(--primary); }
.bed-no { font-size: 11px; color: var(--gray-400); display: block; }
.bed-name { font-size: 12px; font-weight: 600; color: var(--primary-dark); display: block; }
.bed-empty { font-size: 11px; color: var(--gray-300); }

.table-wrap { flex: 1; overflow: auto; background: var(--bg-card); border-radius: 8px; border: 1px solid var(--gray-200); }
.data-table { width: 100%; border-collapse: collapse; font-size: 13px; }
thead th { background: var(--gray-50); padding: 10px 8px; text-align: left; font-weight: 600; color: var(--gray-600); border-bottom: 2px solid var(--gray-200); white-space: nowrap; position: sticky; top: 0; z-index: 1; }
tbody td { padding: 8px; border-bottom: 1px solid var(--gray-100); }
tbody tr:hover { background: var(--gray-50); }
.name-cell { font-weight: 600; white-space: nowrap;}
.id-cell { font-family: monospace; font-size: 12px; }

.empty-state { text-align: center; padding: 60px 20px; color: var(--gray-400); flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.empty-state .icon { font-size: 48px; margin-bottom: 16px; }
.empty-state h3 { font-size: 16px; margin-bottom: 8px; color: var(--gray-500); }
.empty-state p { font-size: 13px; }
</style>
