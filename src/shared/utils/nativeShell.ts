/**
 * 原生外壳（Android WebView 壳）适配
 *
 * 安卓客户端由 `android/` 工程提供（Capacitor），页面侧需要配合三件事：
 *  1. 返回键：系统返回键先调用 `window.__csmsAppBack`，由当前页面决定是否消费（返回上一级），
 *     页面通过 `pushBackHandler` 注册自己的「返回上一级」逻辑（后注册先执行）；
 *  2. 主题：切换日间/夜间时同步原生状态栏配色（`window.csmsNative.setTheme`）；
 *  3. 能力探测：`isAndroidShell()` 用于隐藏/替换桌面专属按钮（如 Electron 的矢量 PDF）。
 *
 * 非安卓环境（浏览器/桌面版）下这些函数都是空操作，不影响原有行为。
 */

type BackHandler = () => boolean

/** 当前环境中已注册的返回处理器（栈式，后进先出） */
const backHandlers: BackHandler[] = []

interface NativeBridge {
  setTheme?: (dark: boolean) => void
  toast?: (msg: string) => void
}

/** 是否运行在安卓客户端壳内 */
export function isAndroidShell(): boolean {
  if (typeof window === 'undefined') return false
  return !!((window as unknown as { __CSMS_ANDROID__?: boolean }).__CSMS_ANDROID__)
}

/** 注册「返回上一级」处理器；返回注销函数（组件卸载时调用） */
export function pushBackHandler(handler: BackHandler): () => void {
  backHandlers.push(handler)
  return function() {
    const i = backHandlers.indexOf(handler)
    if (i > -1) backHandlers.splice(i, 1)
  }
}

/** 取原生桥（不存在时返回 undefined） */
function nativeBridge(): NativeBridge | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as unknown as { csmsNative?: NativeBridge }).csmsNative
}

/** 把当前主题同步给原生状态栏 */
export function syncNativeTheme(dark: boolean): void {
  try {
    const bridge = nativeBridge()
    if (bridge && typeof bridge.setTheme === 'function') bridge.setTheme(dark)
  } catch { /* ignore */ }
}

/** 原生提示条（安卓壳里比网页 toast 更接近系统反馈） */
export function nativeToast(msg: string): void {
  try {
    const bridge = nativeBridge()
    if (bridge && typeof bridge.toast === 'function') bridge.toast(msg)
  } catch { /* ignore */ }
}

/**
 * 装上返回键分发：由 App.vue 在挂载时调用
 * @param goHome 回到首页（路由 `/`）
 * @param atHome 判断是否已在首页
 */
export function installBackDispatcher(goHome: () => void, atHome: () => boolean): void {
  if (typeof window === 'undefined') return
    // 仅安卓壳需要；浏览器/桌面版不接管返回键
  ;(window as unknown as { __csmsAppBack?: () => boolean }).__csmsAppBack = function() {
    for (let i = backHandlers.length - 1; i >= 0; i--) {
      try {
        if (backHandlers[i]()) return true
      } catch { /* ignore */ }
    }
    if (!atHome()) {
      goHome()
      return true
    }
    return false
  }
}
