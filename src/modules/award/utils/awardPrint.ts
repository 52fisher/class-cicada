/**
 * 奖状打印与 PDF 导出
 *  - 打印：新窗口写入完整文档（@page 尺寸 = 模板尺寸），加载完成后自动唤起打印对话框；浏览器打印走矢量排版，
 *    文字由打印机按自身分辨率渲染，边缘清晰；
 *  - PDF（矢量）：桌面版（Electron）把同一份 HTML 交给主进程 printToPDF，文字保留为可选中文本，体积远小于图片版；
 *  - PDF（图片版）：html2canvas + jsPDF 逐页贴图，仅作网页版「一键下载」的兜底（打印放大后文字边缘会虚）。
 */
import type { AwardTemplate, AwardItem } from '../types'
import { renderPrintDocument, renderPageHtml } from './awardRender'

/** 自动打印脚本：等字体就绪再唤起打印，避免字体替换导致换行错位 */
const AUTO_PRINT_SCRIPT =
  '<script>window.onload=function(){' +
  'function go(){setTimeout(function(){window.print()},150)}' +
  'if(document.fonts&&document.fonts.ready){document.fonts.ready.then(go)}else{go()}' +
  '}</scr' + 'ipt>'

const PX_PER_MM = 3.7795275591

/** 打开打印窗口（autoPrint=true 时自动弹出打印对话框；notice 只在屏幕上显示，不打印） */
export function printAwards(tpl: AwardTemplate, items: AwardItem[], title: string, autoPrint = true, notice?: string): boolean {
  if (!items || items.length === 0) return false
  let html = renderPrintDocument(tpl, items, title, notice)
  if (autoPrint) html = html.replace('</body>', AUTO_PRINT_SCRIPT + '</body>')
  const win = window.open('', '_blank')
  if (!win) return false
  win.document.open()
  win.document.write(html)
  win.document.close()
  return true
}

/** 打印预览（不自动打印，可在预览窗口里点浏览器的打印按钮） */
export function previewAwards(tpl: AwardTemplate, items: AwardItem[], title: string, notice?: string): boolean {
  return printAwards(tpl, items, title, false, notice)
}

/** 建一个离屏 iframe，写入待渲染文档（宽高 = 纸张像素尺寸，保证 html2canvas 有足够渲染视口） */
function createRenderFrame(tpl: AwardTemplate, items: AwardItem[], title: string): { frame: HTMLIFrameElement; doc: Document } {
  const pxW = Math.round((Number(tpl.widthMm) || 297) * PX_PER_MM)
  const pxH = Math.round((Number(tpl.heightMm) || 210) * PX_PER_MM)
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  const totalH = pxH * Math.max(1, items.length) + 16
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;border:0;background:#ffffff;width:' + pxW + 'px;height:' + totalH + 'px;'
  document.body.appendChild(frame)
  const fdoc = frame.contentDocument
  if (!fdoc) {
    frame.remove()
    throw new Error('无法创建渲染容器')
  }
  fdoc.open()
  // capture 模式：不包 SVG（html2canvas 不绘制 foreignObject 内容）
  fdoc.write(renderPrintDocument(tpl, items, title, undefined, { capture: true }))
  fdoc.close()
  return { frame: frame, doc: fdoc }
}

/** 导出 PDF（逐页渲染：张数 = 页数，纸张尺寸取自模板；底图不输出） */
export async function exportAwardsPDF(tpl: AwardTemplate, items: AwardItem[], filename: string): Promise<void> {
  if (!items || items.length === 0) return
  const width = Number(tpl.widthMm) || 297
  const height = Number(tpl.heightMm) || 210
  const orientation = width >= height ? 'landscape' : 'portrait'

  const [{ jsPDF }, html2canvasModule] = await Promise.all([
    import('jspdf'),
    import('html2canvas')
  ])
  const html2canvas = html2canvasModule.default

  const { frame, doc } = createRenderFrame(tpl, items, filename)
  try {
    // 等一帧，确保 iframe 内样式与字体已经应用
    await new Promise(function(resolve) { setTimeout(resolve, 180) })
    if (doc.fonts && doc.fonts.ready) {
      try { await doc.fonts.ready } catch { /* 忽略字体就绪失败 */ }
    }
    const pages = Array.prototype.slice.call(doc.querySelectorAll('.aw-page')) as HTMLElement[]
    if (pages.length === 0) throw new Error('渲染容器内没有页面')

    const pdf = new jsPDF({ orientation: orientation, unit: 'mm', format: [width, height], compress: true })
    for (let i = 0; i < pages.length; i++) {
      const canvas = await html2canvas(pages[i], {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false
      })
      if (i > 0) pdf.addPage([width, height], orientation)
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, width, height)
    }
    pdf.save(filename || '奖状.pdf')
  } finally {
    frame.remove()
  }
}
