/**
 * 统一图片库（IndexedDB，2026-12-06 新增）
 *
 * 为什么需要它：localStorage 单源配额约 5 MB，照片、奖状底图这类 dataURL 一旦进
 * localStorage（或进本地历史快照的整库副本），就会把配额吃满并抛 QuotaExceededError。
 * IndexedDB 的配额随磁盘增长（数百 MB 至 GB 量级），且写入是异步的，不阻塞主线程。
 *
 * 库沿用 `csms-social-security` / `photos`（原本只存社保卡照片），避免迁移历史数据；
 * 不同业务用 key 前缀区分：
 *   - ss_photo_<seq>        社保卡照片
 *   - award_bg_<templateId> 奖状模板底图（仅预览用，打印不输出）
 *
 * 存储值是 dataURL 字符串：与既有的渲染（<img :src>）、Excel 导出、服务端 JSON
 * 传输链路完全一致，不引入 Blob / ObjectURL 的生命周期管理成本。
 *
 * 同步元数据（localStorage，体积恒定且很小）：
 *   - csms_images_rev_v1     { revision }           已同步到的服务端版本号
 *   - csms_images_del_v1     string[]                待推送到服务端的删除 key
 * 脏 key 集合只保存在内存，页面关闭即失效——但数据已落 IDB，下次打开由版本号兜底。
 */
import { idbGet, idbSet, idbDel, idbKeys } from './idb'

const DB_NAME = 'csms-social-security'
const STORE = 'photos'

/** 已同步到的服务端 revision */
export const IMAGES_REV_KEY = 'csms_images_rev_v1'
/** 待推送的删除 key（服务端按 key 合并后，删除必须显式声明） */
const IMAGES_DEL_KEY = 'csms_images_del_v1'

/** 社保卡照片前缀 */
export const SS_PHOTO_PREFIX = 'ss_photo_'
/** 奖状底图前缀 */
export const AWARD_BG_PREFIX = 'award_bg_'

export function ssPhotoKey(seq: number): string { return SS_PHOTO_PREFIX + seq }
export function awardBgKey(templateId: string): string { return AWARD_BG_PREFIX + templateId }

/** 本地写入但尚未推送成功的 key（内存态，用于避免拉取时把本地新图误删） */
const dirtyKeys = new Set<string>()

/** 变更监听（由同步层注册，避免循环依赖） */
type ChangeListener = (key: string) => void
let listener: ChangeListener | null = null
export function setImageChangeListener(fn: ChangeListener | null): void { listener = fn }

function notify(key: string): void {
  dirtyKeys.add(key)
  if (listener) listener(key)
}

/** 是否属于图片库管理的 key（避免把别的数据当图片同步） */
export function isImageKey(key: string): boolean {
  return key.startsWith(SS_PHOTO_PREFIX) || key.startsWith(AWARD_BG_PREFIX)
}

/** 写入一张图片（dataURL） */
export async function putImage(key: string, dataUrl: string): Promise<void> {
  if (!isImageKey(key) || !dataUrl) return
  await idbSet(DB_NAME, STORE, key, dataUrl)
  notify(key)
}

/** 写入但不触发推送（服务端拉取回填、备份导入时使用） */
export async function putImageSilent(key: string, dataUrl: string): Promise<void> {
  if (!isImageKey(key) || !dataUrl) return
  await idbSet(DB_NAME, STORE, key, dataUrl)
}

/** 读取一张图片 */
export async function getImage(key: string): Promise<string | undefined> {
  return await idbGet(DB_NAME, STORE, key)
}

/** 删除一张图片（显式记录删除，供服务端同步） */
export async function removeImage(key: string): Promise<void> {
  await idbDel(DB_NAME, STORE, key)
  dirtyKeys.delete(key)
  const pending = readPendingDeletes()
  if (pending.indexOf(key) < 0) pending.push(key)
  writePendingDeletes(pending)
  if (listener) listener(key)
}

/** 列出全部图片 key */
export async function listImageKeys(): Promise<string[]> {
  const all = (await idbKeys(DB_NAME, STORE)) as IDBValidKey[]
  return all.filter(function(k): k is string { return typeof k === 'string' && isImageKey(k) })
}

/** 读取全部图片（key → dataURL），推送与备份导出用 */
export async function listImages(): Promise<Record<string, string>> {
  const map: Record<string, string> = {}
  for (const key of await listImageKeys()) {
    const v = await idbGet(DB_NAME, STORE, key)
    if (typeof v === 'string' && v) map[key] = v
  }
  return map
}

/** 读取指定 key 的图片（推送用，避免全量读盘） */
export async function readImages(subset: string[]): Promise<Record<string, string>> {
  const map: Record<string, string> = {}
  for (const key of subset) {
    const v = await idbGet(DB_NAME, STORE, key)
    if (typeof v === 'string' && v) map[key] = v
  }
  return map
}

/**
 * 批量导入（服务端拉取 / 备份恢复）。
 * prune=true 时删除本地有、map 中没有的 key（服务端为准）；
 * skip 里的 key（本地新增尚未推送、或存在待推送删除）不参与删除，避免误伤。
 */
export async function importImages(
  map: Record<string, string>,
  prune = false,
  skip: string[] = []
): Promise<number> {
  let n = 0
  for (const key of Object.keys(map)) {
    if (!isImageKey(key) || !map[key]) continue
    await idbSet(DB_NAME, STORE, key, map[key])
    n++
  }
  if (prune) {
    const keep = new Set(skip)
    for (const key of await listImageKeys()) {
      if (key in map) continue
      if (keep.has(key)) continue
      await idbDel(DB_NAME, STORE, key)
    }
  }
  return n
}

/** 取走待推送的删除列表（推送成功后由调用方 clear 确认） */
export function readPendingDeletes(): string[] {
  try {
    const raw = localStorage.getItem(IMAGES_DEL_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(function(k) { return typeof k === 'string' }) : []
  } catch { return [] }
}

export function writePendingDeletes(list: string[]): void {
  try {
    if (list.length === 0) localStorage.removeItem(IMAGES_DEL_KEY)
    else localStorage.setItem(IMAGES_DEL_KEY, JSON.stringify(list))
  } catch { /* 配额异常时忽略：删除列表丢失只影响服务端同步，不影响本地 */ }
}

/** 从待删除列表中移除已成功推送的 key */
export function confirmDeleted(sent: string[]): void {
  if (sent.length === 0) return
  const rest = readPendingDeletes().filter(function(k) { return sent.indexOf(k) < 0 })
  writePendingDeletes(rest)
}

/** 读取已同步到的服务端版本号 */
export function getSyncedRevision(): number {
  try {
    const raw = localStorage.getItem(IMAGES_REV_KEY)
    if (!raw) return 0
    const n = Number(JSON.parse(raw).revision)
    return Number.isFinite(n) ? n : 0
  } catch { return 0 }
}

/** 记录已同步到的服务端版本号 */
export function setSyncedRevision(revision: number): void {
  try { localStorage.setItem(IMAGES_REV_KEY, JSON.stringify({ revision: revision })) } catch { /* ignore */ }
}

/** 读取当前脏 key（不清空：推送成功后才清，避免 409 重试期间本地新图被误删） */
export function peekDirtyKeys(): string[] {
  return Array.from(dirtyKeys)
}

/** 推送成功后移除已确认的脏标记 */
export function clearDirty(keys: string[]): void {
  keys.forEach(function(k) { dirtyKeys.delete(k) })
}

/** 把 key 重新标记为脏（推送失败时回滚） */
export function markDirty(keys: string[]): void {
  keys.forEach(function(k) { dirtyKeys.add(k) })
}

/** 当前脏 key 数量（调试/测试用） */
export function dirtyCount(): number { return dirtyKeys.size }