<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useHygieneStore } from './store/useHygieneStore'
import { useStudentStore } from '../../shared/store/useStudentStore'
import { useUIStore } from '../../shared/store/useUIStore'
import GroupDialog from './components/GroupDialog.vue'
import AreaDialog from './components/AreaDialog.vue'
import { exportDutyExcel, exportAllDutiesExcel, dutyToText, printDuty, printDutyDetail, printAllDuties, exportGroupRosterExcel, printGroupRoster } from './utils/hygieneExport'
import type { HygieneGroup, HygieneArea, HygieneAssignment } from './store/useHygieneStore'

const store = useHygieneStore()
const studentStore = useStudentStore()
const ui = useUIStore()

const activeTab = ref<'config' | 'duty'>('config')
const showGroupDialog = ref(false)
const editingGroup = ref<HygieneGroup | null>(null)
const showAreaDialog = ref(false)
const editingArea = ref<HygieneArea | null>(null)

onMounted(function() {
  store.init()
  store.startAutoSave()
  studentStore.init()
})

onUnmounted(function() {
  store.stopAutoSave()
})

// ===== 学生导入 =====
function onImportStudents() {
  const total = studentStore.students.length
  if (total === 0) {
    ui.showToast('学生库为空，请先录入学生信息', 'error')
    return
  }
  const ok = confirm('从学生库导入 ' + total + ' 名学生到卫生值日名单？\n（未加入的将添加，已加入的自动更新姓名/性别）')
  if (!ok) return
  const r = store.importMembersFromStudents(studentStore.students, false)
  ui.showToast('新增 ' + r.added + ' 人，更新 ' + r.updated + ' 人', 'success')
}

function onReplaceStudents() {
  const total = studentStore.students.length
  if (total === 0) {
    ui.showToast('学生库为空，请先录入学生信息', 'error')
    return
  }
  const ok = confirm('清空现有值日名单后，重新导入 ' + total + ' 名学生？\n（成员的小组归属和岗位将被清除）')
  if (!ok) return
  const r = store.importMembersFromStudents(studentStore.students, true)
  ui.showToast('已重新导入 ' + r.added + ' 名学生', 'success')
}

function onSyncStudents() {
  const n = store.syncStudentInfo(studentStore.students)
  ui.showToast(n > 0 ? '已同步 ' + n + ' 条学生信息' : '名单已是最新', n > 0 ? 'success' : 'info')
}

// ===== 小组操作 =====
function openAddGroup() {
  editingGroup.value = null
  showGroupDialog.value = true
}
function openEditGroup(g: HygieneGroup) {
  editingGroup.value = JSON.parse(JSON.stringify(g)) as HygieneGroup
  showGroupDialog.value = true
}
function onDeleteGroup(g: HygieneGroup) {
  if (!confirm('确定删除小组「' + (g.name || g.no) + '」？\n组内成员将变为未分组，该组的值日记录将被删除。')) return
  store.deleteGroup(g.id)
  ui.showToast('小组已删除', 'info')
}
function onMoveGroup(g: HygieneGroup, dir: -1 | 1) {
  store.moveGroup(g.id, dir)
}

// ===== 区域操作 =====
function openAddArea() {
  editingArea.value = null
  showAreaDialog.value = true
}
function openEditArea(a: HygieneArea) {
  editingArea.value = JSON.parse(JSON.stringify(a)) as HygieneArea
  showAreaDialog.value = true
}
function onDeleteArea(a: HygieneArea) {
  if (!confirm('确定删除卫生区域「' + a.name + '」？')) return
  store.deleteArea(a.id)
  ui.showToast('区域已删除', 'info')
}

// ===== 值日生成（纯轮次序列，无日期/周次） =====
function onGenerateNext() {
  const r = store.generateNextRound()
  if (!r.ok) {
    ui.showToast(r.msg, 'error')
    return
  }
  ui.showToast(r.msg, 'success')
}

function onRegenerate() {
  const r = store.regenerateCurrentRound()
  if (!r.ok) {
    ui.showToast(r.msg, 'error')
    return
  }
  ui.showToast(r.msg, 'success')
}

function onRemoveLast() {
  if (!confirm('删除最近一轮的值日？')) return
  if (store.removeLastRound()) ui.showToast('已删除最近一轮值日', 'info')
  else ui.showToast('暂无值日记录', 'info')
}

function onClearDuties() {
  if (!confirm('确定清空全部值日记录？（分组、区域、成员、设置保留）')) return
  if (store.clearRounds()) ui.showToast('已清空全部值日记录', 'info')
  else ui.showToast('暂无值日记录', 'info')
}

// ===== 手动调整（按轮） =====
/** 展开当前轮的成员明细 */
const expandedDuty = ref<string | null>(null)
function toggleDuty(dutyId: string) {
  expandedDuty.value = expandedDuty.value === dutyId ? null : dutyId
}
function onAssignArea(dutyId: string, idx: number, e: Event) {
  const v = (e.target as HTMLSelectElement).value
  store.updateAssignment(dutyId, idx, { areaId: v })
}
function onAssignJob(dutyId: string, idx: number, e: Event) {
  const v = (e.target as HTMLInputElement).value
  store.updateAssignment(dutyId, idx, { post: v })
}

// ===== 导出 =====
async function onExportExcel() {
  if (!store.currentDuty) {
    ui.showToast('请先生成值日表', 'error')
    return
  }
  await exportDutyExcel(store.currentDuty)
  ui.showToast('值日表已导出', 'success')
}

async function onExportAllExcel() {
  if (store.duties.length === 0) {
    ui.showToast('请先生成值日记录', 'error')
    return
  }
  await exportAllDutiesExcel(store.duties)
  ui.showToast('全部轮次排班已导出', 'success')
}

function onCopyText() {
  if (!store.currentDuty) {
    ui.showToast('请先生成值日表', 'error')
    return
  }
  const text = dutyToText(store.currentDuty)
  navigator.clipboard?.writeText(text).then(function() {
    ui.showToast('值日表文本已复制', 'success')
  }).catch(function() {
    ui.showToast('复制失败，请手动复制', 'error')
  })
}

function onPrint() {
  if (!store.currentDuty) {
    ui.showToast('请先生成值日表', 'error')
    return
  }
  printDuty(store.currentDuty)
}

function onPrintDetail() {
  if (!store.currentDuty) {
    ui.showToast('请先生成值日表', 'error')
    return
  }
  printDutyDetail(store.currentDuty)
}

function onPrintAll() {
  if (store.duties.length === 0) {
    ui.showToast('请先生成值日表', 'error')
    return
  }
  printAllDuties(store.duties)
}

/** 导出值日小组名单（按小组分组，组别合并居中；无需生成值日轮次） */
async function onExportGroupRoster() {
  await exportGroupRosterExcel(store.groups, store.members, store.settings)
  ui.showToast('小组名单已导出', 'success')
}

/** 打印值日小组名单（A4，室外/室内色块区分） */
function onPrintGroupRoster() {
  printGroupRoster(store.groups, store.members, store.settings)
}

/** 移出小组：回到未分组名单（保留数据，不删除） */
function moveOut(m: { idNumber: string; name: string; groupId: string }) {
  if (!confirm('确定将 ' + m.name + ' 移出所在小组？\n（该生将回到未分组名单，仍保留卫生委员等岗位）')) return
  store.updateMember(m.idNumber, { groupId: '' })
  ui.showToast(m.name + ' 已移出小组，回到未分组名单', 'info')
}

// ===== 供模板使用的分组区域信息 =====
const groupNameOf = function(g: HygieneGroup) { return g.name || ('第' + g.no + '组') }

/** 卫生委员统计（人数不限，未分组的为监督岗） */
const monitorCount = computed(function() {
  return store.members.filter(function(m) { return m.post === '卫生委员' }).length
})
const ungroupedMonitorCount = computed(function() {
  return store.members.filter(function(m) { return m.post === '卫生委员' && !m.groupId }).length
})

/** 某轮分配中室内/室外人数（每轮两类都要覆盖） */
function indoorCount(duty: { assignments: { category: string }[] }): number {
  return duty.assignments.filter(function(a) { return a.category === '室内' }).length
}
function outdoorCount(duty: { assignments: { category: string }[] }): number {
  return duty.assignments.filter(function(a) { return a.category === '室外' }).length
}

/** 某轮值日的小组标签（模式1 = 男组 + 女组；模式2 = 单组） */
function dayGroupLabel(duty: { groupName: string; groupNo: string; group2Name?: string; group2No?: string }): string {
  const g1 = duty.groupName || ('第' + duty.groupNo + '组')
  const g2 = duty.group2Name || (duty.group2No ? '第' + duty.group2No + '组' : '')
  return g2 ? g1 + ' + ' + g2 : g1
}

/** 值日明细按小组分组展示（组1 在前；旧数据 assignment 无小组ID 时全部归组1） */
function dayUnits(duty: { groupId: string; groupName: string; groupNo: string; group2Id?: string; group2Name?: string; group2No?: string; assignments: HygieneAssignment[] }) {
  const units: { gid: string; title: string; items: HygieneAssignment[] }[] = []
  const list: { gid: string; title: string }[] = [
    { gid: duty.groupId, title: duty.groupName || ('第' + duty.groupNo + '组') }
  ]
  if (duty.group2Id) list.push({ gid: duty.group2Id, title: duty.group2Name || ('第' + duty.group2No + '组') })
  for (const u of list) {
    const items = duty.assignments.filter(function(a) { return !a.groupId || a.groupId === u.gid })
    if (items.length > 0) units.push({ gid: u.gid, title: u.title, items })
  }
  return units
}
</script>

<template>
  <div class="hygiene-page">
    <div class="tabs-bar">
      <button :class="{ active: activeTab === 'config' }" @click="activeTab = 'config'">分组与区域</button>
      <button :class="{ active: activeTab === 'duty' }" @click="activeTab = 'duty'">值日排班</button>
    </div>

    <datalist id="member-jobs">
      <option value="卫生委员"></option>
      <option value="组长"></option>
      <option v-for="j in store.areaJobs" :key="j" :value="j"></option>
    </datalist>

    <!-- ================= 分组与区域 ================= -->
    <div v-if="activeTab === 'config'" class="tab-panel">
      <!-- 学生库导入工具栏 -->
      <div class="toolbar">
        <div class="toolbar-left">
          <button class="btn btn-primary" @click="onImportStudents">从学生库导入成员</button>
          <button class="btn" @click="onReplaceStudents">清空后重新导入</button>
          <button class="btn" @click="onSyncStudents">同步学生信息</button>
          <button class="btn" @click="onExportGroupRoster">导出小组名单</button>
          <button class="btn" @click="onPrintGroupRoster">打印小组名单</button>
          <span class="toolbar-tip">值日成员：{{ store.members.length }} 人{{ store.ungroupedMembers.length > 0 ? '（未分组 ' + store.ungroupedMembers.length + ' 人）' : '' }} · 卫生委员 {{ monitorCount }} 人{{ ungroupedMonitorCount > 0 ? '（其中未分组监督 ' + ungroupedMonitorCount + ' 人）' : '' }}</span>
        </div>
      </div>

      <div class="config-grid">
        <!-- 小组列表 -->
        <div class="card">
          <div class="card-head">
            <span class="card-title">卫生小组（按顺序轮值）</span>
            <button class="btn btn-primary btn-sm" @click="openAddGroup">+ 新建小组</button>
          </div>
          <div class="group-list">
            <div v-if="store.sortedGroups.length === 0" class="empty-tip">还没有小组，点击「新建小组」创建</div>
            <div v-for="(g, gi) in store.sortedGroups" :key="g.id" class="group-card">
              <div class="group-main">
                <div class="group-name">
                  {{ groupNameOf(g) }}
                  <span v-if="g.gender === '男'" class="g-badge male">👦男生组</span>
                  <span v-else-if="g.gender === '女'" class="g-badge female">👧女生组</span>
                  <span v-else class="g-badge none">混合组</span>
                </div>
                <div class="group-stats">
                  共 {{ store.groupStats[g.id]?.total || 0 }} 人 · 男 {{ store.groupStats[g.id]?.male || 0 }} · 女 {{ store.groupStats[g.id]?.female || 0 }}
                </div>
              </div>
              <div class="group-actions">
                <button class="icon-btn" title="上移" :disabled="gi === 0" @click="onMoveGroup(g, -1)">↑</button>
                <button class="icon-btn" title="下移" :disabled="gi === store.sortedGroups.length - 1" @click="onMoveGroup(g, 1)">↓</button>
                <button class="icon-btn" title="编辑" @click="openEditGroup(g)">✎</button>
                <button class="icon-btn danger" title="删除" @click="onDeleteGroup(g)">✕</button>
              </div>
            </div>
          </div>
        </div>

        <!-- 卫生区域 -->
        <div class="card">
          <div class="card-head">
            <span class="card-title">卫生区域</span>
            <button class="btn btn-primary btn-sm" @click="openAddArea">+ 新建区域</button>
          </div>
          <div class="area-list">
            <div v-if="store.areas.length === 0" class="empty-tip">还没有区域，点击「新建区域」添加</div>
            <div v-for="a in store.areas" :key="a.id" class="area-row">
              <div class="area-info">
                <span class="area-name">{{ a.name }}</span>
                <span class="area-cat" :class="a.category === '室外' ? 'out' : 'in'">{{ a.category }}</span>
                <span class="area-need">需 {{ a.requiredCount }} 人</span>
                <span v-if="a.jobs" class="area-jobs">岗位：{{ a.jobs }}</span>
              </div>
              <div class="area-actions">
                <button class="icon-btn" title="编辑" @click="openEditArea(a)">✎</button>
                <button class="icon-btn danger" title="删除" @click="onDeleteArea(a)">✕</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 成员总览 -->
      <div class="card member-card">
        <div class="card-head">
          <span class="card-title">值日成员总览</span>
          <input v-model="store.searchQuery" class="search-input" placeholder="搜索姓名（支持拼音首字母，如 abdl）" />
        </div>
        <table class="data-table">
          <thead>
            <tr>
              <th>序号</th><th>姓名</th><th>性别</th><th>所属小组</th><th>岗位</th><th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="({ m }, i) in store.filteredMembers" :key="m.idNumber">
              <td>{{ i + 1 }}</td>
              <td>{{ m.name }}</td>
              <td>{{ m.gender }}</td>
              <td>
                <select class="cell-select" :value="m.groupId" @change="store.updateMember(m.idNumber, { groupId: ($event.target as HTMLSelectElement).value })">
                  <option value="">未分组</option>
                  <option v-for="g in store.sortedGroups" :key="g.id" :value="g.id">{{ groupNameOf(g) }}</option>
                </select>
              </td>
              <td>
                <div class="job-cell">
                  <input class="cell-input" :value="m.post" placeholder="岗位" list="member-jobs" @change="store.updateMember(m.idNumber, { post: ($event.target as HTMLInputElement).value })" />
                  <span v-if="m.post === '卫生委员'" class="monitor-badge" :class="{ sup: !m.groupId }">🧹卫生委员{{ !m.groupId ? '·监督' : '' }}</span>
                </div>
              </td>
              <td>
                <button v-if="m.groupId" class="btn btn-sm danger-text" @click="moveOut(m)">移出小组</button>
                <span v-else class="gray-tip">未分组</span>
              </td>
            </tr>
            <tr v-if="store.filteredMembers.length === 0">
              <td colspan="6" class="empty-cell">暂无成员，请从学生库导入或新建小组添加</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- ================= 值日排班 ================= -->
    <div v-else class="tab-panel">
      <!-- 设置面板 -->
      <div class="card">
        <div class="card-head">
          <span class="card-title">分配设置</span>
          <span class="card-tip">修改设置后点击「重新生成当前值日表」生效</span>
        </div>
        <div class="settings-grid">
          <div class="setting-block">
            <div class="setting-label">分配模式</div>
            <div class="radio-row">
              <label class="radio">
                <input type="radio" :checked="store.settings.mode === 'gender'" @change="store.updateSettings({ mode: 'gender' })" />
                <span>模式1：按性别分工</span>
              </label>
              <label class="radio">
                <input type="radio" :checked="store.settings.mode === 'nongender'" @change="store.updateSettings({ mode: 'nongender' })" />
                <span>模式2：不按性别分工</span>
              </label>
            </div>
            <div v-if="store.settings.mode === 'gender'" class="sub-opts">
              <label class="inline-opt">
                性别分工方向：
                <select :value="store.settings.genderMapping" @change="store.updateSettings({ genderMapping: ($event.target as HTMLSelectElement).value as any })">
                  <option value="男外女内">男生室外 · 女生室内</option>
                  <option value="男内女外">男生室内 · 女生室外</option>
                </select>
              </label>
              <label class="inline-opt">
                <input type="checkbox" :checked="store.settings.autoComplement" @change="store.updateSettings({ autoComplement: ($event.target as HTMLInputElement).checked })" />
                人数不足自动互补（默认关闭：男组只负责室外、女组只负责室内，人少岗位留空、人多本类消化；开启后男少由女生补室外、女少由男生补室内）
              </label>
              <span class="tip">模式1 需按性别分别建组：在「分组与区域」新建小组时选择组类型「男生组」/「女生组」。排班时每天由 1 个男生组 + 1 个女生组同时值日，两个序列分别轮换。</span>
            </div>
          </div>

          <div v-if="store.settings.mode === 'nongender'" class="setting-block">
            <div class="setting-label">模式2 子模式</div>
            <div class="radio-row">
              <label class="radio">
                <input type="radio" :checked="store.settings.subMode === 'whole'" @change="store.updateSettings({ subMode: 'whole' })" />
                <span>子模式A：整块包干</span>
              </label>
              <label class="radio">
                <input type="radio" :checked="store.settings.subMode === 'even'" @change="store.updateSettings({ subMode: 'even' })" />
                <span>子模式B：人数均分</span>
              </label>
            </div>
            <div class="sub-opts">
              <span class="tip">两种子模式都保证每天同时覆盖室内与室外卫生：A 按成员顺序依次分配到全部区域（确定、好调整）；B 随机打散后均分到室内外全部区域。若某天某类无人，自动从另一类补位。</span>
            </div>
          </div>

          <div class="setting-block">
            <div class="setting-label">轮换规则</div>
            <div class="radio-row column">
              <label class="inline-opt">
                <input type="checkbox" :checked="store.settings.postRotation" @change="store.updateSettings({ postRotation: ($event.target as HTMLInputElement).checked })" />
                岗位轮换（同一小组多次值日时组内自动调换岗位）
              </label>
            </div>
          </div>
        </div>
        <div class="card-tip" style="margin-top:8px;">值日按「轮次」推进（第1轮 → 第2轮 → …），不绑定日期与周次，节假日调休无需调整排班。</div>
      </div>

      <!-- 当前轮值日提示（无日期） -->
      <div v-if="store.currentDuty" class="current-banner">
        📌 当前值日（第 {{ store.currentDuty.roundNo }} 轮）：
        <b>{{ store.currentDuty.groupName || ('第' + store.currentDuty.groupNo + '组') }}</b>
        <template v-if="store.currentDuty.group2Id"> + <b>{{ store.currentDuty.group2Name || ('第' + store.currentDuty.group2No + '组') }}</b></template>
        ｜ 室内 {{ indoorCount(store.currentDuty) }} 人 · 室外 {{ outdoorCount(store.currentDuty) }} 人
        <span class="tip">值日不绑定日期：本轮执行完毕后点「生成下一轮」即可推进</span>
      </div>

      <!-- 值日表（当前轮） -->
      <div class="card">
        <div class="card-head">
          <span class="card-title">
            当前值日
            <span v-if="store.currentDuty" class="duty-meta">
              【第 {{ store.currentDuty.roundNo }} 轮】
            </span>
            <span v-else class="duty-meta">（尚未生成）</span>
          </span>
          <div class="btn-group">
            <button class="btn btn-primary" @click="onGenerateNext">生成下一轮</button>
            <button class="btn" @click="onRegenerate">重新生成当前轮</button>
            <button class="btn" @click="onRemoveLast">撤销最近一轮</button>
            <button class="btn danger-text" @click="onClearDuties">清空全部</button>
          </div>
        </div>

        <div v-if="store.currentDuty" class="duty-body">
          <div class="duty-tip">
            <span class="tip">模式1：每轮由「1 个男生组 + 1 个女生组」同时值日（男组负责室外、女组负责室内，可切换方向），两组分别轮换，室内外每轮都有保障；模式2：每轮一个小组负责全部区域。展开可手动修改岗位与卫生区域（区域责任到人）。值日按轮次推进，不依赖日历。</span>
          </div>
          <table class="data-table">
            <thead>
              <tr>
                <th>轮次</th><th>值日小组</th><th>人数</th><th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr
                class="day-row"
                :class="{ expanded: expandedDuty === store.currentDuty.id }"
                @click="toggleDuty(store.currentDuty.id)"
              >
                <td>第 {{ store.currentDuty.roundNo }} 轮</td>
                <td>
                  <template v-if="store.currentDuty.group2Id">
                    <span class="duty-group-tag male">👦 {{ store.currentDuty.groupName || ('第' + store.currentDuty.groupNo + '组') }}</span>
                    <span class="duty-group-sep">+</span>
                    <span class="duty-group-tag female">👧 {{ store.currentDuty.group2Name || ('第' + store.currentDuty.group2No + '组') }}</span>
                  </template>
                  <template v-else>
                    {{ store.currentDuty.groupName || ('第' + store.currentDuty.groupNo + '组') }}
                  </template>
                  <span v-if="store.currentDuty.assignments.length === 0" class="gray-tip">（未分配成员）</span>
                </td>
                <td>
                  <template v-if="store.currentDuty.assignments.length > 0">
                    <span class="cat-count in">室内 {{ indoorCount(store.currentDuty) }}</span>
                    <span class="cat-count out">室外 {{ outdoorCount(store.currentDuty) }}</span>
                  </template>
                  <span v-else class="gray-tip">-</span>
                </td>
                <td class="row-ops" @click.stop>
                  <button class="btn btn-sm" @click="toggleDuty(store.currentDuty.id)">{{ expandedDuty === store.currentDuty.id ? '收起' : '展开明细' }}</button>
                </td>
              </tr>
              <!-- 展开的明细行 -->
              <tr v-if="expandedDuty === store.currentDuty.id" class="expand-row">
                <td :colspan="4">
                  <div class="expand-body">
                    <div v-if="store.settings.mode === 'gender' && store.currentDuty.group2Id" class="gender-note">
                      按性别分工：男生小组（{{ store.currentDuty.groupName || ('第' + store.currentDuty.groupNo + '组') }}）负责{{ store.settings.genderMapping === '男外女内' ? '室外' : '室内' }}为主 · 女生小组（{{ store.currentDuty.group2Name || ('第' + store.currentDuty.group2No + '组') }}）负责{{ store.settings.genderMapping === '男外女内' ? '室内' : '室外' }}为主<template v-if="store.settings.autoComplement">（人数不足自动互补，确保每轮室内室外都有人）</template><template v-else>（两组各负其责，人少岗位留空、人多本类消化）</template>
                    </div>
                    <div v-for="grp in dayUnits(store.currentDuty)" :key="grp.gid" class="expand-grp">
                      <div class="grp-title">{{ grp.title }}（{{ grp.items.length }} 人）</div>
                      <table class="data-table">
                        <thead>
                          <tr><th>序号</th><th>姓名</th><th>性别</th><th>岗位</th><th>区域分类</th><th>卫生区域</th></tr>
                        </thead>
                        <tbody>
                          <tr v-for="(as, i) in grp.items" :key="as.idNumber + '-' + i">
                            <td>{{ i + 1 }}</td>
                            <td>{{ as.name }}</td>
                            <td>{{ as.gender }}</td>
                            <td>
                              <input class="cell-input" :value="as.post" list="member-jobs" @change="onAssignJob(store.currentDuty.id, store.currentDuty.assignments.indexOf(as), $event)" />
                            </td>
                            <td><span class="cat-badge" :class="as.category === '室外' ? 'out' : 'in'">{{ as.category }}</span></td>
                            <td>
                              <select class="cell-select wide" :value="as.areaId" @change="onAssignArea(store.currentDuty.id, store.currentDuty.assignments.indexOf(as), $event)">
                                <option value="">未分配</option>
                                <optgroup label="室外">
                                  <option v-for="a in store.outdoorAreas" :key="a.id" :value="a.id">{{ a.name }}（{{ a.requiredCount }}人）</option>
                                </optgroup>
                                <optgroup label="室内">
                                  <option v-for="a in store.indoorAreas" :key="a.id" :value="a.id">{{ a.name }}（{{ a.requiredCount }}人）</option>
                                </optgroup>
                              </select>
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <div v-if="store.currentDuty.assignments.length === 0" class="empty-cell">本轮小组暂无成员，请先在「分组与区域」中分配</div>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          <div class="export-bar">
            <button class="btn" @click="onExportExcel">导出本轮 Excel</button>
            <button class="btn" @click="onExportAllExcel">导出全部轮次</button>
            <button class="btn" @click="onCopyText">复制文本</button>
            <button class="btn" @click="onPrint">打印本轮（总览）</button>
            <button class="btn" @click="onPrintDetail">打印本轮（明细）</button>
            <button class="btn" @click="onPrintAll">打印全部轮次</button>
          </div>
        </div>
        <div v-else class="empty-tip pad">点击「生成下一轮」生成第 1 轮值日（每轮一个/组小组轮值，不绑定日期）</div>
      </div>

      <!-- 历史轮次 -->
      <div v-if="store.duties.length > 1" class="card">
        <div class="card-head">
          <span class="card-title">历史轮次（{{ store.duties.length }} 轮）</span>
        </div>
        <table class="data-table">
          <thead>
            <tr><th>轮次</th><th>值日小组</th><th>人数</th></tr>
          </thead>
          <tbody>
            <tr v-for="d in store.duties" :key="d.id">
              <td>第 {{ d.roundNo }} 轮</td>
              <td><span class="history-group-tag">{{ dayGroupLabel(d) }}</span></td>
              <td>
                <template v-if="d.assignments.length > 0">
                  <span class="cat-count in">室内 {{ indoorCount(d) }}</span>
                  <span class="cat-count out">室外 {{ outdoorCount(d) }}</span>
                </template>
                <span v-else class="gray-tip">-</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <GroupDialog :visible="showGroupDialog" :group="editingGroup" @close="showGroupDialog = false" />
    <AreaDialog :visible="showAreaDialog" :area="editingArea" @close="showAreaDialog = false" />
  </div>
</template>

<style scoped>
.hygiene-page { padding: 20px; overflow-y: auto; height: 100%; }
.tabs-bar { display: flex; gap: 8px; margin-bottom: 16px; border-bottom: 2px solid var(--gray-200); }
.tabs-bar button { background: none; border: none; padding: 9px 18px; font-size: 14px; color: var(--gray-500); cursor: pointer; border-bottom: 3px solid transparent; margin-bottom: -2px; font-family: inherit; }
.tabs-bar button.active { color: var(--primary); border-bottom-color: var(--primary); font-weight: 600; }
.tab-panel { display: flex; flex-direction: column; gap: 16px; }

.toolbar { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.toolbar-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.toolbar-tip { font-size: 13px; color: var(--gray-500); margin-left: 8px; }

.config-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; }
@media (max-width: 1000px) { .config-grid { grid-template-columns: 1fr; } }

.card { background: var(--bg-card); border-radius: 10px; padding: 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.08); border: 1px solid var(--gray-200); }
.card-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 8px; flex-wrap: wrap; }
.card-title { font-size: 15px; font-weight: 600; color: var(--gray-700); }
.card-tip { font-size: 12px; color: var(--gray-400); }
.btn-sm { padding: 5px 10px; font-size: 12px; }
.btn-group { display: flex; gap: 8px; flex-wrap: wrap; }
.danger-text { color: var(--danger); border-color: var(--danger-light); background: var(--danger-light); }
.danger-text:hover { background: var(--danger); color: white; }

.group-list { display: flex; flex-direction: column; gap: 6px; max-height: 320px; overflow-y: auto; }
.group-card { display: flex; justify-content: space-between; align-items: center; padding: 9px 12px; background: var(--gray-50); border-radius: 8px; }
.group-name { font-size: 14px; font-weight: 600; color: var(--gray-800); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.g-badge { font-size: 11px; padding: 1px 8px; border-radius: 9px; font-weight: 600; }
.g-badge.male { background: var(--info-light); color: var(--info); }
.g-badge.female { background: var(--warning-light); color: var(--warning); }
.g-badge.none { background: var(--gray-100); color: var(--gray-500); }
.group-stats { font-size: 12px; color: var(--gray-500); margin-top: 2px; }
.group-actions { display: flex; gap: 4px; }
.icon-btn { width: 26px; height: 26px; border: 1px solid var(--gray-300); background: var(--bg-card); border-radius: 5px; cursor: pointer; color: var(--gray-600); font-size: 13px; line-height: 1; }
.icon-btn:hover { background: var(--gray-100); }
.icon-btn.danger:hover { background: var(--danger); color: white; border-color: var(--danger); }
.icon-btn:disabled { opacity: 0.35; cursor: not-allowed; }

.area-list { display: flex; flex-direction: column; gap: 6px; max-height: 320px; overflow-y: auto; }
.area-row { display: flex; justify-content: space-between; align-items: center; padding: 9px 12px; background: var(--gray-50); border-radius: 8px; }
.area-info { display: flex; align-items: center; gap: 8px; }
.area-name { font-size: 14px; font-weight: 500; color: var(--gray-800); }
.area-cat { font-size: 11px; padding: 2px 8px; border-radius: 10px; font-weight: 600; }
.area-cat.out { background: var(--warning-light); color: var(--warning); }
.area-cat.in { background: var(--info-light); color: var(--info); }
.area-need { font-size: 12px; color: var(--gray-500); }
.area-jobs { font-size: 12px; color: var(--primary); background: var(--primary-light); padding: 2px 8px; border-radius: 10px; }
.area-actions { display: flex; gap: 4px; }

.member-card { }
.search-input { padding: 6px 12px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 13px; width: 260px; font-family: inherit; }
.search-input:focus { outline: none; border-color: var(--primary); }

.data-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.data-table th, .data-table td { border: 1px solid var(--gray-200); padding: 7px 8px; text-align: center; }
.data-table th { background: var(--gray-50); color: var(--gray-600); font-weight: 600; }
.data-table tr:hover td { background: var(--gray-50); }
.empty-cell { color: var(--gray-400); padding: 18px; }
.cell-select { padding: 4px 6px; border: 1px solid var(--gray-300); border-radius: 4px; font-size: 12px; font-family: inherit; max-width: 130px; }
.cell-select.wide { max-width: 220px; }
.cell-input { padding: 4px 8px; border: 1px solid var(--gray-300); border-radius: 4px; font-size: 12px; width: 110px; font-family: inherit; }
.job-cell { display: flex; align-items: center; justify-content: center; gap: 6px; flex-wrap: wrap; }
.gray-tip { font-size: 12px; color: var(--gray-400); }
.monitor-badge { font-size: 11px; padding: 2px 8px; border-radius: 10px; background: var(--success-light); color: var(--success); font-weight: 600; white-space: nowrap; }
.monitor-badge.sup { background: var(--warning-light); color: var(--warning); }

.settings-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }
.setting-block { display: flex; flex-direction: column; gap: 8px; }
.setting-label { font-size: 13px; font-weight: 600; color: var(--gray-600); }
.radio-row { display: flex; gap: 8px; flex-wrap: wrap; }
.radio-row.column { flex-direction: column; gap: 6px; }
.radio { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--gray-600); cursor: pointer; }
.inline-opt { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--gray-600); }
.inline-opt select { padding: 4px 8px; border: 1px solid var(--gray-300); border-radius: 4px; font-size: 12px; font-family: inherit; }
.sub-opts { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; background: var(--gray-50); border-radius: 6px; }

.duty-meta { font-size: 13px; color: var(--primary); margin-left: 6px; }
.duty-body { display: flex; flex-direction: column; gap: 10px; }
.duty-tip { font-size: 12px; color: var(--gray-400); }
.tip { font-size: 12px; color: var(--gray-400); }
.cat-badge { font-size: 11px; padding: 2px 8px; border-radius: 10px; font-weight: 600; }
.cat-badge.out { background: var(--warning-light); color: var(--warning); }
.cat-badge.in { background: var(--info-light); color: var(--info); }
.export-bar { display: flex; gap: 8px; margin-top: 6px; flex-wrap: wrap; }
.empty-tip { color: var(--gray-400); font-size: 13px; text-align: center; padding: 12px; }
.empty-tip.pad { padding: 28px; }

.current-banner { background: var(--primary-light); border: 1px solid var(--primary); color: var(--primary); border-radius: 10px; padding: 10px 16px; font-size: 14px; }
.current-banner b { font-weight: 700; }
.day-row { cursor: pointer; }
.day-row.expanded td { background: var(--primary-light); }
.duty-group-tag { font-size: 12px; padding: 2px 9px; border-radius: 10px; font-weight: 600; white-space: nowrap; }
.duty-group-tag.male { background: var(--info-light); color: var(--info); }
.duty-group-tag.female { background: var(--warning-light); color: var(--warning); }
.duty-group-sep { margin: 0 5px; color: var(--gray-400); }
.cat-count { font-size: 11px; padding: 2px 8px; border-radius: 10px; font-weight: 600; margin: 0 3px; white-space: nowrap; }
.cat-count.in { background: var(--info-light); color: var(--info); }
.cat-count.out { background: var(--warning-light); color: var(--warning); }
.row-ops { white-space: nowrap; }
.expand-row td { padding: 10px; background: var(--gray-50); }
.expand-body { display: flex; flex-direction: column; gap: 8px; }
.expand-head { display: flex; align-items: center; gap: 14px; }
.gender-note { font-size: 12px; color: var(--primary); background: var(--primary-light); padding: 6px 10px; border-radius: 6px; }
.expand-grp { display: flex; flex-direction: column; gap: 4px; }
.grp-title { font-size: 13px; font-weight: 600; color: var(--gray-700); background: var(--gray-100); padding: 5px 10px; border-radius: 5px; }
.history-group-tag { display: inline-block; margin: 2px 4px 2px 0; padding: 2px 8px; background: var(--gray-100); border-radius: 9px; font-size: 12px; color: var(--gray-600); }
</style>
