import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { ToastType, ModalConfig } from '../types/common'

/** 全局UI状态store — toast/modal/主题/当前模块 */

export type ThemeMode = 'auto' | 'light' | 'dark'

const THEME_KEY = 'csms_theme_mode'

/** 系统是否处于暗色偏好（实时读取 matchMedia） */
function systemPrefersDark(): boolean {
  return typeof window !== 'undefined'
    && !!window.matchMedia
    && window.matchMedia('(prefers-color-scheme: dark)').matches
}

export const useUIStore = defineStore('ui', function() {
  const toastMessage = ref('')
  const toastType = ref<ToastType>('')
  const toastVisible = ref(false)
  const modalConfig = ref<ModalConfig | null>(null)
  const modalVisible = ref(false)

  /** 主题模式：跟随系统 / 日间 / 夜间（持久化 localStorage） */
  const themeMode = ref<ThemeMode>('auto')
  /** 实际生效主题（auto 时由系统决定） */
  const themeApplied = ref<'light' | 'dark'>('light')

  let toastTimer: ReturnType<typeof setTimeout> | null = null
  let mediaListener: MediaQueryList | null = null

  /** 把主题写入 <html data-theme>（空则移除，回退日间变量） */
  function applyTheme() {
    const resolved = themeMode.value === 'auto'
      ? (systemPrefersDark() ? 'dark' : 'light')
      : themeMode.value
    themeApplied.value = resolved
    const root = document.documentElement
    if (resolved === 'dark') root.setAttribute('data-theme', 'dark')
    else root.removeAttribute('data-theme')
    // 通知外层（安卓壳据此同步状态栏配色；浏览器/桌面版无监听者，空转）
    try { window.dispatchEvent(new Event('csms:theme-changed')) } catch { /* ignore */ }
  }

  /** 自动模式：监听系统主题变化实时切换 */
  function bindSystemThemeListener() {
    if (typeof window === 'undefined' || !window.matchMedia) return
    mediaListener = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = function() {
      if (themeMode.value === 'auto') applyTheme()
    }
    mediaListener.addEventListener('change', onChange)
  }

  function initTheme() {
    try {
      const saved = localStorage.getItem(THEME_KEY)
      if (saved === 'light' || saved === 'dark' || saved === 'auto') themeMode.value = saved
    } catch { /* ignore */ }
    applyTheme()
    bindSystemThemeListener()
  }

  /** 切换主题模式（auto → light → dark 循环或显式指定） */
  function setThemeMode(mode: ThemeMode) {
    themeMode.value = mode
    try { localStorage.setItem(THEME_KEY, mode) } catch { /* ignore */ }
    applyTheme()
  }

  function cycleTheme() {
    setThemeMode(themeMode.value === 'auto' ? 'light' : themeMode.value === 'light' ? 'dark' : 'auto')
  }

  function showToast(msg: string, type?: ToastType) {
    toastMessage.value = msg
    toastType.value = type || ''
    toastVisible.value = true
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(function() { toastVisible.value = false }, 2500)
  }

  function showModal(config: ModalConfig) {
    modalConfig.value = config
    modalVisible.value = true
  }

  function closeModal() {
    modalVisible.value = false
  }

  return {
    toastMessage, toastType, toastVisible,
    modalConfig, modalVisible,
    themeMode, themeApplied,
    initTheme, setThemeMode, cycleTheme,
    showToast, showModal, closeModal
  }
})
