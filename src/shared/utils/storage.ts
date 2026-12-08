import { STORAGE_KEYS } from '../types/constant'
import type { Student, FamilyInfo, FamilyMember, EmbeddedData, LegacyStudent } from '../types/student'
import { normalizeTagCodes, migrateGuardianTagCodes } from '../types/specialTag'
import { toLocalDateTimeString } from './formatHelper'
import { markChanged, markAllChanged, markImagesChanged } from './serverSync'
import { listImages, putImage, markDirty } from './imageStore'
import { APP_VERSION, DATA_SCHEMA_VERSION } from './appVersion'

/**
 * 统一存储层（v4-only，2026-10-13 重构；2026-10-24 新增数据版本控制 + 本地容灾快照）
 * - 数据层全部使用规范英文 key；中文表头由 shared/schema/studentSchema.ts 提供。
 * - 学生数据 key：csms_students_v2 = { students: Student[], savedAt, schemaVersion }
 * - 自动迁移：读到 v3 中文 key（csms_students_v1）时原地迁移为 v4 后写回新 key。
 * - 家庭成员只保存非空成员。
 * - 版本防护：加载时记录的 schemaVersion 高于当前版本 → 拒绝加载（防旧程序误处理新数据）；
 *   备份 JSON 带 appVersion/schemaVersion 头，导入时校验版本兼容。
 * - 本地容灾：每次保存防抖追加本地窗口化历史快照（csms_local_history，上限 15 条，见 dataHistory.ts），
 *   离线/未部署 NAS 时也可在"数据恢复"面板回滚。
 */

/** 本地历史快照防抖（500ms 合并连续保存，避免高频写入撑大历史） */
let historyTimer: ReturnType<typeof setTimeout> | null = null
function scheduleLocalSnapshot(kind: string) {
  if (historyTimer) clearTimeout(historyTimer)
  historyTimer = setTimeout(function() {
    historyTimer = null
    void import('./dataHistory').then(function(m) { m.pushLocalSnapshot(kind) })
  }, 500)
}

/** 本地存储写入失败的用户提示回调（由 App.vue 注册，避免 storage → UI store 的循环依赖） */
type StorageErrorHandler = (message: string) => void
let storageErrorHandler: StorageErrorHandler | null = null
let lastErrorAt = 0

export function setStorageErrorHandler(fn: StorageErrorHandler | null): void { storageErrorHandler = fn }

function reportStorageError(message: string): void {
  const now = Date.now()
  // 30 秒内只提示一次，避免自动保存每 30 秒弹一遍
  if (now - lastErrorAt < 30000) return
  lastErrorAt = now
  if (storageErrorHandler) storageErrorHandler(message)
}

/**
 * 带配额保护的 localStorage 写入（2026-12-06 新增）。
 *
 * 旧实现直接 setItem，配额满时抛出的 DOMException 没有任何人接管，
 * 用户只能在控制台看到一行英文异常，而数据其实已经写不进去了。
 * 现在：先尝试写入；失败时清理历史遗留的大 key 再重试一次；仍失败则明确提示，
 * 并让调用方继续（不中断界面操作）。
 */
export function safeSetItem(key: string, value: string, label = '数据'): boolean {
  try {
    localStorage.setItem(key, value)
    return true
  } catch (err) {
    if (!isQuotaError(err)) throw err
    // 兜底：清掉旧版本遗留在 localStorage 的历史快照（新版已迁 IndexedDB）
    try { localStorage.removeItem('csms_local_history') } catch { /* ignore */ }
    try {
      localStorage.setItem(key, value)
      return true
    } catch {
      reportStorageError('本地存储空间不足：' + label + ' 未能保存。请先在「导出备份」保存一份，再清理浏览器站点数据。')
      return false
    }
  }
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { name?: string; code?: number; message?: string }
  return e.name === 'QuotaExceededError'
    || e.name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || e.code === 22
    || e.code === 1014
    || /quota/i.test(String(e.message || ''))
}

/** 读取记录中的 schemaVersion（缺失视为旧格式，走迁移） */
function readSchemaVersion(parsed: Record<string, unknown> | null): number {
  if (!parsed || typeof parsed.schemaVersion !== 'number') return 0
  return parsed.schemaVersion
}

/** 记录来自更高版本数据 → 拒绝（返回 true 表示"是新版数据，当前程序不能处理"） */
function isNewerSchema(parsed: Record<string, unknown> | null): boolean {
  return readSchemaVersion(parsed) > DATA_SCHEMA_VERSION
}

/** v3 旧存储 key（仅迁移用） */
const LEGACY_STUDENTS_KEY = 'csms_students_v1'

/** 判断一条家庭成员记录是否全空（英文 key 归一化后判断） */
function isEmptyMember(m: object): boolean {
  const rec = m as Record<string, unknown>
  return ['name', 'age', 'relation', 'workUnit', 'occupation', 'annualIncome', 'health'].every(function(k) {
    return !String(rec[k] || '').trim()
  })
}

/**
 * 归一化单个家庭成员：v3 中文 key（姓名/年龄/与学生关系/工作单位/职业/年收入/健康状况）
 * 与 v4 英文 key 混合输入 → 统一输出英文 key；全空记录返回 null（空模板不存储）。
 * 必须先映射再判空，防止真实的中文 key 成员被当成空成员删除。
 */
export function normalizeMember(m: unknown): FamilyMember | null {
  if (!m || typeof m !== 'object') return null
  const rec = m as Record<string, unknown>
  const out: FamilyMember = {
    name: String(rec['姓名'] || rec.name || ''),
    age: String(rec['年龄'] || rec.age || ''),
    relation: String(rec['与学生关系'] || rec.relation || ''),
    workUnit: String(rec['工作单位'] || rec.workUnit || ''),
    occupation: String(rec['职业'] || rec.occupation || ''),
    annualIncome: String(rec['年收入'] || rec.annualIncome || ''),
    health: String(rec['健康状况'] || rec.health || '')
  }
  return isEmptyMember(out) ? null : out
}

/** 过滤全空成员并归一化为英文 key（兼容 v3 中文 key 与 v4 英文 key 两态，中文 key 成员不会丢失） */
function compactMembers(members: unknown[] | undefined): FamilyMember[] {
  return (Array.isArray(members) ? members : [])
    .map(normalizeMember)
    .filter(function(m): m is FamilyMember { return m !== null })
}

/** 判断是否为 v3 中文 key 学生记录 */
function isLegacyStudent(s: unknown): s is LegacyStudent {
  return !!s && typeof s === 'object' && ('姓名' in (s as Record<string, unknown>))
}

/** v3 中文 key → v4 英文 key（单个学生；家庭成员先映射英文 key 再过滤空成员） */
export function migrateStudentV3toV4(legacy: LegacyStudent): Student {
  const l = legacy as unknown as Record<string, unknown>
  const members = compactMembers(l['家庭成员'] as unknown[] | undefined)
  return {
    seq: Number(l['序号'] ?? 0),
    name: String(l['姓名'] ?? ''),
    gender: String(l['性别'] ?? ''),
    ethnicity: String(l['民族'] ?? ''),
    birthDate: String(l['出生年月'] ?? ''),
    idNumber: String(l['身份证号码'] ?? ''),
    formerResidence: String(l['入学前户籍所在地'] ?? ''),
    guardianPhone: String(l['家长手机号码'] ?? ''),
    address: String(l['详细通讯地址'] ?? ''),
    boardingStatus: String(l['学生寄宿状态'] ?? ''),
    lastDifficultyLevel: String(l['上一期困难等级认定'] ?? ''),
    aidProject: String(l['获得资助项目'] ?? ''),
    amount: String(l['金额'] ?? ''),
    familyMembers: members,
    insurance: String(l['保险购买情况'] ?? ''),
    socialSecurity: String(l['社保购买情况'] ?? ''),
    grade: String(l['年级'] ?? ''),
    classNo: String(l['班级'] ?? ''),
    fatherPhone: String(l['父亲联系电话'] ?? ''),
    motherPhone: String(l['母亲联系电话'] ?? ''),
    householdRegion: String(l['学生户籍地'] ?? ''),
    subsidyType: String(l['补助类型'] ?? ''),
    remark: String(l['备注'] ?? '')
  }
}

/** 归一化学生数组：v3 中文 key 自动迁移为 v4 英文 key，过滤空成员，归一化特殊学生标签（去重+剔除非法编码） */
export function normalizeStudents(raw: unknown[] | undefined): Student[] {
  if (!Array.isArray(raw)) return []
  return raw.map(function(s) {
    const rec = isLegacyStudent(s) ? migrateStudentV3toV4(s as LegacyStudent) : (s as Student)
    return {
      ...rec,
      familyMembers: compactMembers(rec.familyMembers as unknown[] | undefined) as unknown as Student['familyMembers'],
      specialTags: normalizeTagCodes(migrateGuardianTagCodes(rec.specialTags))
    }
  })
}

/** 从内置json加载（已清空，发布版无测试数据；保留结构供未来内置） */
export function getEmbeddedData(): EmbeddedData {
  return { students: [] as Student[] }
}

/** 从localStorage加载学生数据（v4 英文 key；旧 v3 中文 key 自动迁移；无数据返回 []） */
export function loadStudents(): Student[] {
  const saved = localStorage.getItem(STORAGE_KEYS.students)
  if (saved) {
    try {
      const data = JSON.parse(saved)
      if (isNewerSchema(data)) return []
      if (Array.isArray(data.students)) {
        return normalizeStudents(data.students)
      }
    } catch { /* ignore */ }
  }
  // 旧格式迁移（v3 中文 key）
  const legacy = localStorage.getItem(LEGACY_STUDENTS_KEY)
  if (legacy) {
    try {
      const data = JSON.parse(legacy)
      const students = normalizeStudents(Array.isArray(data.students) ? data.students : [])
      if (students.length > 0) {
        saveStudentData(students)
        localStorage.removeItem(LEGACY_STUDENTS_KEY)
        return students
      }
    } catch { /* ignore */ }
  }
  return []
}

/** 从学生记录派生家庭信息视图（供困难认定预测、首页统计等读取，不独立存储） */
export function deriveFamilyInfo(students: Student[]): FamilyInfo[] {
  return students.map(function(s) {
    return {
      name: s.name || '',
      idNumber: s.idNumber || '',
      birthDate: s.birthDate || '',
      ethnicity: s.ethnicity || '',
      gender: s.gender || '',
      householdAddress: s.formerResidence || '',
      fatherPhone: s.fatherPhone || '',
      motherPhone: s.motherPhone || '',
      householdRegion: s.householdRegion || '',
      currentAddress: s.address || '',
      difficultyLevel: s.lastDifficultyLevel || '',
      subsidyType: s.subsidyType || '',
      remark: s.remark || ''
    }
  })
}

/** 从localStorage加载家庭信息（由学生记录派生） */
export function loadFamilyInfo(): FamilyInfo[] {
  return deriveFamilyInfo(loadStudents())
}

/** 保存学生数据（唯一写入入口，v4 英文 key 一维结构，带 schemaVersion） */
export function saveStudentData(students: Student[]): void {
  if (!students || students.length === 0) return
  const ok = safeSetItem(STORAGE_KEYS.students, JSON.stringify({
    students,
    savedAt: toLocalDateTimeString(),
    schemaVersion: DATA_SCHEMA_VERSION
  }), '学生信息')
  if (!ok) return
  markChanged('students')
  scheduleLocalSnapshot('auto')
}

/** localStorage key → 服务端字段名（STORAGE_KEYS 的 name） */
function moduleNameOfKey(key: string): string | null {
  for (const name of Object.keys(STORAGE_KEYS)) {
    if (STORAGE_KEYS[name as keyof typeof STORAGE_KEYS] === key) return name
  }
  return null
}

/** 保存模块数据（带 schemaVersion） */
export function saveModuleData(key: string, data: unknown): void {
  const name = moduleNameOfKey(key)
  const ok = safeSetItem(key, JSON.stringify({
    data,
    savedAt: toLocalDateTimeString(),
    schemaVersion: DATA_SCHEMA_VERSION
  }), (name && MODULE_LABELS[name]) || key)
  if (!ok) return
  if (name) markChanged(name)
  scheduleLocalSnapshot('auto')
}

/** 各存储 key 的中文名（配额提示用），未登记的回退为 key 本身 */
const MODULE_LABELS: Record<string, string> = {
  club: '社团数据',
  dorm: '宿舍数据',
  grade: '成绩数据',
  socialSecurity: '社保卡数据',
  hygiene: '卫生值日数据',
  report: '报表数据',
  attendance: '考勤数据',
  award: '奖状数据',
  students: '学生信息'
}

/** 加载模块数据（更高版本数据拒绝加载返回 null） */
export function loadModuleData<T>(key: string): T | null {
  const saved = localStorage.getItem(key)
  if (!saved) return null
  try {
    const parsed = JSON.parse(saved)
    if (isNewerSchema(parsed)) return null
    return parsed.data as T
  } catch { return null }
}

/** 重置全部数据 */
export function resetAllData(): void {
  Object.values(STORAGE_KEYS).forEach(function(key) { localStorage.removeItem(key) })
  localStorage.removeItem(LEGACY_STUDENTS_KEY)
  markAllChanged()
  scheduleLocalSnapshot('reset')
}

/**
 * 导出全部数据为备份JSON（v4，无冗余，带版本头）
 * 结构：{ appVersion, schemaVersion, backupTime, students: Student[], club, dorm, grade, socialSecurity, ... }
 */
export function exportAllBackup(): string {
  const backup: Record<string, unknown> = {
    appVersion: APP_VERSION,
    schemaVersion: DATA_SCHEMA_VERSION,
    backupTime: toLocalDateTimeString()
  }
  Object.entries(STORAGE_KEYS).forEach(function([name, key]) {
    const saved = localStorage.getItem(key)
    if (saved) {
      try {
        const parsed = JSON.parse(saved)
        backup[name] = (name === 'students') ? parsed.students : parsed
      } catch { /* ignore */ }
    }
  })
  return JSON.stringify(backup, null, 2)
}

/** 备份 JSON 的版本校验结果 */
export type BackupVersionCheck =
  | { ok: true }
  | { ok: false; reason: 'newer' | 'invalid' }

/** 校验备份 JSON 版本（新版本数据拒绝导入，防止脏数据污染当前程序） */
export function checkBackupVersion(jsonStr: string): BackupVersionCheck {
  try {
    const backup = JSON.parse(jsonStr)
    const schema = typeof backup.schemaVersion === 'number' ? backup.schemaVersion : 0
    if (schema > DATA_SCHEMA_VERSION) return { ok: false, reason: 'newer' }
    return { ok: true }
  } catch {
    return { ok: false, reason: 'invalid' }
  }
}

/**
 * 从备份JSON恢复全部数据（带版本校验）
 * 兼容：backup.students 支持裸数组 或 { students: [...] }；v3 中文 key 学生自动迁移为 v4
 * 返回：true=成功；'newer'=备份来自更高版本（拒绝导入）
 */
export function importAllBackup(jsonStr: string): boolean | 'newer' {
  try {
    const backup = JSON.parse(jsonStr)
    const schema = typeof backup.schemaVersion === 'number' ? backup.schemaVersion : 0
    if (schema > DATA_SCHEMA_VERSION) return 'newer'

    const studentsRaw = Array.isArray(backup.students) ? backup.students : (backup.students && Array.isArray(backup.students.students) ? backup.students.students : null)
    if (!studentsRaw) return false
    const students = normalizeStudents(studentsRaw as unknown[])

    if (students.length > 0) {
      saveStudentData(students)
    }

    // 各业务模块数据
    Object.entries(STORAGE_KEYS).forEach(function([name, key]) {
      if (backup[name] && name !== 'students') {
        safeSetItem(key, JSON.stringify(backup[name]), MODULE_LABELS[name] || key)
      }
    })

    // 导入成功：整库推送至服务端（跨浏览器同步）
    markAllChanged()
    scheduleLocalSnapshot('import')

    return true
  } catch { return false }
}

/* ------------------------------------------------------------------ *
 * 备份 zip（v1.9.5）：backup.json + images/<key>.<ext>
 *
 * 旧版备份只遍历 STORAGE_KEYS（localStorage），照片和奖状底图存在
 * IndexedDB，导出的 JSON 里一张图都没有。换设备恢复后照片全丢，
 * 这是比配额爆掉更严重的问题，所以先做这一步。
 * 导入同时兼容旧 JSON（无 images/ 目录则只恢复业务数据）。
 * ------------------------------------------------------------------ */

const IMAGE_DIR = 'images/'

function dataUrlMime(dataUrl: string): string {
  const m = /^data:image\/([a-z0-9.+-]+)[;,]/.exec(dataUrl)
  return m ? m[1].toLowerCase() : 'jpeg'
}

function extFromMime(mime: string): string {
  if (mime === 'jpeg') return 'jpg'
  if (mime === 'svg+xml') return 'svg'
  if (mime === 'x-icon') return 'ico'
  return mime
}

function mimeFromExt(ext: string): string {
  if (ext === 'jpg') return 'jpeg'
  if (ext === 'svg') return 'svg+xml'
  if (ext === 'ico') return 'x-icon'
  return ext
}

/**
 * 导出完整备份 zip：业务数据（backup.json）+ 全部图片（照片、奖状底图）。
 * 图片以原始 base64 存放且不压缩（JPEG/WebP 本身已压缩，DEFLATE 只会白耗 CPU）。
 */
export async function exportAllBackupZip(): Promise<Blob> {
  const JSZip = (await import('jszip')).default
  const zip = new JSZip()

  const backup = JSON.parse(exportAllBackup()) as Record<string, unknown>
  const images = await listImages()
  const index: Array<{ key: string; file: string; bytes: number }> = []

  for (const key of Object.keys(images)) {
    const dataUrl = images[key]
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) continue
    const mime = dataUrlMime(dataUrl)
    const file = IMAGE_DIR + key + '.' + extFromMime(mime)
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
    zip.file(file, base64, { base64: true, compression: 'STORE' })
    index.push({ key, file, bytes: base64.length })
  }

  backup.imageIndex = index
  backup.hasImages = index.length > 0
  zip.file('backup.json', JSON.stringify(backup, null, 2))
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } })
}

/** 判断文件是否为 zip（PK\x03\x04） */
async function isZipFile(file: File): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer())
  return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04
}

/**
 * 从备份文件恢复（自动识别 zip / 旧 JSON）。
 * 返回 true=成功；'newer'=备份来自更高版本；false=文件损坏或格式不符。
 */
export async function importAllBackupFile(file: File): Promise<boolean | 'newer'> {
  if (!(await isZipFile(file))) {
    const text = await file.text()
    return importAllBackup(text)
  }

  const JSZip = (await import('jszip')).default
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const entry = zip.file('backup.json')
  if (!entry) return false
  const jsonStr = await entry.async('string')

  const check = checkBackupVersion(jsonStr)
  if (!check.ok) return check.reason === 'newer' ? 'newer' : false

  // 先恢复图片（写 IDB + 标记待推送），再恢复业务数据：
  // 底图迁 IDB 后，模板里只存背景 key，顺序反了会出现「模板已引用、图还没到」的空窗
  const keys: string[] = []
  const files = Object.keys(zip.files).filter(function(n) { return n.startsWith(IMAGE_DIR) && !zip.files[n].dir })
  for (const name of files) {
    const rel = name.slice(IMAGE_DIR.length)
    const dot = rel.lastIndexOf('.')
    if (dot <= 0) continue
    const key = rel.slice(0, dot)
    const mime = mimeFromExt(rel.slice(dot + 1).toLowerCase())
    const base64 = await zip.files[name].async('base64')
    await putImage(key, 'data:image/' + mime + ';base64,' + base64)
    keys.push(key)
  }
  if (keys.length > 0) {
    markDirty(keys)
    markImagesChanged()
  }

  const result = importAllBackup(jsonStr)
  return result
}
