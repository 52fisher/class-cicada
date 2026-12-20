/**
 * 班知了 — 服务端（纯 Node 内置模块，无任何 npm 依赖）
 *
 * 职责：
 *  1. 伺服 dist/ 静态资源（SPA：任意路径回退到 index.html）
 *  2. GET  /api/state  读取整库状态（跨浏览器持久化的权威数据源）
 *  3. PUT  /api/state  合并写入业务状态（逐 key 按 savedAt 取新，原子写 + 历史快照）
 *  4. GET  /api/images?since=N  读取图片库（社保卡照片 + 奖状底图）；
 *       since 等于当前 revision 时只回 {unchanged:true}，不再全量传图
 *  5. PUT  /api/images  按 key 合并写入（puts 新增/覆盖、deletes 显式删除、
 *       baseRevision 做并发保护，旧客户端只发 map 时按并集处理、永不删除）
 *  5b. /api/photos 为旧路径别名，行为完全一致
 *
 * 数据格式（/data/state.json）：
 *   {
 *     "schemaVersion": 4,          ← 数据结构版本（与前端 DATA_SCHEMA_VERSION 一致）
 *     "serverVersion": "1.1.0",    ← 服务端版本（与前端 APP_VERSION 一致）
 *     "backupTime": "2026-10-14 10:00:00",
 *     "students": { "data": [Student...], "savedAt": "..." },
 *     "club":     { "data": {...}, "savedAt": "..." },
 *     ... 与前端 STORAGE_KEYS 各模块一一对应
 *   }
 * 图片（/data/photos.json）：{ "schemaVersion": 4, "revision": 12, "savedAt": "...", "map": { "ss_photo_1": "data:image/jpeg;base64,..." } }
 *
 * 版本与防脏数据（2026-10-24 新增）：
 *  - 每次 PUT 校验 schemaVersion，高于当前版本 → 409 拒绝（防止低版本客户端污染新格式数据）；
 *  - 每次成功写入前，旧文件自动归档到 /data/history/state-<时间戳>.json（保留最近 30 份）/
 *    photos-<时间戳>.json（保留最近 10 份），供误操作/脏数据回滚；
 *  - 读取时 JSON 损坏 → 自动从最近历史快照恢复主文件并继续服务（不静默丢数据）。
 *
 * 环境变量：
 *  DATA_DIR  数据目录（默认 /data，Docker 挂载卷）
 *  PORT      监听端口（默认 80）
 */
import http from 'http'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const DATA_DIR = process.env.DATA_DIR || '/data'
const PORT = Number(process.env.PORT || 80)
const STATE_FILE = path.join(DATA_DIR, 'state.json')
const PHOTOS_FILE = path.join(DATA_DIR, 'photos.json')
const HISTORY_DIR = path.join(DATA_DIR, 'history')
const DIST_DIR = path.join(__dirname, 'dist')

/** 服务端版本（与前端 src/shared/utils/appVersion.ts APP_VERSION 同步维护） */
const SERVER_VERSION = '1.10.0'
/** 数据结构版本（与前端 DATA_SCHEMA_VERSION 同步维护） */
const DATA_SCHEMA_VERSION = 4
/**
 * 数据容灾策略（2026-10-24 实施，窗口化降采样 + 上限裁剪）：
 *  - state 内嵌 history 快照（最多 STATE_HISTORY_MAX 条，超限从最旧裁剪）：
 *      * 距上一条已保留快照 ≤5 分钟 → 合并（保留最新一条）；
 *      * 距上一条已保留快照 >5 分钟 → 追加一条（代表该半小时窗口的最新状态）；
 *      * 跨自然日 → 强制追加（防止 23:59 与次日 00:01 被 5 分钟窗口误合并）；
 *      * 每日首条（firstOfDay）固定保留，不被 5 分钟窗口替换（每日至少 1 条，配合当日最后一条构成"最早+最新"对照）；
 *  - 文件级冗余快照（损坏自愈用）：state 保留 7 份 / photos 保留 10 份（照片体积大，少留）。
 */
const STATE_HISTORY_MAX = 50
const STATE_WINDOW_MIN = 5
const FILE_STATE_HISTORY_KEEP = 7
const PHOTOS_HISTORY_KEEP = 10

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8'
}

/** 确保数据目录存在 */
function ensureDataDir() {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }) } catch { /* ignore */ }
  try { fs.mkdirSync(HISTORY_DIR, { recursive: true }) } catch { /* ignore */ }
}

/** 本地时间戳（YYYY-MM-DD HH:mm:ss，与前端本地时间格式一致） */
function localStamp() {
  const d = new Date()
  const p = function(n) { return String(n).padStart(2, '0') }
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds())
}

/** 文件名安全时间戳（YYYYMMDD-HHmmss-SSS，毫秒级避免同秒连续写入覆盖） */
function localStampForFile() {
  const d = new Date()
  const p = function(n) { return String(n).padStart(2, '0') }
  return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') +
    '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) +
    '-' + String(d.getMilliseconds()).padStart(3, '0')
}

/** 原子写：先写 .tmp 再 rename，避免半截文件 */
function atomicWrite(file, obj) {
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2))
  fs.renameSync(tmp, file)
}

/**
 * 写入前历史快照：把当前主文件归档到 history/，并清理超量旧快照。
 * base：'state' | 'photos'（对应保留份数不同；state 内嵌快照为主，文件级仅作损坏自愈冗余）
 */
function snapshotBeforeWrite(file, base) {
  try {
    if (!fs.existsSync(file)) return
    const keep = base === 'state' ? FILE_STATE_HISTORY_KEEP : PHOTOS_HISTORY_KEEP
    const name = base + '-' + localStampForFile() + '.json'
    fs.copyFileSync(file, path.join(HISTORY_DIR, name))
    const files = fs.readdirSync(HISTORY_DIR).filter(function(f) { return f.indexOf(base + '-') === 0 }).sort()
    while (files.length > keep) {
      fs.unlinkSync(path.join(HISTORY_DIR, files.shift()))
    }
  } catch { /* 快照失败不阻断写入 */ }
}

/** 简单字符串校验和（djb2 风格，零依赖；用于历史快照完整性校验） */
function checksumOf(str) {
  let h = 5381
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) >>> 0
  }
  return h.toString(16)
}

/** 两个 ISO 时间是否同一天（按服务器本地日期） */
function sameLocalDay(isoA, isoB) {
  const a = new Date(isoA)
  const b = new Date(isoB)
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/** 剥离 history 字段（快照 data 不嵌套 history，避免无限膨胀） */
function stripHistory(state) {
  const copy = Object.assign({}, state)
  delete copy.history
  return copy
}

/**
 * 窗口化历史快照：把当前 state 压入内嵌 history 链，按容灾策略去重 + 上限裁剪。
 * kind：'auto' | 'import' | 'reset' | 'pre-restore' | 'restore' | 'manual'
 * force=true：跳过 5 分钟窗口合并，强制追加（用于恢复动作的 pre-restore 备份与 restore 结果，
 *             保证"恢复前状态"与"恢复后状态"都保留在时间线上，不会被毫秒级间隔合并吞掉）。
 * 返回：带新 history 链的完整 state（不写盘，由调用方原子写）。
 */
function pushStateHistory(state, kind, force) {
  const data = stripHistory(state)
  const now = new Date()
  const entry = {
    id: localStampForFile(),
    ts: now.toISOString(),
    time: localStamp(),
    kind: kind || 'auto',
    schemaVersion: typeof data.schemaVersion === 'number' ? data.schemaVersion : DATA_SCHEMA_VERSION,
    studentCount: data.students && Array.isArray(data.students.data) ? data.students.data.length : 0,
    checksum: checksumOf(JSON.stringify(data)),
    data: data
  }
  const list = Array.isArray(state.history) ? state.history.slice() : []
  const last = list[list.length - 1]
  if (!last || !sameLocalDay(last.ts, entry.ts)) {
    // 空链 或 跨自然日：强制追加；该日首条固定保留
    entry.firstOfDay = true
    list.push(entry)
  } else {
    const gapMin = (now - new Date(last.ts)) / 60000
    if (force || gapMin > STATE_WINDOW_MIN || last.firstOfDay) {
      list.push(entry)
    } else {
      // 5 分钟窗口内 → 合并（保留最新），但绝不吞掉当日首条
      list[list.length - 1] = entry
    }
  }
  // 上限裁剪：超 50 条从最旧开始清（优先清历史日条目，天然保留近 7 天）
  while (list.length > STATE_HISTORY_MAX) list.shift()
  const out = Object.assign({}, data, { history: list })
  return out
}

/** 读取历史快照（按 id；不存在返回 null） */
function findHistoryEntry(state, id) {
  const list = Array.isArray(state.history) ? state.history : []
  return list.find(function(e) { return e.id === id }) || null
}

/** 恢复历史快照：校验 → 备份当前 → 覆盖（各模块 savedAt 提升为当前，保证全设备接受） */
function restoreHistoryEntry(existing, id) {
  const entry = findHistoryEntry(existing, id)
  if (!entry) return { error: 'not found' }
  const data = entry.data || {}
  if (checksumOf(JSON.stringify(data)) !== entry.checksum) {
    return { error: 'checksum mismatch' }
  }
  if (typeof data.schemaVersion === 'number' && data.schemaVersion > DATA_SCHEMA_VERSION) {
    return { error: 'schema too new' }
  }
  // 1) 当前状态先入史（pre-restore 备份，防误回退；force 强制保留，不被 5 分钟窗口合并）
  let chain = pushStateHistory(existing, 'pre-restore', true)
  // 2) 快照数据覆盖（提升各模块 savedAt 为当前时间 → 拉取端按版本比较自动接受）
  const restored = JSON.parse(JSON.stringify(data))
  for (const name of Object.keys(restored)) {
    const e = restored[name]
    if (e && typeof e === 'object' && typeof e.savedAt === 'string') e.savedAt = localStamp()
  }
  restored.schemaVersion = DATA_SCHEMA_VERSION
  restored.backupTime = localStamp()
  // 3) 恢复结果也入史（'restore'，force 保留完整时间线；必须携带上一步的链，避免覆盖 pre-restore）
  const withChain = Object.assign({}, restored, { history: chain.history })
  chain = pushStateHistory(withChain, 'restore', true)
  const final = Object.assign({}, restored, { history: chain.history })
  atomicWrite(STATE_FILE, final)
  // 快照覆盖的模块列表（恢复提示用：快照中没有的模块，客户端保持现状）
  const restoredModules = Object.keys(data).filter(function(k) {
    return k !== 'schemaVersion' && k !== 'backupTime' && k !== 'appVersion'
  })
  return { ok: true, schemaVersion: final.schemaVersion, restored: restoredModules }
}

/**
 * 读取 JSON；损坏时自动从最近历史快照恢复主文件并返回恢复数据（不静默丢数据）。
 * base：'state' | 'photos'
 */
function readJsonSafe(file, fallback, base) {
  try {
    const raw = fs.readFileSync(file, 'utf8')
    return JSON.parse(raw)
  } catch {
    try {
      const files = fs.readdirSync(HISTORY_DIR).filter(function(f) { return f.indexOf(base + '-') === 0 }).sort()
      const last = files[files.length - 1]
      if (last) {
        const snapRaw = fs.readFileSync(path.join(HISTORY_DIR, last), 'utf8')
        const data = JSON.parse(snapRaw)
        fs.copyFileSync(path.join(HISTORY_DIR, last), file)
        console.warn('[csms-server] ' + file + ' corrupted, recovered from history/' + last)
        return data
      }
    } catch { /* ignore */ }
    return fallback
  }
}

/** 读请求体（限制大小，超限返回 false） */
function readBody(req, limitBytes) {
  return new Promise(function(resolve) {
    let size = 0
    const chunks = []
    req.on('data', function(c) {
      size += c.length
      if (size > limitBytes) { resolve(null); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', function() {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) }
      catch { resolve(null) }
    })
    req.on('error', function() { resolve(null) })
  })
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*'
  })
  res.end(body)
}

/** CORS 预检（exe / 静态页面 / dev server 跨域访问 /api 时浏览器先发 OPTIONS） */
function handlePreflight(req, res) {
  res.writeHead(204, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400'
  })
  res.end()
}

/**
 * 合并 state：PUT 提交的每个 key，若 savedAt 比现有新则覆盖，否则保留现有。
 * data 为 null 表示删除该 key（前端重置后同步）。
 */
function mergeState(existing, incoming) {
  const out = Object.assign({}, existing)
  let changed = false
  for (const name of Object.keys(incoming)) {
    const entry = incoming[name]
    if (!entry || typeof entry !== 'object') continue
    const savedAt = String(entry.savedAt || '')
    if (!savedAt) continue
    const prev = out[name] && out[name].savedAt ? String(out[name].savedAt) : ''
    if (savedAt > prev) {
      if (entry.data === null) { delete out[name]; changed = true }
      else { out[name] = { data: entry.data, savedAt: savedAt }; changed = true }
    }
  }
  if (changed) out.backupTime = localStamp()
  return changed ? out : existing
}

/**
 * 读取图片库（社保卡照片 + 奖状底图）。
 *
 * 旧文件只有 { savedAt, map }，没有 revision；这里补齐为 1，保证升级后能继续被
 * 增量协议识别，不需要单独迁移脚本。
 */
function readImages() {
  const raw = readJsonSafe(PHOTOS_FILE, { revision: 0, savedAt: '', map: {} }, 'photos')
  const map = raw && typeof raw.map === 'object' && raw.map ? raw.map : {}
  let revision = Number(raw && raw.revision)
  if (!Number.isFinite(revision) || revision < 0) revision = Object.keys(map).length > 0 ? 1 : 0
  return { revision: revision, savedAt: String((raw && raw.savedAt) || ''), map: map }
}

function sameImageMap(a, b) {
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  for (const k of ka) {
    if (a[k] !== b[k]) return false
  }
  return true
}

/**
 * 按 key 合并图片（2026-12-06 重写，修掉「整体替换」导致的数据丢失）。
 *
 * 旧实现按 savedAt 整体覆盖 map：新设备（本地 IDB 为空）执行导入备份后会推送
 * 一个空 map 加当前时间戳，服务端照单全收，整个照片库被清空。现在改为：
 *  - puts：逐 key 覆盖/新增；
 *  - deletes：显式删除列表（客户端删除图片时必须登记）；
 *  - 旧客户端（没有 puts/deletes，只有 map）：只做并集，绝不删除。
 */
function applyImageMutation(base, body) {
  const map = Object.assign({}, base.map)
  const puts = body.puts && typeof body.puts === 'object' ? body.puts : null
  if (puts) {
    for (const k of Object.keys(puts)) {
      const v = puts[k]
      if (typeof v === 'string' && v) map[k] = v
    }
  } else if (body.map && typeof body.map === 'object') {
    for (const k of Object.keys(body.map)) {
      const v = body.map[k]
      if (typeof v === 'string' && v) map[k] = v
    }
  }
  const deletes = Array.isArray(body.deletes) ? body.deletes : []
  for (const k of deletes) {
    if (typeof k === 'string') delete map[k]
  }
  return map
}

/** 静态资源伺服（SPA 回退 + 路径遍历防护） */
function serveStatic(req, res, urlPath) {
  const decoded = decodeURIComponent(urlPath)
  let filePath = path.normalize(path.join(DIST_DIR, decoded))
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403); res.end('Forbidden'); return
  }
  let candidate = filePath
  if (!fs.existsSync(candidate) || fs.statSync(candidate).isDirectory()) {
    candidate = path.join(DIST_DIR, 'index.html')
  }
  try {
    const ext = path.extname(candidate).toLowerCase()
    const content = fs.readFileSync(candidate)
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff'
    })
    res.end(content)
  } catch {
    res.writeHead(404); res.end('Not Found')
  }
}

ensureDataDir()

const server = http.createServer(async function(req, res) {
  const url = new URL(req.url, 'http://localhost')
  const urlPath = url.pathname

  // CORS 预检
  if (req.method === 'OPTIONS') { handlePreflight(req, res); return }

  // ---- API ----
  if (urlPath === '/api/state') {
    if (req.method === 'GET') {
      const state = readJsonSafe(STATE_FILE, {}, 'state')
      // 响应剥离 history（内嵌快照仅供恢复 API 使用，避免每次拉取传输 50 条全量）
      const slim = Object.assign({}, state)
      delete slim.history
      sendJson(res, 200, Object.assign({ serverVersion: SERVER_VERSION, schemaVersion: DATA_SCHEMA_VERSION }, slim))
      return
    }
    if (req.method === 'PUT') {
      const body = await readBody(req, 20 * 1024 * 1024)
      if (!body || typeof body !== 'object') { sendJson(res, 400, { error: 'invalid json' }); return }
      // 版本防护：来自更高版本客户端的数据拒绝合并（防止旧服务器被新格式数据污染）
      if (typeof body.schemaVersion === 'number' && body.schemaVersion > DATA_SCHEMA_VERSION) {
        sendJson(res, 409, { error: 'schema too new', current: DATA_SCHEMA_VERSION, incoming: body.schemaVersion })
        return
      }
      delete body.history // 防客户端注入：history 链只由服务端维护
      const existing = readJsonSafe(STATE_FILE, {}, 'state')
      const merged = mergeState(existing, body)
      // 持久化版本头（首次写入或旧文件无头时补齐）
      if (typeof merged.schemaVersion !== 'number') merged.schemaVersion = DATA_SCHEMA_VERSION
      snapshotBeforeWrite(STATE_FILE, 'state')
      // 内嵌窗口化历史快照（容灾）
      const withHistory = pushStateHistory(merged, 'auto')
      atomicWrite(STATE_FILE, withHistory)
      sendJson(res, 200, { ok: true, keys: Object.keys(merged), schemaVersion: DATA_SCHEMA_VERSION })
      return
    }
    sendJson(res, 405, { error: 'method not allowed' })
    return
  }

  // ---- 历史快照（容灾恢复） ----
  if (urlPath === '/api/history' || urlPath === '/api/history/') {
    if (req.method === 'GET') {
      const state = readJsonSafe(STATE_FILE, {}, 'state')
      const entries = (Array.isArray(state.history) ? state.history : []).map(function(e) {
        const d = e.data || {}
        const modules = Object.keys(d).filter(function(k) {
          return k !== 'schemaVersion' && k !== 'backupTime' && k !== 'appVersion'
        })
        return {
          id: e.id, time: e.time, ts: e.ts, kind: e.kind, schemaVersion: e.schemaVersion,
          studentCount: e.studentCount, checksum: e.checksum, firstOfDay: !!e.firstOfDay,
          modules: modules
        }
      })
      sendJson(res, 200, { entries: entries })
      return
    }
    sendJson(res, 405, { error: 'method not allowed' })
    return
  }
  const histMatch = urlPath.match(/^\/api\/history\/([^/]+)\/restore$/)
  if (histMatch && req.method === 'POST') {
    const existing = readJsonSafe(STATE_FILE, {}, 'state')
    const result = restoreHistoryEntry(existing, histMatch[1])
    if (result.error) {
      const code = result.error === 'not found' ? 404 : 409
      sendJson(res, code, { error: result.error })
      return
    }
    sendJson(res, 200, result)
    return
  }

  if (urlPath === '/api/images' || urlPath === '/api/photos') {
    if (req.method === 'GET') {
      const current = readImages()
      const sinceRaw = url.searchParams.get('since')
      const since = sinceRaw === null ? NaN : Number(sinceRaw)
      // 增量语义：客户端版本已是最新 → 只回版本号，不传图（省流量，聚焦时不再全量下载）
      if (Number.isFinite(since) && since === current.revision) {
        sendJson(res, 200, { revision: current.revision, unchanged: true, schemaVersion: DATA_SCHEMA_VERSION })
        return
      }
      sendJson(res, 200, {
        serverVersion: SERVER_VERSION,
        schemaVersion: DATA_SCHEMA_VERSION,
        revision: current.revision,
        savedAt: current.savedAt,
        map: current.map
      })
      return
    }
    if (req.method === 'PUT') {
      const body = await readBody(req, 64 * 1024 * 1024)
      if (!body || typeof body !== 'object') { sendJson(res, 400, { error: 'invalid json' }); return }
      if (typeof body.schemaVersion === 'number' && body.schemaVersion > DATA_SCHEMA_VERSION) {
        sendJson(res, 409, { error: 'schema too new', current: DATA_SCHEMA_VERSION, incoming: body.schemaVersion })
        return
      }
      const current = readImages()
      const baseRevision = Number(body.baseRevision)
      const legacy = !Number.isFinite(baseRevision)
      // 并发保护：客户端基于旧版本提交 → 让它先拉最新再重试，避免把别人的新增覆盖掉
      if (!legacy && baseRevision !== current.revision) {
        sendJson(res, 409, { error: 'revision conflict', revision: current.revision })
        return
      }
      const map = applyImageMutation(current, body)
      // 内容没有实际变化：不写盘、不归档，直接返回当前版本（空推送不再制造垃圾快照）
      if (sameImageMap(current.map, map)) {
        sendJson(res, 200, { ok: true, revision: current.revision, unchanged: true, count: Object.keys(map).length })
        return
      }
      const next = {
        revision: current.revision + 1,
        savedAt: localStamp(),
        schemaVersion: DATA_SCHEMA_VERSION,
        map: map
      }
      snapshotBeforeWrite(PHOTOS_FILE, 'photos')
      atomicWrite(PHOTOS_FILE, next)
      sendJson(res, 200, { ok: true, revision: next.revision, count: Object.keys(map).length })
      return
    }
    sendJson(res, 405, { error: 'method not allowed' })
    return
  }

  if (urlPath === '/api/health') {
    sendJson(res, 200, { ok: true, dataDir: DATA_DIR, serverVersion: SERVER_VERSION, schemaVersion: DATA_SCHEMA_VERSION })
    return
  }

  // ---- 静态资源（其余全部） ----
  if (req.method === 'GET' || req.method === 'HEAD') {
    serveStatic(req, res, urlPath)
    return
  }
  sendJson(res, 404, { error: 'not found' })
})

server.listen(PORT, function() {
  console.log('[csms-server] listening on port ' + PORT + ', data dir: ' + DATA_DIR)
})
