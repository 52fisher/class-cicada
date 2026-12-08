<script setup lang="ts">
import { useStudentStore } from '../../shared/store/useStudentStore'
import { getStudentStatus } from '../../shared/utils/formatHelper'

const store = useStudentStore()
</script>

<template>
  <div class="sidebar">
    <div class="sidebar-search">
      <input type="text" placeholder="搜索姓名/身份证/序号（支持拼音首字母）..." v-model="store.searchQuery">
    </div>
    <div class="sidebar-stats">
      <div class="stat"><div class="dot status-complete"></div>完成 {{ store.stats.complete }}</div>
      <div class="stat"><div class="dot status-partial"></div>部分 {{ store.stats.partial }}</div>
      <div class="stat"><div class="dot status-empty"></div>未填 {{ store.stats.empty }}</div>
    </div>
    <div class="student-list">
      <template v-if="store.filteredStudents.length === 0">
        <div class="empty-state"><div class="icon">📋</div><h3>未找到学生</h3></div>
      </template>
      <div
        v-for="item in store.filteredStudents"
        :key="item.i"
        class="student-item"
        :class="{ active: item.i === store.currentIndex }"
        @click="store.selectStudent(item.i)"
      >
        <span class="seq">{{ item.s.seq || '' }}</span>
        <span class="name">{{ item.s.name || '未命名' }}</span>
        <div class="status-icon" :class="'status-' + getStudentStatus(item.s)"></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sidebar { width: var(--sidebar-width); background: var(--bg-card); border-right: 1px solid var(--gray-200); display: flex; flex-direction: column; flex-shrink: 0; }
.sidebar-search { padding: 12px; border-bottom: 1px solid var(--gray-200); }
.sidebar-search input { width: 100%; padding: 8px 12px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 13px; outline: none; }
.sidebar-search input:focus { border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-light); }
.sidebar-stats { padding: 8px 12px; border-bottom: 1px solid var(--gray-200); display: flex; gap: 8px; font-size: 12px; color: var(--gray-500); }
.sidebar-stats .stat { display: flex; align-items: center; gap: 4px; }
.sidebar-stats .dot { width: 8px; height: 8px; border-radius: 50%; }
.student-list { flex: 1; overflow-y: auto; }
.student-item { padding: 10px 14px; border-bottom: 1px solid var(--gray-100); cursor: pointer; display: flex; align-items: center; gap: 8px; transition: background 0.1s; }
.student-item:hover { background: var(--gray-50); }
.student-item.active { background: var(--primary-light); border-left: 3px solid var(--primary); }
.student-item .seq { font-size: 12px; color: var(--gray-400); min-width: 24px; }
.student-item .name { font-size: 13px; font-weight: 500; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.student-item .status-icon { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.status-complete { background: var(--success); }
.status-partial { background: var(--warning); }
.status-empty { background: var(--gray-300); }
.empty-state { text-align: center; padding: 60px 20px; color: var(--gray-400); }
.empty-state .icon { font-size: 48px; margin-bottom: 16px; }
.empty-state h3 { font-size: 16px; margin-bottom: 8px; color: var(--gray-500); }

@media (max-width: 768px) {
  .sidebar { width: 200px; }
}
@media (max-width: 640px) {
  /* 手机：左侧固定栏改为顶部横向学生条，避免左右双栏把内容压到极窄 */
  .sidebar { width: 100%; height: auto; max-height: 172px; border-right: none; border-bottom: 1px solid var(--gray-200); }
  .sidebar-search { padding: 8px 10px; }
  .sidebar-search input { font-size: 13px; padding: 7px 10px; }
  .sidebar-stats { padding: 6px 10px; flex-direction: row; gap: 10px; font-size: 11px; }
  .student-list { display: flex; overflow-x: auto; overflow-y: hidden; }
  .student-list::-webkit-scrollbar { height: 5px; }
  .student-item { flex: 0 0 auto; border-bottom: none; border-right: 1px solid var(--gray-100); padding: 8px 12px; gap: 6px; }
  .student-item .seq { min-width: 18px; }
  .student-item .name { max-width: 86px; }
}
</style>
