<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useClubStore } from './store/useClubStore'
import { useUIStore } from '../../shared/store/useUIStore'
import { useStudentStore } from '../../shared/store/useStudentStore'
import { importClubsExcel, exportClubTemplate, exportRoster, exportSelectionTable, importSelectionTable } from './utils/clubExport'
import ClubEditDialog from './components/ClubEditDialog.vue'
import type { Club } from '../../shared/types/common'

const store = useClubStore()
const ui = useUIStore()
const studentStore = useStudentStore()

const activeTab = ref<'clubs' | 'select'>('clubs')
const showClubDialog = ref(false)
const editingClub = ref<Club | null>(null)
const isEditClub = ref(false)
const clubFileInput = ref<HTMLInputElement>()
const summaryFileInput = ref<HTMLInputElement>()

onMounted(function() {
  store.init()
  store.startAutoSave()
  studentStore.init()
  // 自动同步学生最新信息（姓名/班级）到选社团名单，保证班级列有数据
  if (store.selections.length > 0) {
    store.syncStudentInfo(studentStore.students)
  }
})

onUnmounted(function() {
  store.stopAutoSave()
})

// ===== 社团管理 =====
function openAddClub() {
  editingClub.value = null
  isEditClub.value = false
  showClubDialog.value = true
}

function openEditClub(c: Club) {
  editingClub.value = JSON.parse(JSON.stringify(c)) as Club
  isEditClub.value = true
  showClubDialog.value = true
}

function onClubSave(data: { name: string; teacher: string; capacity: number; location: string; remark: string }) {
  if (isEditClub.value && editingClub.value) {
    store.updateClub(editingClub.value.id, data.name, data.teacher, data.capacity, data.location, data.remark)
    ui.showToast('社团已更新', 'success')
  } else {
    store.addClub(data.name, data.teacher, data.capacity, data.location, data.remark)
    ui.showToast('社团已创建', 'success')
  }
  showClubDialog.value = false
}

function onDeleteClub(c: Club) {
  if (!confirm('确定删除"' + c.name + '"？已选该社团的学生将被取消选择。')) return
  store.deleteClub(c.id)
  ui.showToast('社团已删除', 'info')
}

// ===== 批量导入社团 =====
function onImportClubsClick() {
  clubFileInput.value?.click()
}

async function onClubFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const clubs = await importClubsExcel(file)
    if (clubs.length === 0) {
      ui.showToast('未导入有效社团数据', 'error')
      return
    }
    const replace = confirm('导入 ' + clubs.length + ' 个社团。\n点击"确定"替换现有社团列表，点击"取消"追加到现有列表。')
    store.batchImportClubs(clubs, replace)
    ui.showToast('已导入 ' + clubs.length + ' 个社团', 'success')
  } catch {
    ui.showToast('导入失败，请检查文件格式', 'error')
  }
  input.value = ''
}

async function onExportClubTemplate() {
  await exportClubTemplate()
  ui.showToast('社团名单模板已导出', 'success')
}

// ===== 选社团 =====
function onInitStudents() {
  if (store.clubs.length === 0) {
    ui.showToast('请先创建或导入社团', 'error')
    return
  }
  store.initSelectionsFromStudents(studentStore.students)
  ui.showToast('已从学生库导入 ' + studentStore.students.length + ' 名学生', 'success')
}

/** 同步学生最新信息（姓名/班级）到已存在的选社团名单 */
function onSyncStudents() {
  const n = store.syncStudentInfo(studentStore.students)
  if (n > 0) {
    ui.showToast('已同步 ' + n + ' 条学生信息（姓名/年级/班）', 'success')
  } else {
    ui.showToast('名单已是最新，无需同步', 'info')
  }
}

/** 获取可选社团列表（按具体社团，同名社团显示老师区分；未满的优先显示） */
const availableClubs = computed(function() {
  return store.clubStats.map(function(cs) {
    return {
      id: cs.club.id,
      label: cs.club.name + (cs.club.teacher ? '（' + cs.club.teacher + '）' : ''),
      remaining: cs.remaining,
      isFull: cs.isFull
    }
  })
})

function onSelectClub(selectionIndex: number, clubId: string) {
  if (!clubId) {
    store.unselectClub(selectionIndex)
    return
  }
  const club = store.clubs.find(function(c) { return c.id === clubId })
  if (!club) return
  // 检查剩余名额
  const remaining = store.getClubRemaining(clubId)
  const current = store.getSelectionClubId(selectionIndex)
  if (current !== clubId && remaining <= 0) {
    ui.showToast('"' + club.name + '"已满，无法选择', 'error')
    return
  }
  const ok = store.selectClub(selectionIndex, clubId)
  if (!ok) {
    ui.showToast('"' + club.name + '"已满，无法选择', 'error')
  }
}

function onClearAll() {
  if (!confirm('确定清空所有学生的选社团记录？')) return
  const list = store.selections.map(function(s) {
    return { ...s, 选择社团: '', 社团ID: '' }
  })
  store.setSelections(list)
  ui.showToast('已清空选择', 'info')
}

// ===== 导出 =====
async function onExportRoster() {
  if (store.clubs.length === 0 || store.selections.length === 0) {
    ui.showToast('暂无数据可导出', 'error')
    return
  }
  await exportRoster(store.clubs, store.selections)
  ui.showToast('花名册已导出', 'success')
}

async function onExportSummary() {
  if (store.selections.length === 0) {
    ui.showToast('暂无数据可导出', 'error')
    return
  }
  await exportSelectionTable(store.selections, store.clubs)
  ui.showToast('汇总表已导出', 'success')
}

// ===== 随机分配未选学生 =====
function onRandomAssign() {
  if (store.selections.length === 0) {
    ui.showToast('请先从学生库导入名单', 'error')
    return
  }
  const unselected = store.selections.filter(function(s) { return !s.clubName }).length
  if (unselected === 0) {
    ui.showToast('没有未选学生', 'info')
    return
  }
  if (!confirm('将随机分配 ' + unselected + ' 名未选学生到容量未满的社团，是否继续？')) return
  const r = store.randomAssignUnselected()
  ui.showToast('随机分配完成：已分配 ' + r.assigned + ' 人' + (r.skipped > 0 ? '，' + r.skipped + ' 人因无剩余名额未分配' : ''), 'success')
}

// ===== 导入汇总表 =====
function onImportSummaryClick() { summaryFileInput.value?.click() }

async function onSummaryFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const result = await importSelectionTable(file, store.clubs, store.selections)
    if (result.ok.length === 0 && result.skipped.length === 0) {
      ui.showToast('未解析到有效数据，请使用汇总表模板格式', 'error')
      return
    }
    for (const item of result.ok) {
      store.selections[item.index].clubName = item.clubName
      store.selections[item.index].clubId = item.clubId
    }
    store.triggerAutoSave()
    let msg = '已导入 ' + result.ok.length + ' 条选择'
    if (result.skipped.length > 0) {
      const samples = result.skipped.slice(0, 3).map(function(s) { return s.name + '(' + s.reason + ')' }).join('；')
      msg += '，跳过 ' + result.skipped.length + ' 条（' + samples + '）'
      ui.showToast(msg, 'info')
    } else {
      ui.showToast(msg, 'success')
    }
  } catch {
    ui.showToast('导入失败，请检查文件格式', 'error')
  }
  input.value = ''
}
</script>

<template>
  <div class="club-page">
    <!-- 顶部工具栏 -->
    <div class="toolbar">
      <div class="tabs">
        <button :class="{ active: activeTab === 'clubs' }" @click="activeTab = 'clubs'">社团管理</button>
        <button :class="{ active: activeTab === 'select' }" @click="activeTab = 'select'">选社团</button>
      </div>
      <div class="toolbar-actions">
        <button class="btn-sm" @click="onExportRoster">导出花名册</button>
        <button class="btn-sm" @click="onExportSummary">导出汇总表</button>
        <button class="btn-sm" @click="onImportSummaryClick">导入汇总表</button>
        <button class="btn-sm" @click="onRandomAssign">随机分配未选学生</button>
        <input ref="summaryFileInput" type="file" accept=".xlsx,.xls" @change="onSummaryFileChange" style="display:none">
      </div>
    </div>

    <!-- 统计栏 -->
    <div class="stats-bar">
      <span>社团 {{ store.stats.totalClubs }}</span>
      <span class="sep">|</span>
      <span>总容量 {{ store.stats.totalCapacity }}</span>
      <span class="sep">|</span>
      <span>学生 {{ store.stats.totalStudents }}</span>
      <span class="sep">|</span>
      <span>已选 {{ store.stats.totalSelected }}</span>
      <span class="sep">|</span>
      <span>未选 {{ store.stats.unselected }}</span>
      <span class="sep">|</span>
      <span>选择率 {{ store.stats.rate }}%</span>
    </div>

    <!-- Tab 1: 社团管理 -->
    <div class="tab-content" v-if="activeTab === 'clubs'">
      <div class="toolbar-row">
        <button class="btn-primary" @click="openAddClub">+ 新建社团</button>
        <button class="btn-sm" @click="onImportClubsClick">批量导入</button>
        <button class="btn-sm" @click="onExportClubTemplate">下载模板</button>
        <input ref="clubFileInput" type="file" accept=".xlsx,.xls" @change="onClubFileChange" style="display:none">
      </div>

      <!-- 社团列表（容量统计+编辑/删除合一） -->
      <div class="club-list" v-if="store.clubStats.length > 0">
        <div v-for="cs in store.clubStats" :key="cs.club.id" class="club-card">
          <div class="club-info">
            <div class="cap-header">
              <span class="cap-name">{{ cs.club.name }}</span>
              <span class="cap-teacher">{{ cs.club.teacher || '老师未定' }}</span>
              <span class="cap-count" :class="{ full: cs.isFull }">{{ cs.selected }}/{{ cs.club.capacity }}</span>
            </div>
            <div class="cap-bar">
              <div class="cap-fill" :class="{ full: cs.isFull }" :style="{ width: Math.min(cs.rate, 100) + '%' }"></div>
            </div>
            <div class="cap-info">
              <span>地点: {{ cs.club.location || '未定' }}</span>
              <span class="cap-remaining" :class="{ zero: cs.remaining <= 0 }">剩余 {{ cs.remaining }} 名额</span>
            </div>
            <div class="club-meta" v-if="cs.club.remark">
              <span>{{ cs.club.remark }}</span>
            </div>
          </div>
          <div class="club-actions">
            <button class="btn-sm" @click="openEditClub(cs.club)">编辑</button>
            <button class="btn-sm danger" @click="onDeleteClub(cs.club)">删除</button>
          </div>
        </div>
      </div>
      <div class="empty-state" v-else>
        <div class="icon">🎭</div>
        <h3>暂无社团</h3>
        <p>点击"新建社团"或"批量导入"Excel</p>
      </div>
    </div>

    <!-- Tab 2: 选社团 -->
    <div class="tab-content" v-if="activeTab === 'select'">
      <div class="toolbar-row">
        <input type="text" class="search-input" v-model="store.searchQuery" placeholder="搜索学生姓名/班级/社团（支持拼音首字母）">
        <button class="btn-sm" @click="onInitStudents" v-if="store.selections.length === 0">从学生库导入</button>
        <button class="btn-sm" @click="onSyncStudents" v-else>刷新学生名单</button>
        <button class="btn-sm danger" @click="onClearAll" v-if="store.selections.length > 0">清空选择</button>
      </div>

      <!-- 选社团表 -->
      <div class="table-wrap" v-if="store.filteredSelections.length > 0">
        <table class="data-table">
          <thead>
            <tr>
              <th>序号</th>
              <th>姓名</th>
              <th>年级</th>
              <th>班级</th>
              <th>选择社团</th>
              <th>负责老师</th>
              <th>活动地点</th>
              <th>剩余名额</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in store.filteredSelections" :key="item.s.idNumber || item.i">
              <td>{{ item.s.seq }}</td>
              <td class="name-cell">{{ item.s.studentName }}</td>
              <td>{{ item.s.grade || '-' }}</td>
              <td>{{ item.s.classNo || '-' }}</td>
              <td>
                <select
                  class="club-select"
                  :value="store.getSelectionClubId(item.i)"
                  @change="onSelectClub(item.i, ($event.target as HTMLSelectElement).value)"
                >
                  <option value="">— 未选 —</option>
                  <option v-for="ac in availableClubs" :key="ac.id" :value="ac.id" :disabled="ac.isFull && ac.id !== store.getSelectionClubId(item.i)">
                    {{ ac.label }}{{ ac.isFull ? '（已满）' : '' }}
                  </option>
                </select>
              </td>
              <td>
                <span v-if="item.s.clubName" class="teacher-cell">{{ store.getSelectionClub(item.i)?.teacher || '-' }}</span>
                <span v-else class="no-selection">-</span>
              </td>
              <td>
                <span v-if="item.s.clubName" class="location-cell">{{ store.getSelectionClub(item.i)?.location || '-' }}</span>
                <span v-else class="no-selection">-</span>
              </td>
              <td>
                <span v-if="item.s.clubName && store.getSelectionClubId(item.i)" class="remaining-tag" :class="{ zero: store.getClubRemaining(store.getSelectionClubId(item.i)) <= 0 }">
                  {{ store.getClubRemaining(store.getSelectionClubId(item.i)) }}
                </span>
                <span v-else class="no-selection">-</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="empty-state" v-else>
        <div class="icon">📝</div>
        <h3>暂无学生名单</h3>
        <p>点击"从学生库导入"加载学生名单</p>
      </div>
    </div>

    <!-- 社团编辑对话框 -->
    <ClubEditDialog
      :visible="showClubDialog"
      :club="editingClub"
      :is-edit="isEditClub"
      @close="showClubDialog = false"
      @save="onClubSave"
    />
  </div>
</template>

<style scoped>
.club-page { display: flex; flex-direction: column; height: 100%; padding: 16px; }
.toolbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 12px; flex-wrap: wrap; }
.tabs { display: flex; gap: 4px; }
.tabs button { padding: 8px 20px; border: 1px solid var(--gray-300); background: var(--bg-card); border-radius: 6px 6px 0 0; cursor: pointer; font-size: 14px; color: var(--gray-500); border-bottom: none; }
.tabs button.active { background: var(--primary); color: white; border-color: var(--primary); }
.toolbar-actions { display: flex; gap: 8px; }

.tab-content { flex: 1; overflow: auto; }
.toolbar-row { display: flex; gap: 8px; margin-bottom: 12px; align-items: center; flex-wrap: wrap; }
.search-input { padding: 7px 12px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; min-width: 220px; }

.btn-primary { padding: 7px 16px; background: #3b82f6; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 14px; }
.btn-primary:hover { background: var(--primary-dark); }
.btn-sm { padding: 5px 12px; border: 1px solid var(--gray-300); background: var(--bg-card); border-radius: 4px; cursor: pointer; font-size: 12px; }
.btn-sm:hover { background: var(--gray-50); }
.btn-sm.danger { color: var(--danger); border-color: var(--danger-light); }
.btn-sm.danger:hover { background: var(--danger-light); }

.stats-bar { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--gray-500); margin-bottom: 12px; padding: 8px 12px; background: var(--bg-card); border-radius: 6px; }
.sep { color: var(--gray-300); }

.club-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 10px; }
.club-card { display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; background: var(--bg-card); border: 1px solid var(--gray-200); border-radius: 8px; }
.club-info { flex: 1; min-width: 0; }
.cap-header { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.cap-name { font-weight: 600; font-size: 14px; }
.cap-teacher { font-size: 12px; color: var(--gray-500); }
.cap-count { font-size: 12px; color: var(--primary); margin-left: auto; }
.cap-count.full { color: var(--danger); }
.cap-bar { height: 6px; background: var(--gray-100); border-radius: 3px; overflow: hidden; margin-bottom: 6px; }
.cap-fill { height: 100%; background: var(--primary); transition: width 0.3s; }
.cap-fill.full { background: var(--danger); }
.cap-info { display: flex; justify-content: space-between; font-size: 12px; color: var(--gray-500); }
.cap-remaining { color: var(--primary); }
.cap-remaining.zero { color: var(--danger); }
.club-meta { font-size: 12px; color: var(--gray-400); margin-top: 4px; }
.club-actions { display: flex; gap: 6px; flex-shrink: 0; }

.table-wrap { flex: 1; overflow: auto; background: var(--bg-card); border-radius: 8px; border: 1px solid var(--gray-200); }
.data-table { width: 100%; border-collapse: collapse; font-size: 13px; }
thead th { background: var(--gray-50); padding: 10px 8px; text-align: center; font-weight: 600; color: var(--gray-600); border-bottom: 2px solid var(--gray-200); white-space: nowrap; position: sticky; top: 0; z-index: 1; }
tbody td { padding: 8px; border-bottom: 1px solid var(--gray-100); text-align: center; }
tbody tr:hover { background: var(--gray-50); }
.name-cell { font-weight: 600; white-space: nowrap;}
.club-select { padding: 4px 8px; border: 1px solid var(--gray-300); border-radius: 4px; font-size: 13px; cursor: pointer; min-width: 140px; }
.club-select:focus { outline: none; border-color: var(--primary); }
.remaining-tag { font-weight: 600; color: var(--primary); }
.remaining-tag.zero { color: var(--danger); }
.no-selection { color: var(--gray-300); }

.empty-state { text-align: center; padding: 60px 20px; color: var(--gray-400); flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.empty-state .icon { font-size: 48px; margin-bottom: 16px; }
.empty-state h3 { font-size: 16px; margin-bottom: 8px; color: var(--gray-500); }
.empty-state p { font-size: 13px; }
</style>
