<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import { NAV_MODULES } from '../shared/modules/registry'

const route = useRoute()
const router = useRouter()

function navigate(path: string) {
  router.push(path)
}
</script>

<template>
  <nav class="app-nav">
    <button
      v-for="m in NAV_MODULES"
      :key="m.id"
      :class="{ active: route.path === m.path }"
      @click="navigate(m.path)"
    >
      <span class="nav-icon">{{ m.icon }}</span><span class="nav-label">{{ m.label }}</span>
    </button>
  </nav>
</template>

<style scoped>
.app-nav {
  display: flex;
  align-items: center;
  background: var(--bg-card);
  border-bottom: 1px solid var(--gray-200);
  padding: 0 16px;
  gap: 2px;
  overflow-x: auto;
  flex-shrink: 0;
  box-shadow: 0 1px 4px rgba(16, 24, 40, 0.04);
}
.app-nav button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  background: none;
  border: none;
  padding: 12px 14px;
  font-size: 14px;
  color: var(--gray-500);
  cursor: pointer;
  border-bottom: 3px solid transparent;
  border-radius: 8px 8px 0 0;
  transition: all 0.18s;
  white-space: nowrap;
  font-family: inherit;
}
.nav-icon { font-size: 15px; }
.app-nav button:hover {
  color: var(--primary);
  background: rgba(79, 118, 247, 0.06);
}
.app-nav button.active {
  color: var(--primary);
  border-bottom-color: var(--primary);
  font-weight: 600;
  background: rgba(79, 118, 247, 0.08);
}
/* 移动端 / 平板：保留图标+文字标签，横向溢出滚动浏览（可手指左右滑动） */
@media (max-width: 900px) {
  .app-nav { padding: 0 6px; gap: 0; -webkit-overflow-scrolling: touch; scrollbar-width: none; }
  .app-nav::-webkit-scrollbar { display: none; }
  .app-nav button { padding: 12px 12px; gap: 5px; font-size: 13px; }
  .nav-icon { font-size: 15px; }
}
</style>
