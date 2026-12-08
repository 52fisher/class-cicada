/**
 * 服务端同步层（跨浏览器持久化，2026-10-14 新增，2026-10-14 升级支持远程服务器）
 *
 * 部署形态：Docker 单容器（server.mjs 伺服静态 + /api/state、/api/photos），数据存挂载卷 JSON 文件。
 * 浏览器访问同一地址时，启动/聚焦/周期从服务端拉取合并；本地保存后防抖推送。
 *
 * 服务器地址解析（按优先级）：
 *  1. URL 查询参数 ?server=http://NAS:8080 —— 临时指定（自动记忆到 localStorage，方便手机/平板直接访问）；
 *  2. localStorage csms_server_url —— 用户在"服务器设置"里配置的地址（exe / 任意静态页 / dev server 均可连 NAS）；
 *  3. 同源 /api/state —— Docker 容器 / 部署了 server.mjs 的服务；
 *  4. 以上都探测失败 → 本地模式（全部调用 no-op，零影响）。
 *
 * 同步策略（模块级版本号 savedAt，字符串同格式可比较）：
 *  - 拉取：逐模块比较服务端 savedAt 与本地 savedAt，服务端较新才覆盖本地（不覆盖本地新数据）；
 *  - 推送：本地保存后 1.5s 防抖 PUT，服务端逐模块比较取新（后写覆盖 + 不覆盖远端更新）；
 *  - 图片（社保卡照片 + 奖状底图）：独立 /api/images，按 revision 增量同步，
 *    推送只带脏 key 与显式删除列表，服务端按 key 合并；409 冲突时先拉取再重试一次。
 *    （2026-12-06 改：旧实现按 savedAt 整体覆盖 map，新设备导入空备份会把云端照片清空）
 *  - 降级：非服务端部署（file://、纯静态服务器、未配置地址）自动识别为"本地模式"。
 */
import { ref } from 'vue'
import { STORAGE_KEYS } from '../types/constant'
import { refreshAllModuleStores } from '../modules/registry'
import { toLocalDateTimeString } from './formatHelper'
import {
  readImages, importImages, setImageChangeListener,
  getSyncedRevision, setSyncedRevision, peekDirtyKeys, clearDirty, markDirty,
  readPendingDeletes, confirmDeleted
} from './imageStore'
import { DATA_SCHEMA_VERSION } from './appVersion'

/** 同步状态（AppHeader 显示徽标） */
export const syncStatus = ref<'checking' | 'online' | 'local'>('checking')

/** 已连接的服务端地址（空 = 同源；'local' = 本地模式；非空绝对地址 = 远程配置） */
export const serverAddress = ref<string>('')

/** 用户配置的远程服务器地址 key */
export const SERVER_URL_KEY = 'csms_server_url'

/** 本地图片版本元数据已迁至 imageStore（csms_images_rev_v1），此处不再维护 */

const PUSH_DELAY = 1500
const IMAGES_DELAY = 8000
const PULL_INTERVAL = 60000

let enabled = false
let baseUrl = '' // '' = 同源；否则为配置的绝对地址（无末尾斜杠）
const dirtyKeys = new Set<string>()
let pushTimer: ReturnType<typeof setTimeout> | null = null
let imagesDirty = false
let imagesTimer: ReturnType<typeof setTimeout> | null = null
let imagesInFlight = false
let pullTimer: ReturnType<typeof setInterval> | null = null

export function isServerSyncEnabled(): boolean { return enabled }

function apiUrl(path: string): string { return baseUrl + path }

function normalizeUrl(url: string): string {
  const trimmed = url.trim()
  if (!trimmed) return ''
  if (!/^https?:\/\//i.test(trimmed)) return ''
  return trimmed.replace(/\/+$/, '')
}

/**
 * 配置远程服务器地址（用户界面调用）。
 * url 为空 → 清除配置，回到同源/本地模式。
 * 成功后重新初始化同步链路。
 */
export async function configureServer(url: string): Promise<void> {
  const normalized = normalizeUrl(url)
  if (normalized) {
    localStorage.setItem(SERVER_URL_KEY, normalized)
  } else {
    localStorage.removeItem(SERVER_URL_KEY)
  }
  enabled = false
  if (pullTimer) { clearInterval(pullTimer); pullTimer = null }
  if (pushTimer) { clearTimeout(pushTimer); pushTimer = null }
  if (imagesTimer) { clearTimeout(imagesTimer); imagesTimer = null }
  dirtyKeys.clear()
  imagesDirty = false
  syncStatus.value = 'checking'
  await initServerSync()
}

/** 读取配置：URL 参数优先（并记忆），其次 localStorage */
function resolveServerUrl(): string {
  if (typeof window === 'undefined') return ''
  try {
    const params = new URLSearchParams(window.location.search)
    const fromQuery = normalizeUrl(params.get('server') || '')
    if (fromQuery) {
      localStorage.setItem(SERVER_URL_KEY, fromQuery)
      return fromQuery
    }
    const stored = localStorage.getItem(SERVER_URL_KEY)
    return stored ? normalizeUrl(stored) : ''
  } catch { return '' }
}

/**
 * 初始化：解析服务器地址 → 探测服务端 → 启用同步 → 首次拉取合并 → 启动周期拉取。
 * 任何失败均静默降级为本地模式。
 */
export async function initServerSync(): Promise<void> {
  if (typeof window === 'undefined' || window.location.protocol === 'file:') {
    syncStatus.value = 'local'
    serverAddress.value = 'local'
    return
  }
  const configured = resolveServerUrl()
  baseUrl = configured
  try {
    const res = await fetch(apiUrl('/api/state'), { method: 'GET', signal: AbortSignal.timeout(4000) })
    if (!res.ok) throw new Error('no server')
    enabled = true
    syncStatus.value = 'online'
    serverAddress.value = baseUrl || location.origin
    setImageChangeListener(function() { markImagesChanged() })
    await pullFromServer()
    pullTimer = setInterval(function() { void pullFromServer() }, PULL_INTERVAL)
    document.addEventListener('visibilitychange', function() {
      if (!document.hidden) void pullFromServer()
    })
    window.addEventListener('focus', function() { void pullFromServer() })
  } catch {
    enabled = false
    syncStatus.value = 'local'
    serverAddress.value = 'local'
  }
}

/** 本地某模块数据已变化（由 storage.ts 在保存后调用），防抖推送 */
export function markChanged(name: string): void {
  if (!enabled) return
  dirtyKeys.add(name)
  if (!pushTimer) pushTimer = setTimeout(function() { void flushPush() }, PUSH_DELAY)
}

/** 本地图片库已变化（由 imageStore 变更监听调用），防抖推送 */
export function markImagesChanged(): void {
  if (!enabled) return
  imagesDirty = true
  if (!imagesTimer) imagesTimer = setTimeout(function() { void flushImages() }, IMAGES_DELAY)
}

/** 兼容旧命名（社保卡模块曾直接调用） */
export const markPhotosChanged = markImagesChanged

/**
 * 全部数据已变化（重置/导入备份后调用），整库推送业务模块。
 * 注意：图片库不在此列——备份里没有图片时绝不能推送空 map（那会清空云端图片），
 * 只有显式 importImages 后再逐个 key 推送。
 */
export function markAllChanged(): void {
  if (!enabled) return
  for (const name of Object.keys(STORAGE_KEYS)) dirtyKeys.add(name)
  if (!pushTimer) pushTimer = setTimeout(function() { void flushPush() }, PUSH_DELAY)
}

/** 从服务端拉取并合并（启动/聚焦/周期调用） */
export async function pullFromServer(): Promise<void> {
  if (!enabled) return
  try {
    const res = await fetch(apiUrl('/api/state'))
    if (!res.ok) return
    const server = await res.json()
    // 版本防护：服务端数据结构版本高于当前程序 → 拒绝拉取（防止旧程序误处理新数据）
    if (typeof server.schemaVersion === 'number' && server.schemaVersion > DATA_SCHEMA_VERSION) return
    let changed = false
    for (const name of Object.keys(STORAGE_KEYS)) {
      const key = STORAGE_KEYS[name as keyof typeof STORAGE_KEYS]
      const sv = server[name]
      if (!sv || typeof sv !== 'object') continue
      const svSavedAt = String(sv.savedAt || '')
      if (!svSavedAt) continue
      const localSavedAt = readSavedAt(key)
      if (svSavedAt > localSavedAt) {
        localStorage.setItem(key, JSON.stringify(
          name === 'students'
            ? { students: Array.isArray(sv.data) ? sv.data : [], savedAt: svSavedAt }
            : { data: sv.data, savedAt: svSavedAt }
        ))
        changed = true
      }
    }
    const imagesChanged = await pullImages()
    if (changed || imagesChanged) {
      // 重新从 localStorage 初始化各 store（服务端数据已写入本地）
      await refreshAllModuleStores()
    }
  } catch { /* 网络异常静默，下次再拉 */ }
}

function readSavedAt(key: string): string {
  const raw = localStorage.getItem(key)
  if (!raw) return ''
  try { return String(JSON.parse(raw).savedAt || '') } catch { return '' }
}

/** 防抖推送业务状态 */
async function flushPush(): Promise<void> {
  pushTimer = null
  if (dirtyKeys.size === 0) return
  const names = Array.from(dirtyKeys)
  dirtyKeys.clear()
  const payload: Record<string, unknown> = { schemaVersion: DATA_SCHEMA_VERSION }
  for (const name of names) {
    const key = STORAGE_KEYS[name as keyof typeof STORAGE_KEYS]
    const raw = localStorage.getItem(key)
    if (!raw) {
      // 本地已无该模块数据 → 推送删除语义
      payload[name] = { data: null, savedAt: toLocalDateTimeString() }
      continue
    }
    try {
      const parsed = JSON.parse(raw)
      payload[name] = name === 'students'
        ? { data: Array.isArray(parsed.students) ? parsed.students : [], savedAt: String(parsed.savedAt || '') }
        : { data: parsed.data, savedAt: String(parsed.savedAt || '') }
    } catch { /* 跳过无法解析的 key */ }
  }
  try {
    await fetch(apiUrl('/api/state'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
  } catch { /* 网络失败静默：数据保留在本地，下次保存再推 */ }
}

/**
 * 拉取图片库（按 revision 增量）。
 * 服务端版本与本地一致时只返回 {unchanged:true}，不再每次聚焦都下载全量图。
 */
async function pullImages(): Promise<boolean> {
  try {
    const since = getSyncedRevision()
    const res = await fetch(apiUrl('/api/images?since=' + since))
    if (!res.ok) return false
    const body = await res.json()
    if (!body || body.unchanged === true) return false
    if (typeof body.revision !== 'number') return false
    const map = body.map && typeof body.map === 'object' ? body.map as Record<string, string> : {}
    // 本地新增未推送的 key、以及待推送删除的 key 不参与 prune
    const skip = peekDirtyKeys().concat(readPendingDeletes())
    const n = await importImages(map, true, skip)
    setSyncedRevision(body.revision)
    return n > 0
  } catch { return false }
}

/**
 * 推送图片变更（只发脏 key + 删除列表）。
 *
 * 与旧实现的区别：旧实现每次推送都把整库 map 发上去，服务端按 savedAt 整体替换；
 * 新设备（本地空库）执行导入备份后会推一个空 map，把云端照片全部清掉。
 * 现在服务端按 key 合并，空 map 不会造成任何删除。
 */
async function flushImages(): Promise<void> {
  imagesTimer = null
  if (!imagesDirty || imagesInFlight) return
  imagesInFlight = true
  try {
    const deletes = readPendingDeletes()
    const dirty = peekDirtyKeys().filter(function(k) { return deletes.indexOf(k) < 0 })
    const puts = await readImages(dirty)
    if (Object.keys(puts).length === 0 && deletes.length === 0) {
      imagesDirty = false
      return
    }
    const send = function(baseRevision: number): Promise<Response> {
      return fetch(apiUrl('/api/images'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schemaVersion: DATA_SCHEMA_VERSION,
          baseRevision: baseRevision,
          puts: puts,
          deletes: deletes
        })
      })
    }
    let res = await send(getSyncedRevision())
    if (res.status === 409) {
      // 版本冲突：先拉最新（不 prune 本地脏数据），再基于新版本重试一次
      const conflict = await res.clone().json().catch(function() { return null })
      await pullImages()
      const nextRev = conflict && typeof conflict.revision === 'number' ? conflict.revision : getSyncedRevision()
      res = await send(nextRev)
    }
    if (!res.ok) {
      // 失败：保留脏标记与删除列表，30 秒后再试（不丢数据）
      markDirty(dirty)
      imagesDirty = true
      if (enabled && !imagesTimer) imagesTimer = setTimeout(function() { void flushImages() }, 30000)
      return
    }
    const body = await res.json().catch(function() { return null })
    if (body && typeof body.revision === 'number') setSyncedRevision(body.revision)
    clearDirty(dirty)
    confirmDeleted(deletes)
    imagesDirty = false
  } catch {
    imagesDirty = true
    if (enabled && !imagesTimer) imagesTimer = setTimeout(function() { void flushImages() }, 30000)
  } finally {
    imagesInFlight = false
  }
}

// ===== 云端历史快照（容灾恢复，2026-10-24） =====

export interface CloudHistoryEntry {
  id: string
  time: string
  ts: string
  kind: string
  schemaVersion: number
  studentCount: number
  checksum: string
  firstOfDay: boolean
  /** 该快照覆盖的模块名（服务端返回；不含的模块恢复时保持现状） */
  modules?: string[]
}

/** 拉取云端历史快照列表（本地模式返回 null） */
export async function fetchHistoryList(): Promise<CloudHistoryEntry[] | null> {
  if (!enabled) return null
  try {
    const res = await fetch(apiUrl('/api/history'), { signal: AbortSignal.timeout(6000) })
    if (!res.ok) return null
    const body = await res.json()
    return Array.isArray(body.entries) ? body.entries as CloudHistoryEntry[] : []
  } catch { return null }
}

/**
 * 恢复云端历史快照：服务端校验（checksum/schemaVersion）+ 自动备份当前 + 覆盖，
 * 成功后立即拉取合并刷新全部 store。
 * 返回：{ ok, restored } —— restored = 快照覆盖的模块名（缺失模块客户端保持现状）。
 */
export async function restoreHistoryEntry(id: string): Promise<{ ok: boolean; restored: string[] }> {
  if (!enabled) return { ok: false, restored: [] }
  try {
    const res = await fetch(apiUrl('/api/history/' + encodeURIComponent(id) + '/restore'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(6000)
    })
    if (!res.ok) return { ok: false, restored: [] }
    const body = await res.json()
    if (!body || body.ok !== true) return { ok: false, restored: [] }
    await pullFromServer()
    return { ok: true, restored: Array.isArray(body.restored) ? body.restored : [] }
  } catch { return { ok: false, restored: [] } }
}
