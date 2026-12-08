<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useStudentStore } from '../shared/store/useStudentStore'
import EditorHeader from '../components/layout/EditorHeader.vue'
import EditorSidebar from '../components/layout/EditorSidebar.vue'
import TabBasicInfo from '../components/business/TabBasicInfo.vue'
import TabFamilyInfo from '../components/business/TabFamilyInfo.vue'
import TabTemplatePreview from '../components/business/TabTemplatePreview.vue'
import MyToast from '../components/common/MyToast.vue'
import MyModal from '../components/common/MyModal.vue'

const store = useStudentStore()
const tabContentRef = ref<HTMLElement>()

onMounted(function() {
  store.init()
  store.startAutoSave()

  // 键盘快捷键：非输入框时左右切换学生
  document.addEventListener('keydown', onKeyDown)

  // 模态弹窗事件
  document.addEventListener('close-modal', onCloseModal)
  document.addEventListener('confirm-reset', onConfirmReset)
})

onUnmounted(function() {
  store.stopAutoSave()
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

function onCloseModal() {
  store.closeModal()
}

function onConfirmReset() {
  store.closeModal()
  store.resetToEmbedded()
  store.showToast('数据已重置为原始数据', 'success')
}
</script>

<template>
  <div class="page-root">
    <!-- 全局CSS变量 -->
    <Teleport to="head">
      <component :is="'style'" v-if="true">
        :root {
          --primary: #2563eb;
          --primary-light: #dbeafe;
          --primary-dark: #1d4ed8;
          --success: #16a34a;
          --success-light: #dcfce7;
          --warning: #d97706;
          --warning-light: #fef3c7;
          --danger: #dc2626;
          --danger-light: #fee2e2;
          --info: #0891b2;
          --info-light: #cffafe;
          --gray-50: #f9fafb;
          --gray-100: #f3f4f6;
          --gray-200: #e5e7eb;
          --gray-300: #d1d5db;
          --gray-400: #9ca3af;
          --gray-500: #6b7280;
          --gray-600: #4b5563;
          --gray-700: #374151;
          --gray-800: #1f2937;
          --gray-900: #111827;
          --sidebar-width: 280px;
          --header-height: 56px;
        }
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif; background: var(--gray-100); color: var(--gray-800); overflow: hidden; height: 100vh; }
        ::-webkit-scrollbar { width: 8px; height: 8px; }
        ::-webkit-scrollbar-track { background: var(--gray-100); }
        ::-webkit-scrollbar-thumb { background: var(--gray-300); border-radius: 4px; }
        ::-webkit-scrollbar-thumb:hover { background: var(--gray-400); }
      </component>
    </Teleport>

    <EditorHeader />

    <div class="main">
      <EditorSidebar />

      <div class="content">
        <div class="tabs">
          <div class="tab" :class="{ active: store.currentTab === 'basic' }" @click="store.switchTab('basic')">学生基本信息</div>
          <div class="tab" :class="{ active: store.currentTab === 'family' }" @click="store.switchTab('family')">家庭基本信息</div>
          <div class="tab" :class="{ active: store.currentTab === 'template' }" @click="store.switchTab('template')">模板预览与导出</div>
        </div>
        <div class="tab-content" ref="tabContentRef">
          <div v-if="store.students.length === 0" class="empty-state">
            <div class="icon">📥</div>
            <h3>暂无数据</h3>
            <p>请导入学生困难认定基础信息表</p>
          </div>
          <TabBasicInfo v-else-if="store.currentTab === 'basic'" />
          <TabFamilyInfo v-else-if="store.currentTab === 'family'" />
          <TabTemplatePreview v-else-if="store.currentTab === 'template'" />
        </div>
      </div>
    </div>

    <MyToast />
    <MyModal />
  </div>
</template>

<style scoped>
.main { display: flex; height: calc(100vh - var(--header-height)); }
.content { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
.tabs { display: flex; background: var(--bg-card); border-bottom: 1px solid var(--gray-200); padding: 0 16px; }
.tab { padding: 12px 20px; font-size: 14px; font-weight: 500; color: var(--gray-500); cursor: pointer; border-bottom: 2px solid transparent; transition: all 0.15s; }
.tab:hover { color: var(--gray-700); }
.tab.active { color: var(--primary); border-bottom-color: var(--primary); }
.tab-content { flex: 1; overflow-y: auto; padding: 20px; }
.empty-state { text-align: center; padding: 60px 20px; color: var(--gray-400); }
.empty-state .icon { font-size: 48px; margin-bottom: 16px; }
.empty-state h3 { font-size: 16px; margin-bottom: 8px; color: var(--gray-500); }
</style>
