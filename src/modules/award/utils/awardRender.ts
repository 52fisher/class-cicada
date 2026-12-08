/**
 * 奖状渲染（预览 / 打印 / PDF 共用一套 mm 排版规则，保证所见即所得）
 *
 * 关键约定：
 *  - 坐标与尺寸全部使用 mm，字号使用 pt，打印按实际纸张尺寸一页一张；
 *  - 底图只用于预览排版（opt.showBackground），打印与 PDF 默认不输出底图（白底黑字，避免带着模板花纹一起打印）。
 */
import type { AwardTemplate, AwardTemplateField, AwardItem, AwardFieldKey } from '../types'
import { FIELD_META, recipientLabelPrint } from '../types'

function escapeHtml(s: string): string {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** 取某张奖状某占位词的文本（recipient 单独存，输出时带上「同学 / 先生 / 女士」等称谓和冒号） */
export function textOfItem(item: AwardItem | null | undefined, key: AwardFieldKey): string {
  if (!item) return ''
  if (key === 'recipient') return recipientLabelPrint(item)
  return (item.values && item.values[key]) || ''
}

/** 字段盒子的内联样式（mm + pt） */
export function fieldStyle(f: AwardTemplateField): string {
  const parts = [
    'position:absolute',
    'left:' + f.x + 'mm',
    'top:' + f.y + 'mm',
    'width:' + f.w + 'mm',
    'height:' + f.h + 'mm',
    'display:flex',
    'align-items:center',
    'justify-content:flex-start',
    'overflow:hidden',
    'box-sizing:border-box',
    'font-family:' + String(f.fontFamily || 'SimSun, serif').replace(/"/g, "'"),
    'font-size:' + (Number(f.fontSize) || 12) + 'pt',
    'font-weight:' + (f.bold ? '700' : '400'),
    'font-style:' + (f.italic ? 'italic' : 'normal'),
    'color:' + (f.color || '#111827'),
    'line-height:' + (Number(f.lineHeight) || 1.4),
    'letter-spacing:' + (Number(f.letterSpacing) || 0) + 'pt',
    'text-align:' + (f.align || 'left'),
    'white-space:pre-wrap',
    'word-break:break-word'
  ]
  return parts.join(';')
}

/** 单张奖状 HTML（不含 @page） */
export function renderPageHtml(
  tpl: AwardTemplate,
  item: AwardItem,
  opt: { preview?: boolean; showBackground?: boolean; showPlaceholder?: boolean; first?: boolean } = {}
): string {
  const width = Number(tpl.widthMm) || 297
  const height = Number(tpl.heightMm) || 210
  const firstCls = opt.first ? ' aw-first' : ''
  const bg = opt.preview && opt.showBackground !== false && tpl.background
    ? '<img class="aw-bg" src="' + escapeHtml(tpl.background) + '" style="position:absolute;left:0;top:0;width:100%;height:100%;object-fit:fill;opacity:' + (typeof tpl.backgroundOpacity === 'number' ? tpl.backgroundOpacity : 1) + ';pointer-events:none;" alt="">'
    : ''
  const fields = tpl.fields.map(function(f) {
    let raw = ''
    if (f.kind === 'static') raw = f.text || ''
    else raw = textOfItem(item, f.key as AwardFieldKey)
    let text = raw
    if (!text && opt.preview && opt.showPlaceholder) {
      const meta = f.kind === 'field' && f.key ? FIELD_META[f.key] : null
      if (meta) text = meta.placeholder
    }
    const emptyClass = text && !raw ? ' aw-empty' : ''
    // 首行缩进作用在文本块上（外层是 flex 容器，text-indent 加在容器上对 flex 子项无效）
    const indent = Number(f.indent) || 0
    const innerStyle = 'display:block;width:100%;' + (indent > 0 ? 'text-indent:' + indent + 'em;' : '')
    const inner = '<span style="' + innerStyle + '">' + escapeHtml(text).replace(/\n/g, '<br>') + '</span>'
    return '<div class="aw-f' + emptyClass + '" style="' + escapeHtml(fieldStyle(f)) + '">' + inner + '</div>'
  }).join('')
  // 分页交给 renderPrintDocument 的 CSS 控制：若写在内联样式里，会压过 `:last-child` 的覆盖规则，
  // 导致整册末尾多出一张空白页（20 张打成 21 页）。
  // 高度比纸张少 0.2mm：Chromium 的 @page 高度换算与 mm 有亚毫米误差（210mm 实测 594.96pt = 209.888mm）。
  const heightStyle = 'calc(' + height + 'mm - 0.2mm)'
  return '<div class="aw-page' + firstCls + '" style="position:relative;width:' + width + 'mm;height:' + heightStyle + ';background:#fff;overflow:hidden;">' + bg + fields + '</div>'
}

const PX_PER_MM = 3.7795275591

/**
 * 把一页奖状包进「整页画布」（SVG + foreignObject）。
 *
 * 为什么需要这一层：
 *  以前的写法是 `.aw-page{height:210mm; page-break-before:always}`，即每页高度顶满整张纸。
 *  一旦实际可打印区域比纸张小哪怕一点点（打印对话框边距不是「无」、打印机驱动的不可打印白边等），
 *  这一页就会溢到下一页，产生「内容页 + 空白页」交替——9 张奖状打成 18 页，一半空白。
 *  包进 SVG 后，viewBox 固定为设计尺寸，画布高度由打印页框（100vh）决定并等比缩放，
 *  任何可打印区域下都只用一页，既不会溢出，也不会裁掉落款。
 */
function wrapSheet(pageHtml: string, pxW: number, pxH: number): string {
  return '<div class="aw-sheet">' +
    '<svg class="aw-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + pxW + ' ' + pxH + '" preserveAspectRatio="xMidYMid meet">' +
    '<foreignObject x="0" y="0" width="' + pxW + '" height="' + pxH + '">' +
    pageHtml +
    '</foreignObject></svg></div>'
}

/**
 * 打印/PDF 完整文档（底图默认不输出；notice 为仅在屏幕上显示的提示条，不参与打印）
 *
 * opt.capture = true 时输出「扁平」结构（不包 SVG），供 html2canvas 逐页截图用：
 * html2canvas 不会绘制 foreignObject 里的内容，包了 SVG 会导出空白 PDF。
 */
export function renderPrintDocument(
  tpl: AwardTemplate,
  items: AwardItem[],
  title?: string,
  notice?: string,
  opt: { capture?: boolean } = {}
): string {
  const width = Number(tpl.widthMm) || 297
  const height = Number(tpl.heightMm) || 210
  const pxW = Math.round(width * PX_PER_MM * 100) / 100
  const pxH = Math.round(height * PX_PER_MM * 100) / 100
  const capture = !!opt.capture
  const pages = items.map(function(it, i) {
    const page = renderPageHtml(tpl, it, { preview: false, first: i === 0 })
    return capture ? page : wrapSheet(page, pxW, pxH)
  }).join('')
  const tip = notice
    ? '<div class="aw-x-tip">' + escapeHtml(notice).replace(/\n/g, '<br>') + '</div>'
    : ''
  const css = capture
    ? [
      '@page{size:' + width + 'mm ' + height + 'mm;margin:0;}',
      'html,body{margin:0;padding:0;background:#fff;}',
      '.aw-page{margin:0 auto;page-break-before:always;break-before:page;}',
      '.aw-page.aw-first{page-break-before:auto;break-before:auto;}',
      '.aw-f{position:absolute;}',
      '.aw-empty{color:#9ca3af;}',
      '*{-webkit-print-color-adjust:exact;print-color-adjust:exact;}'
    ].join('\n')
    : [
      '@page{size:' + width + 'mm ' + height + 'mm;margin:0;}',
      'html,body{margin:0;padding:0;background:#fff;}',
      // 页框高度 = 打印页框高度：可打印区域再小也不会溢出到下一页
      '.aw-sheet{display:block;width:100%;overflow:hidden;background:#fff;position:relative;}',
      '.aw-sheet .aw-svg{display:block;width:100%;height:auto;}',
      // 分页由 .aw-sheet 控制，页块本身不再分页
      '.aw-sheet .aw-page{margin:0;page-break-before:auto;break-before:auto;}',
      '.aw-f{position:absolute;}',
      '.aw-empty{color:#9ca3af;}',
      '.aw-x-tip{max-width:900px;margin:12px auto;padding:10px 14px;border-radius:8px;background:#fff8e6;border:1px solid #f0d9a8;color:#8a5a00;font:13px/1.7 "Microsoft YaHei",system-ui,sans-serif;}',
      '@media print{',
      // 少留 0.3mm 余量，抵消 vh 的亚像素取整
      '.aw-sheet{height:calc(100vh - 0.3mm);break-after:page;page-break-after:always;}',
      '.aw-sheet:last-child{break-after:auto;page-break-after:auto;}',
      '.aw-sheet .aw-svg{height:100%;}',
      '.aw-x-tip{display:none!important;}',
      '}',
      '@media screen{body{background:#eef0f4;padding:12px 0;} .aw-sheet{max-width:' + width + 'mm;margin:0 auto 12px;box-shadow:0 2px 10px rgba(0,0,0,.12);} }',
      '*{-webkit-print-color-adjust:exact;print-color-adjust:exact;}'
    ].join('\n')
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + escapeHtml(title || '奖状打印') + '</title>' +
    '<style>' + css + '</style></head><body>' + tip + pages + '</body></html>'
}

/** 完整度：获奖人必填；返回缺失的占位词 label 列表 */
export function missingFields(item: AwardItem, required: AwardFieldKey[] = ['recipient']): string[] {
  const out: string[] = []
  for (const k of required) {
    if (!String(textOfItem(item, k)).trim()) out.push(FIELD_META[k].label)
  }
  return out
}

/** 一张奖状的填写完整度（已填占位词数 / 总占位词数 + 是否缺获奖人） */
export function itemProgress(item: AwardItem): { filled: number; total: number; missingRecipient: boolean } {
  const keys = (Object.keys(FIELD_META) as AwardFieldKey[]).filter(function(k) { return k !== 'recipient' })
  let filled = String(item.recipient || '').trim() ? 1 : 0
  for (const k of keys) {
    if (String((item.values && item.values[k]) || '').trim()) filled++
  }
  return { filled, total: keys.length + 1, missingRecipient: !String(item.recipient || '').trim() }
}
