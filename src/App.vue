<script setup lang="ts">
import { onMounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useStudentStore } from './shared/store/useStudentStore'
import { useUIStore } from './shared/store/useUIStore'
import { initServerSync } from './shared/utils/serverSync'
import { setStorageErrorHandler } from './shared/utils/storage'
import { installBackDispatcher, syncNativeTheme } from './shared/utils/nativeShell'
import AppHeader from './layout/AppHeader.vue'
import AppNav from './layout/AppNav.vue'
import MyToast from './shared/components/common/MyToast.vue'
import MyModal from './shared/components/common/MyModal.vue'

const route = useRoute()
const router = useRouter()
const studentStore = useStudentStore()
const ui = useUIStore()

const showSidebar = computed(function() { return route.meta.showSidebar === true })

onMounted(function() {
  studentStore.init()
  studentStore.startAutoSave()
  // 主题初始化（自动/日间/夜间，优先于页面渲染前设置 data-theme 防闪烁）
  ui.initTheme()
  // 服务端同步（NAS/服务器部署时自动启用跨浏览器持久化；纯静态/本地部署静默降级）
  initServerSync()

  // 本地存储写满时给出人话提示（旧版只会在控制台抛英文异常，数据静默丢失）
  setStorageErrorHandler(function(msg) { ui.showToast(msg, 'error') })

  // 安卓客户端：返回键路由分发（先给页面自己的「返回上一级」，再回首页）
  installBackDispatcher(
    function() { router.push('/') },
    function() { return route.path === '/' }
  )

  // 原生桥注入完成 / 系统主题变化时，把主题同步到状态栏
  function syncTheme() { syncNativeTheme(ui.themeApplied === 'dark') }
  window.addEventListener('csms:native-ready', syncTheme)
  window.addEventListener('csms:theme-changed', syncTheme)
  syncTheme()
})
</script>

<template>
  <div class="app-root">
    <!-- 全局CSS变量 -->
    <Teleport to="head">
      <component :is="'style'" v-if="true">
        :root {
          color-scheme: light;
          /* 日间主题基础变量 */
          --primary: #4f6ef7;
          --primary-light: #e8edff;
          --primary-dark: #3b5bdb;
          --success: #12b981;
          --success-light: #d7f5ea;
          --warning: #f59e0b;
          --warning-light: #fef3cd;
          --danger: #ef4444;
          --danger-light: #fee9e9;
          --info: #06b6d4;
          --info-light: #d9f6fb;
          --gray-50: #fafbfc;
          --gray-100: #f4f5f8;
          --gray-200: #e6e8ee;
          --gray-300: #d2d6e0;
          --gray-400: #9aa1b2;
          --gray-500: #6b7280;
          --gray-600: #4b5563;
          --gray-700: #374151;
          --gray-800: #1f2937;
          --gray-900: #111827;
          --text: #1f2937;        /* 正文主色（此前缺失，修复关于弹窗等字体颜色） */
          --text-light: #6b7280;  /* 次要文字 */
          --bg-card: #ffffff;     /* 卡片/面板/表头背景 */
          --bg-page: #f2f4f9;     /* 页面底色（body） */
          --border: #e6e8ee;      /* 通用边框 */
          --sidebar-width: 280px;
          --header-height: 56px;
          --nav-height: 44px;
          --radius: 10px;
          --radius-sm: 8px;
          --shadow-sm: 0 1px 3px rgba(16, 24, 40, 0.06), 0 1px 2px rgba(16, 24, 40, 0.04);
          --shadow-md: 0 4px 12px rgba(16, 24, 40, 0.08);
          --shadow-lg: 0 12px 32px rgba(16, 24, 40, 0.14);
          --font: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
        }
        /* 夜间主题（useUIStore 切换 data-theme="dark"；auto 模式跟随系统 prefers-color-scheme） */
        :root[data-theme='dark'] {
          color-scheme: dark;
          --primary: #6d8bff;
          --primary-light: #29324a;
          --primary-dark: #5a76e8;
          --success: #22c98f;
          --success-light: #1d3a31;
          --warning: #f5b544;
          --warning-light: #3a3220;
          --danger: #f4575c;
          --danger-light: #3d2528;
          --info: #22b8d4;
          --info-light: #1f343c;
          --gray-50: #161a23;
          --gray-100: #1e2430;
          --gray-200: #2a3242;
          --gray-300: #3d4757;
          --gray-400: #5a6474;
          --gray-500: #8a93a3;
          --gray-600: #aab2c0;
          --gray-700: #c6ccd6;
          --gray-800: #e2e6ed;
          --gray-900: #f1f3f7;
          --text: #e2e6ed;
          --text-light: #8a93a3;
          --bg-card: #1b2130;
          --bg-page: #12161f;
          --border: #2a3242;
          --shadow-sm: 0 1px 3px rgba(0, 0, 0, 0.4), 0 1px 2px rgba(0, 0, 0, 0.3);
          --shadow-md: 0 4px 12px rgba(0, 0, 0, 0.45);
          --shadow-lg: 0 12px 32px rgba(0, 0, 0, 0.55);
        }
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: var(--font); background: linear-gradient(180deg, var(--bg-page) 0%, var(--bg-card) 100%); color: var(--text); overflow: hidden; height: 100vh; -webkit-font-smoothing: antialiased; }
        ::-webkit-scrollbar { width: 7px; height: 7px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: var(--gray-300); border-radius: 4px; }
        ::-webkit-scrollbar-thumb:hover { background: var(--gray-400); }
        /* 表单控件统一主题适配（日间/夜间）：未单独声明背景/文字色的 input/select/textarea 自动跟随主题 */
        input, select, textarea { background: var(--bg-card); color: var(--text); font-family: inherit; }
        input::placeholder, textarea::placeholder { color: var(--text-light); }
        select option { background: var(--bg-card); color: var(--text); }
        input[type="checkbox"], input[type="radio"] { accent-color: var(--primary); background: transparent; }
        input[type="date"], input[type="time"], input[type="month"] { color-scheme: inherit; }
        /* 移动端 / 平板通用适配：页面内边距收紧、表格字号略减（表格本身 overflow-x 滚动） */
        @media (max-width: 900px) {
          .basic-info-page, .ss-page, .grade-page, .club-page, .dorm-page, .hygiene-page, .attendance-page { padding: 12px !important; }
          .data-table, .rpt-table { font-size: 12px; }
        }
        .btn { padding: 8px 16px; border: 1px solid var(--gray-200); border-radius: var(--radius-sm); background: var(--bg-card); color: var(--gray-600); cursor: pointer; transition: all 0.18s; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; font-size: 14px; font-family: inherit; box-shadow: var(--shadow-sm); }
        .btn:hover { background: var(--gray-50); border-color: var(--gray-300); color: var(--gray-800); transform: translateY(-1px); box-shadow: var(--shadow-md); }
        .btn:active { transform: translateY(0); box-shadow: var(--shadow-sm); }
        .btn:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
        .btn-primary { background: linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%); border-color: transparent; color: white; }
        .btn-primary:hover { background: linear-gradient(135deg, var(--primary-dark) 0%, var(--primary-dark) 100%); color: white; }
        .btn-success { background: var(--success); border-color: transparent; color: white; }
        .btn-success:hover { background: #0ea372; color: white; }
        .btn-danger { background: var(--danger); border-color: transparent; color: white; }
        .btn-danger:hover { background: #dc2626; color: white; }
      </component>
    </Teleport>

    <AppHeader />
    <AppNav />

    <div class="app-body">
      <!-- keep-alive 缓存已访问页面：切换不再重建组件（数据在 Pinia，缓存安全），消除切换卡顿 -->
      <keep-alive :max="12">
        <router-view />
      </keep-alive>
    </div>

    <MyToast />
    <MyModal />
  </div>
</template>

<style scoped>
.app-root { display: flex; flex-direction: column; height: 100vh; }
.app-body { flex: 1; overflow: hidden; }
</style>
