import { ref } from 'vue'

/**
 * 中文拼音首字母搜索工具
 * 例：输入 "abdl" 可匹配 "阿不都拉"（各字拼音首字母拼接）
 *
 * pinyin-pro 字典约 300KB，为避免塞进首屏，采用懒加载：
 *  - 应用启动时由 main.ts 触发 loadPinyinLib() 预加载（独立 chunk，与首屏并行下载）
 *  - 加载完成前：matchQuery 只做原文匹配（原有行为，搜索结果不缺失）
 *  - 加载完成后：自动升级为拼音首字母匹配，且依赖 pinyinReady 的 computed 会自动重算
 */

type PinyinFn = typeof import('pinyin-pro').pinyin

/** 拼音库就绪状态（响应式，computed 依赖它可在加载完成后自动重算） */
const pinyinReady = ref(false)

let pinyinFn: PinyinFn | null = null
let libPromise: Promise<PinyinFn> | null = null

/** 预加载拼音库（幂等，可多次调用） */
export function loadPinyinLib(): Promise<PinyinFn> {
  if (!libPromise) {
    libPromise = import('pinyin-pro').then(function(m) {
      pinyinFn = m.pinyin
      pinyinReady.value = true
      return m.pinyin
    }).catch(function() {
      libPromise = null
      pinyinReady.value = false
      throw new Error('拼音库加载失败')
    })
  }
  return libPromise
}

/** 拼音首字母缓存（同一字符串只转换一次；超出上限清空防止内存膨胀） */
const initialsCache = new Map<string, string>()
const CACHE_MAX = 8000

/** 获取文本的拼音首字母串（仅保留字母，小写；非中文字符如 · 会被过滤） */
export function pinyinInitials(text: string): string {
  if (!text || !pinyinFn) return ''
  const hit = initialsCache.get(text)
  if (hit !== undefined) return hit
  let res = ''
  try {
    const arr = pinyinFn(text, { pattern: 'first', toneType: 'none', type: 'array' })
    res = arr.join('').toLowerCase().replace(/[^a-z]/g, '')
  } catch { /* ignore */ }
  if (initialsCache.size >= CACHE_MAX) initialsCache.clear()
  initialsCache.set(text, res)
  return res
}

/**
 * 统一搜索匹配：
 *  - 查询含中文：按原文包含匹配（现有行为）
 *  - 查询为英文/数字/拼音：先按字段原文包含匹配（学籍号、序号、英文等），
 *    再按字段的拼音首字母串做包含匹配（如 "abdl" → "阿不都拉"）
 *  - 读取 pinyinReady 以建立响应式依赖：拼音库加载完成后，依赖此函数的过滤会自动重算
 */
export function matchQuery(query: string | number, ...fields: (string | number | undefined | null)[]): boolean {
  pinyinReady.value // 建立依赖，库加载完成后过滤结果自动刷新
  const raw = String(query ?? '').trim()
  if (!raw) return true
  const q = raw.toLowerCase()
  if (/[\u4e00-\u9fa5]/.test(raw)) {
    return fields.some(function(f) { return String(f ?? '').includes(raw) })
  }
  for (const f of fields) {
    const s = String(f ?? '')
    if (!s) continue
    if (s.toLowerCase().includes(q)) return true
    if (pinyinInitials(s).includes(q)) return true
  }
  return false
}
