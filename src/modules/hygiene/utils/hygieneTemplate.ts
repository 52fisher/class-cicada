/**
 * 小组批量新建模板（纯函数，Node 可测）
 * 模板语法：关键字 + 序号 + 关键字，例如
 *   "第1组"   → 第1组、第2组、第3组…
 *   "第一组"  → 第一组、第二组、第三组…
 *   "组1"     → 组1、组2、组3…
 *   "{n}组"   → 1组、2组、3组…（占位符 {n}/{序号}/# 亦可）
 */

/** 数字转中文大写数字（支持 1~999：一…十、十一…二十…一百一十） */
export function toChineseNum(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 999) return String(n)
  const d = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']
  if (n < 10) return d[n]
  if (n < 20) return '十' + (n % 10 === 0 ? '' : d[n % 10])
  if (n < 100) {
    const t = Math.floor(n / 10)
    const o = n % 10
    return d[t] + '十' + (o === 0 ? '' : d[o])
  }
  const h = Math.floor(n / 100)
  const rest = n % 100
  if (rest === 0) return d[h] + '百'
  if (rest < 10) return d[h] + '百零' + d[rest]
  const t = Math.floor(rest / 10)
  const o = rest % 10
  let s = d[h] + '百' + (t === 1 ? '一' : d[t]) + '十'
  if (o > 0) s += d[o]
  return s
}

export interface TemplateParts {
  prefix: string
  suffix: string
  format: 'arab' | 'chinese'
}

/** 解析模板，返回序号前后的关键字与识别到的序号格式；无序号返回 null */
export function parseTemplate(tpl: string): TemplateParts | null {
  // 1) 显式占位符 {n} / {序号} / {num} / {#}
  const ph = tpl.match(/\{\s*(?:n|序号|num|#)\s*\}/)
  if (ph && ph.index !== undefined) {
    return { prefix: tpl.slice(0, ph.index), suffix: tpl.slice(ph.index + ph[0].length), format: 'arab' }
  }
  // 2) 阿拉伯数字（如 第1组 / 组1）
  const arab = tpl.match(/\d+/)
  if (arab && arab.index !== undefined) {
    return { prefix: tpl.slice(0, arab.index), suffix: tpl.slice(arab.index + arab[0].length), format: 'arab' }
  }
  // 3) 中文数字（如 第一组 / 组一）
  const cn = tpl.match(/[一二三四五六七八九十百零]+/)
  if (cn && cn.index !== undefined) {
    return { prefix: tpl.slice(0, cn.index), suffix: tpl.slice(cn.index + cn[0].length), format: 'chinese' }
  }
  return null
}

/**
 * 批量生成小组名称
 * @param tpl    模板（含序号）
 * @param start  起始序号（默认 1）
 * @param count  生成数量
 * @param format 序号格式：不传则跟随模板识别到的格式
 * @returns 名称数组；模板不含序号时返回 null
 */
export function generateNames(tpl: string, start: number, count: number, format?: 'arab' | 'chinese'): string[] | null {
  const parts = parseTemplate(tpl)
  if (!parts) return null
  const fmt = format || parts.format
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    const n = start + i
    out.push(parts.prefix + (fmt === 'chinese' ? toChineseNum(n) : String(n)) + parts.suffix)
  }
  return out
}
