/**
 * 本地历史快照（离线容灾兜底）
 *
 * 与服务端内嵌 history 同规则（窗口化降采样 + 上限裁剪）：
 *  - 距上一条已保留快照 ≤5 分钟 → 合并（保留最新）；
 *  - >5 分钟 → 追加（代表该窗口最新状态）；
 *  - 跨自然日 → 强制追加；每日首条 firstOfDay 固定保留；
 *  - 上限 15 条，且总字节不超过 HISTORY_BYTES_MAX，超限从最旧裁剪。
 *
 * v1.9.5 迁移：快照从 localStorage 的单个大 JSON（`csms_local_history`）
 * 改存 IndexedDB（库 `csms-history`，store `snapshots`，一条快照一条记录 + 一份索引）。
 * 原因：旧实现每 30 秒把「全部模块数据」整体复制一份写 localStorage，
 * 15 份副本直接把 5 MB 配额吃满——这正是 QuotaExceededError 的主因之一。
 * 迁移是单向的：首次读取时把旧 JSON 拆成记录写入 IDB，然后删除旧 key，立即释放配额。
 */
import { STORAGE_KEYS } from '../types/constant'
import { toLocalDateTimeString } from './formatHelper'
import { DATA_SCHEMA_VERSION } from './appVersion'
import { idbGet, idbSet, idbDel } from './idb'

/** 旧版 localStorage key（仅用于一次性迁移） */
export const LOCAL_HISTORY_KEY = 'csms_local_history'
export const LOCAL_HISTORY_MAX = 15
/** 快照总字节上限（按 JSON 字符数估算，约 3 MB） */
export const HISTORY_BYTES_MAX = 3 * 1024 * 1024
const WINDOW_MIN = 5

const DB_NAME = 'csms-history'
const STORE = 'snapshots'
const INDEX_KEY = '__index__'
const ENTRY_PREFIX = 'entry:'

async function dbGet<T>(key: IDBValidKey): Promise<T | undefined> {
  return await idbGet<T>(DB_NAME, STORE, key)
}

async function dbSet(key: IDBValidKey, value: unknown): Promise<void> {
  await idbSet(DB_NAME, STORE, key, value)
}

async function dbDel(key: IDBValidKey): Promise<void> {
  await idbDel(DB_NAME, STORE, key)
}

export interface LocalHistoryEntry {
  id: string
  ts: string
  time: string
  kind: string
  schemaVersion: number
  studentCount: number
  checksum: string
  firstOfDay?: boolean
  /** 该条快照覆盖的模块名（列表徽标用，避免为展示再读全量数据） */
  modules?: string[]
  /** 该条快照的 JSON 字节数（字符数），用于体积预算裁剪 */
  bytes?: number
  /** 数据本体只在 IDB 记录里，列表接口不返回（避免一次读出 3 MB） */
  data?: Record<string, unknown>
}

/** 简单字符串校验和（djb2，与服务端 checksumOf 一致） */
function checksumOf(str: string): string {
  let h = 5381
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) >>> 0
  }
  return h.toString(16)
}

function sameLocalDay(isoA: string, isoB: string): boolean {
  const a = new Date(isoA)
  const b = new Date(isoB)
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

let migrated = false

/** 首读迁移：把 localStorage 里的旧快照搬到 IDB 并释放配额 */
async function migrateLegacyOnce(): Promise<void> {
  if (migrated) return
  migrated = true
  let raw: string | null = null
  try { raw = localStorage.getItem(LOCAL_HISTORY_KEY) } catch { return }
  if (!raw) return

  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { return /* 解析失败：保留旧 key，避免丢数据 */ }
  const source = Array.isArray(parsed)
    ? parsed
    : (parsed && Array.isArray((parsed as { entries?: unknown }).entries) ? (parsed as { entries: LocalHistoryEntry[] }).entries : [])
  const entries: LocalHistoryEntry[] = source.filter(function(e) {
    return e && e.id && e.data
  })

  // 逐条写 IDB；先落盘，再裁剪，最后写索引——任一步失败都不删旧 key
  let ok = entries.length === source.length
  try {
    for (const e of entries) {
      const dataStr = JSON.stringify(e.data)
      await dbSet(ENTRY_PREFIX + e.id, dataStr)
      e.bytes = dataStr.length
      if (!Array.isArray(e.modules)) e.modules = Object.keys(e.data as Record<string, unknown>)
      delete e.data
    }
    // 旧数据可能已经超出新预算（正是它把配额吃满的），迁移时顺手裁掉最旧的
    const dropped: string[] = []
    while (entries.length > LOCAL_HISTORY_MAX) {
      const old = entries.shift()
      if (old) dropped.push(old.id)
    }
    let total = entries.reduce(function(s, e) { return s + (e.bytes || 0) }, 0)
    while (total > HISTORY_BYTES_MAX && entries.length > 1) {
      const old = entries.shift()
      if (old) { total -= (old.bytes || 0); dropped.push(old.id) }
    }
    await dbSet(INDEX_KEY, entries)
    // 被裁掉的记录本体也要删，否则 IDB 里会留下不可见的孤儿
    for (const id of dropped) {
      try { await dbDel(ENTRY_PREFIX + id) } catch { /* ignore */ }
    }
  } catch {
    ok = false
  }
  // 迁移成功（或旧数据本身为空）才删除旧 key：这是配额释放的关键一步
  if (ok) {
    try { localStorage.removeItem(LOCAL_HISTORY_KEY) } catch { /* ignore */ }
  }
}

/** 读取索引（元数据，不含 data） */
async function readIndex(): Promise<LocalHistoryEntry[]> {
  await migrateLegacyOnce()
  const list = await dbGet<LocalHistoryEntry[]>(INDEX_KEY)
  return Array.isArray(list) ? list : []
}

async function writeIndex(list: LocalHistoryEntry[]): Promise<void> {
  await dbSet(INDEX_KEY, list)
}

/** 收集当前全部模块数据（与服务端 state 结构一致） */
function collectData(): Record<string, unknown> {
  const data: Record<string, unknown> = {}
  for (const name of Object.keys(STORAGE_KEYS)) {
    const key = STORAGE_KEYS[name as keyof typeof STORAGE_KEYS]
    const raw = localStorage.getItem(key)
    if (!raw) continue
    try { data[name] = JSON.parse(raw) } catch { /* ignore */ }
  }
  return data
}

/** 串行队列：定时保存与导入/恢复可能并发，避免索引互相覆盖 */
let queue: Promise<void> = Promise.resolve()

/**
 * 追加一条本地快照（窗口规则去重 + 上限与体积双重裁剪）。
 * 返回 Promise 供测试等待；业务调用处可不 await（内部串行、失败不影响主流程）。
 */
export function pushLocalSnapshot(kind = 'auto'): Promise<void> {
  queue = queue.then(function() { return doPush(kind) }).catch(function() { /* 快照失败不影响业务 */ })
  return queue
}

async function doPush(kind: string): Promise<void> {
  const data = collectData()
  const dataStr = JSON.stringify(data)
  const now = new Date()
  const entry: LocalHistoryEntry = {
    id: String(now.getTime()) + '-' + Math.floor(Math.random() * 1000),
    ts: now.toISOString(),
    time: toLocalDateTimeString(),
    kind: kind,
    schemaVersion: DATA_SCHEMA_VERSION,
    studentCount: Array.isArray((data.students as { students?: unknown[] } | undefined)?.students)
      ? ((data.students as { students: unknown[] }).students.length)
      : 0,
    checksum: checksumOf(dataStr),
    modules: Object.keys(data),
    bytes: dataStr.length
  }

  const list = await readIndex()
  const last = list[list.length - 1]
  let replacedId: string | null = null
  if (!last || !sameLocalDay(last.ts, entry.ts)) {
    entry.firstOfDay = true
    list.push(entry)
  } else {
    const gapMin = (now.getTime() - new Date(last.ts).getTime()) / 60000
    if (gapMin <= WINDOW_MIN && !last.firstOfDay) {
      replacedId = last.id
      list[list.length - 1] = entry
    } else {
      list.push(entry)
    }
  }

  // 裁剪：先按条数，再按总体积（保留最新至少 1 条）
  const removed: string[] = []
  if (replacedId) removed.push(replacedId)
  while (list.length > LOCAL_HISTORY_MAX) {
    const old = list.shift()
    if (old) removed.push(old.id)
  }
  let total = list.reduce(function(s, e) { return s + (e.bytes || 0) }, 0)
  while (total > HISTORY_BYTES_MAX && list.length > 1) {
    const old = list.shift()
    if (old) { total -= (old.bytes || 0); removed.push(old.id) }
  }

  await dbSet(ENTRY_PREFIX + entry.id, dataStr)
  await writeIndex(list)
  for (const id of removed) {
    if (id === entry.id) continue
    try { await dbDel(ENTRY_PREFIX + id) } catch { /* ignore */ }
  }
}

/** 读取本地历史列表（只含元数据，体积恒定） */
export async function getLocalHistory(): Promise<LocalHistoryEntry[]> {
  return await readIndex()
}

/** 读取某条快照的完整数据（恢复/校验时才读，避免列表一次性载入全部历史） */
async function readEntryData(id: string): Promise<Record<string, unknown> | null> {
  const raw = await dbGet<string>(ENTRY_PREFIX + id)
  if (typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null
  } catch { return null }
}

/** 校验某条本地快照完整性（读取数据重算 checksum + schemaVersion） */
export async function validateLocalSnapshot(entry: LocalHistoryEntry): Promise<{ ok: boolean; reason?: string }> {
  if (entry.schemaVersion > DATA_SCHEMA_VERSION) return { ok: false, reason: 'newer' }
  const data = await readEntryData(entry.id)
  if (!data) return { ok: false, reason: 'missing' }
  const expect = checksumOf(JSON.stringify(data))
  if (expect !== entry.checksum) return { ok: false, reason: 'checksum' }
  return { ok: true }
}

/**
 * 恢复某条本地快照：写回本地各 key → 刷新全部模块 store → 推送服务端。
 * 返回：{ ok, restored, missing }
 */
export async function restoreLocalSnapshot(id: string): Promise<{ ok: boolean; restored: string[]; missing: string[] }> {
  const list = await readIndex()
  const entry = list.find(function(e) { return e.id === id })
  if (!entry) return { ok: false, restored: [], missing: [] }
  const data = await readEntryData(id)
  if (!data) return { ok: false, restored: [], missing: [] }
  const check = await validateLocalSnapshot(entry)
  if (!check.ok) return { ok: false, restored: [], missing: [] }

  const restored: string[] = []
  const { safeSetItem } = await import('./storage')
  for (const name of Object.keys(data)) {
    const key = STORAGE_KEYS[name as keyof typeof STORAGE_KEYS]
    if (!key) continue
    try {
      if (safeSetItem(key, JSON.stringify(data[name]), '历史快照恢复')) restored.push(name)
    } catch { /* 单模块写入失败不阻断其余模块 */ }
  }
  const missing: string[] = []
  for (const name of Object.keys(STORAGE_KEYS)) {
    if (!data[name]) missing.push(name)
  }
  const { refreshAllModuleStores } = await import('../modules/registry')
  await refreshAllModuleStores()
  const { markAllChanged } = await import('./serverSync')
  markAllChanged()
  return { ok: true, restored: restored, missing: missing }
}

/** 清空本地历史（调试/测试与「释放空间」用） */
export async function clearLocalHistory(): Promise<void> {
  const list = await readIndex()
  for (const e of list) {
    try { await dbDel(ENTRY_PREFIX + e.id) } catch { /* ignore */ }
  }
  await writeIndex([])
}