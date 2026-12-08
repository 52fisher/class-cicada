/// <reference types="vite/client" />
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<{}, {}, any>
  export default component
}
declare module 'html2pdf.js'

/** Electron 桌面版由 electron/preload.cjs 注入的能力（网页版不存在，渲染侧据此回退） */
interface CsmsDesktopBridge {
  isDesktop: true
  exportAwardPdf(payload: {
    html: string
    widthMm: number
    heightMm: number
    defaultFileName?: string
  }): Promise<{ ok: boolean; path?: string; size?: number; reason?: string }>
}

interface Window {
  csmsDesktop?: CsmsDesktopBridge
}
