<script setup lang="ts">
import { onMounted, onUnmounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useStudentStore } from '../../shared/store/useStudentStore'
import EditorHeader from '../../components/layout/EditorHeader.vue'
import EditorSidebar from '../../components/layout/EditorSidebar.vue'
import TabBasicInfo from '../../components/business/TabBasicInfo.vue'
import TabFamilyInfo from '../../components/business/TabFamilyInfo.vue'
import TabTemplatePreview from '../../components/business/TabTemplatePreview.vue'
import { useUIStore } from '../../shared/store/useUIStore'
import { APP_SLOGAN_WARM } from '../../shared/utils/appVersion'

const store = useStudentStore()
const ui = useUIStore()
const route = useRoute()
const router = useRouter()

onMounted(function() {
  store.init()
  // 自动保存由 App.vue 全局统一管理（学生+家庭信息同步），此处不再单独启停
  document.addEventListener('keydown', onKeyDown)
  document.addEventListener('close-modal', onCloseModal)
  document.addEventListener('confirm-reset', onConfirmReset)
  // 首次挂载（从基础信息页带参跳转进来）即定位
  applyDeepLink()
})

/**
 * 带参跳转入口（基础信息编辑弹窗的「去困难认定完善家庭信息」）：
 * ?student=身份证号&seq=序号&name=姓名&tab=family
 *
 * 用「路由参数 watch」而不是 onActivated：App.vue 的 <keep-alive><router-view/></keep-alive>
 * 实际并未缓存页面组件（实测每次切换都会重建），onActivated 不会触发；
 * watch 在「重建后重新进入」和「将来真的启用缓存后复用实例」两种情况下都能生效。
 */
watch(function() { return route.query }, function() { applyDeepLink() })

function applyDeepLink() {
  const q = route.query
  const studentId = typeof q.student === 'string' ? q.student : ''
  const seq = typeof q.seq === 'string' ? q.seq : ''
  const name = typeof q.name === 'string' ? q.name : ''
  const tab = typeof q.tab === 'string' ? q.tab : ''
  if (!studentId && !seq && !name) return

  if (store.students.length === 0) store.init()
  let idx = -1
  // 身份证号唯一，优先；序号/姓名用于旧数据或手工补录的学生
  if (studentId) idx = store.students.findIndex(function(s) { return s.idNumber === studentId })
  if (idx < 0 && seq) idx = store.students.findIndex(function(s) { return String(s.seq) === seq })
  if (idx < 0 && name) idx = store.students.findIndex(function(s) { return s.name === name })

  if (idx >= 0) {
    store.searchQuery = '' // 清掉侧栏搜索词，保证选中的学生在名单里可见
    store.selectStudent(idx)
  }
  if (tab === 'family' || tab === 'basic' || tab === 'template') store.switchTab(tab)

  // 参数用完即清：否则从其它页面切回本页（keep-alive 复用）会被重复定位
  router.replace({ path: route.path })
}

onUnmounted(function() {
  document.removeEventListener('keydown', onKeyDown)
  document.removeEventListener('close-modal', onCloseModal)
  document.removeEventListener('confirm-reset', onConfirmReset)
})

function onKeyDown(e: KeyboardEvent) {
  const tag = (e.target as HTMLElement).tagName
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
  if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    if (store.currentIndex > 0) store.selectStudent(store.currentIndex - 1)
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    if (store.currentIndex < store.students.length - 1) store.selectStudent(store.currentIndex + 1)
  }
}

function onCloseModal() { store.closeModal() }

function onConfirmReset() {
  store.closeModal()
  store.resetToEmbedded()
  ui.showToast('数据已重置为原始数据', 'success')
}
</script>

<template>
  <div class="difficulty-page">
    <EditorHeader />
    <div class="main">
      <EditorSidebar />
      <div class="content">
        <div class="tabs">
          <div class="tab" :class="{ active: store.currentTab === 'basic' }" @click="store.switchTab('basic')">学生基本信息</div>
          <div class="tab" :class="{ active: store.currentTab === 'family' }" @click="store.switchTab('family')">家庭基本信息</div>
          <div class="tab" :class="{ active: store.currentTab === 'template' }" @click="store.switchTab('template')">模板预览与导出</div>
        </div>
        <div class="tab-content">
          <div v-if="store.students.length === 0" class="empty-state">
            <div class="icon">📋</div>
            <h3>暂无数据</h3>
            <p>请导入学生困难认定基础信息表</p>
          </div>
          <TabBasicInfo v-else-if="store.currentTab === 'basic'" />
          <TabFamilyInfo v-else-if="store.currentTab === 'family'" />
          <TabTemplatePreview v-else-if="store.currentTab === 'template'" />
        </div>
        <div class="brand-foot" :title="APP_SLOGAN_WARM">{{ APP_SLOGAN_WARM }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.difficulty-page { display: flex; flex-direction: column; height: 100%; }
.main { display: flex; flex: 1; overflow: hidden; }
.content { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
.tabs { display: flex; background: var(--bg-card); border-bottom: 1px solid var(--gray-200); padding: 0 16px; flex-shrink: 0; overflow-x: auto; scrollbar-width: none; }
.tabs::-webkit-scrollbar { display: none; }
.tab { padding: 12px 20px; font-size: 14px; font-weight: 500; color: var(--gray-500); cursor: pointer; border-bottom: 2px solid transparent; transition: all 0.15s; white-space: nowrap; flex: 0 0 auto; }
.tab:hover { color: var(--gray-700); }
.tab.active { color: var(--primary); border-bottom-color: var(--primary); }
.tab-content { flex: 1; overflow-y: auto; padding: 20px; }
.brand-foot {
  flex: 0 0 auto;
  text-align: right;
  padding: 5px 16px 7px;
  font-size: 11px;
  letter-spacing: 0.5px;
  color: var(--gray-400);
  user-select: none;
}
.brand-foot::before { content: '—'; margin-right: 8px; opacity: 0.5; }
.empty-state { text-align: center; padding: 60px 20px; color: var(--gray-400); }
.empty-state .icon { font-size: 48px; margin-bottom: 16px; }
.empty-state h3 { font-size: 16px; margin-bottom: 8px; color: var(--gray-500); }

/* 移动端：左右双栏改为上下布局（学生选择条在上、内容在下），标签栏不换行、字号收紧 */
@media (max-width: 640px) {
  .main { flex-direction: column; }
  .tabs { padding: 0 8px; }
  .tab { padding: 10px 10px; font-size: 13px; }
  .tab-content { padding: 12px; }
  .brand-foot { padding: 4px 12px 6px; font-size: 10px; }
}
</style>
