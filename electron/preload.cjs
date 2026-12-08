/**
 * 预加载脚本（contextIsolation 下的安全桥）
 *
 * 只暴露「把已排版好的打印 HTML 交给主进程生成矢量 PDF」这一个能力：
 * 桌面版走 Chromium 的 printToPDF（文字为矢量、可选中、体积小），网页版没有该能力，
 * 由渲染进程回退到浏览器打印对话框（另存为 PDF）。
 */
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('csmsDesktop', {
  /** 标识当前运行在桌面版（渲染进程据此启用一键矢量 PDF） */
  isDesktop: true,
  /**
   * 生成矢量 PDF
   * @param {{ html: string, widthMm: number, heightMm: number, defaultFileName?: string }} payload
   * @returns {Promise<{ ok: boolean, path?: string, size?: number, reason?: string }>}
   */
  exportAwardPdf: function(payload) {
    return ipcRenderer.invoke('award:export-pdf', payload)
  }
})
