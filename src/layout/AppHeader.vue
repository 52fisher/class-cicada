<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useUIStore } from '../shared/store/useUIStore'
import { exportAllBackupZip, importAllBackupFile, resetAllData } from '../shared/utils/storage'
import { toLocalDateString } from '../shared/utils/formatHelper'
import { refreshAllModuleStores } from '../shared/modules/registry'
import { syncStatus, serverAddress, configureServer, SERVER_URL_KEY, fetchHistoryList, restoreHistoryEntry, type CloudHistoryEntry } from '../shared/utils/serverSync'
import { getLocalHistory, restoreLocalSnapshot, validateLocalSnapshot, type LocalHistoryEntry } from '../shared/utils/dataHistory'
import { APP_NAME, APP_VERSION, APP_SLOGAN, DATA_SCHEMA_VERSION, CHANGELOG } from '../shared/utils/appVersion'

const ui = useUIStore()

/** 顶栏右侧浮层：数据恢复 / 服务器设置 / 关于（同一时间只开一个，避免层叠遮挡） */
type HeaderPanel = 'history' | 'server' | 'about'
const activePanel = ref<HeaderPanel | null>(null)
const serverInput = ref('')

function togglePanel(name: HeaderPanel) {
  if (activePanel.value === name) {
    activePanel.value = null
    return
  }
  activePanel.value = name
  if (name === 'server') serverInput.value = localStorage.getItem(SERVER_URL_KEY) || ''
  if (name === 'history') loadHistoryData()
}

function closePanels() { activePanel.value = null }

/** Esc 关闭浮层（键盘用户不必再去找底部的关闭按钮） */
function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && activePanel.value) closePanels()
}
onMounted(function() { document.addEventListener('keydown', onKeydown) })
onUnmounted(function() { document.removeEventListener('keydown', onKeydown) })

// ===== 数据恢复面板（云端 + 本地窗口化历史） =====
const cloudEntries = ref<CloudHistoryEntry[]>([])
const localEntries = ref<LocalHistoryEntry[]>([])
const historyLoading = ref(false)

async function loadHistoryData() {
  historyLoading.value = true
  try {
    cloudEntries.value = await fetchHistoryList() || []
    localEntries.value = await getLocalHistory()
    await refreshLocalValidation()
  } finally {
    historyLoading.value = false
  }
}

function kindLabel(kind: string): { text: string; cls: string } {
  const map: Record<string, [string, string]> = {
    auto: ['自动保存', ''],
    import: ['导入', 'b-import'],
    reset: ['重置', 'b-reset'],
    'pre-restore': ['恢复前备份', 'b-restore'],
    restore: ['恢复结果', 'b-ok'],
    manual: ['手动', 'b-import']
  }
  const hit = map[kind] || [kind, '']
  return { text: hit[0], cls: hit[1] }
}

/**
 * 本地快照校验结果缓存。
 * 快照迁 IDB 后数据不再常驻内存，校验需要异步读回并重算 checksum，
 * 因此改为打开面板时算一次、恢复/导入后重算，模板只读缓存。
 */
const localValidation = ref<Record<string, { ok: boolean; reason?: string }>>({})

async function refreshLocalValidation() {
  const out: Record<string, { ok: boolean; reason?: string }> = {}
  for (const e of localEntries.value) out[e.id] = await validateLocalSnapshot(e)
  localValidation.value = out
}

/** 模块中文名（恢复摘要 / 快照覆盖徽标用；顺序即展示顺序） */
const MODULE_NAMES: Record<string, string> = {
  students: '学生信息', club: '选社团', dorm: '宿舍', grade: '成绩',
  socialSecurity: '社保卡', hygiene: '卫生值日', report: '报表', attendance: '考勤'
}

/** 某条快照（本地 data / 云端 modules 字段）是否含指定模块 */
function hasModule(e: { data?: Record<string, unknown>; modules?: string[] }, name: string): boolean {
  const list = Array.isArray(e.modules) ? e.modules : Object.keys(e.data || {})
  return list.indexOf(name) >= 0
}

/** 快照模块覆盖是否可知（云端需新版服务端返回 modules；本地快照始终有 data） */
function modsKnown(e: { data?: Record<string, unknown>; modules?: string[] }): boolean {
  return Array.isArray(e.modules) || !!e.data
}

/** 生成恢复结果摘要：告知哪些模块已恢复、哪些快照中没有（保持现状） */
function restoreSummary(src: string, restored: string[]): string {
  const all = Object.keys(MODULE_NAMES)
  const got = restored.filter(function(m) { return MODULE_NAMES[m] })
  const missing = all.filter(function(m) { return got.indexOf(m) < 0 })
  if (missing.length === 0) return '已从' + src + '恢复全部数据（' + all.length + ' 个模块）'
  const lackNames = missing.map(function(m) { return MODULE_NAMES[m] })
  const list = lackNames.slice(0, 3).join('、') + (lackNames.length > 3 ? ' 等' + lackNames.length + ' 项' : '')
  return '已恢复 ' + got.length + ' 个模块；该快照不含：' + list + '（保持当前）'
}

async function restoreCloud(id: string, time: string) {
  if (!confirm('将从云端快照（' + time + '）恢复全部数据。\n恢复前服务端会自动备份当前数据，可随时再次回退。是否继续？')) return
  const r = await restoreHistoryEntry(id)
  if (r.ok) {
    await refreshAllModuleStores()
    ui.showToast(restoreSummary('云端快照', r.restored), 'success')
    await loadHistoryData()
  } else {
    ui.showToast('恢复失败：快照无效或网络异常', 'error')
  }
}

async function restoreLocal(id: string, time: string) {
  if (!confirm('将从本地快照（' + time + '）恢复全部数据（本机离线恢复）。\n是否继续？')) return
  const r = await restoreLocalSnapshot(id)
  if (r.ok) {
    ui.showToast(restoreSummary('本地快照', r.restored), 'success')
    await loadHistoryData()
  } else {
    ui.showToast('恢复失败：快照校验未通过或数据损坏', 'error')
  }
}

async function onExportBackup() {
  try {
    const blob = await exportAllBackupZip()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = APP_NAME + '_备份_' + toLocalDateString() + '.zip'
    a.click()
    // 释放 Blob URL（大文件不释放会一直占内存）
    setTimeout(function() { URL.revokeObjectURL(a.href) }, 10000)
    ui.showToast('完整备份已导出（含照片与奖状底图）', 'success')
  } catch (err) {
    ui.showToast('导出失败：' + ((err as Error).message || '未知错误'), 'error')
  }
}

function onImportBackup() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.zip,.json'
  input.onchange = async function() {
    const file = input.files?.[0]
    if (!file) return
    if (!confirm('将从备份文件恢复全部数据（含照片与奖状底图）。\n当前数据会被覆盖，建议先导出一份。是否继续？')) return
    try {
      const result = await importAllBackupFile(file)
      if (result === true) {
        await refreshAllModuleStores()
        ui.showToast('数据已恢复，所有模块已刷新', 'success')
      } else if (result === 'newer') {
        ui.showToast('恢复失败：备份来自更高版本，请先升级程序', 'error')
      } else {
        ui.showToast('恢复失败：文件格式错误或已损坏', 'error')
      }
    } catch (err) {
      ui.showToast('恢复失败：' + ((err as Error).message || '文件无法读取'), 'error')
    }
  }
  input.click()
}

function onReset() {
  ui.showModal({
    title: '确认重置',
    body: '<p>此操作将清除所有模块数据并恢复为内置原始数据，不可撤销！</p>',
    footer: '<button class="btn btn-danger" onclick="document.dispatchEvent(new Event(\'confirm-reset-all\'))">确认重置</button><button class="btn" onclick="document.dispatchEvent(new Event(\'close-modal\'))">取消</button>'
  })
}

document.addEventListener('confirm-reset-all', function() {
  ui.closeModal()
  resetAllData()
  // 刷新所有模块 store（由模块注册表统一驱动）
  refreshAllModuleStores().then(function() {
    ui.showToast('全部数据已重置', 'success')
  })
})

async function onSaveServer() {
  const url = serverInput.value.trim()
  if (url && !/^https?:\/\//i.test(url)) {
    ui.showToast('地址需以 http:// 或 https:// 开头，如 http://192.168.1.10:8080', 'error')
    return
  }
  await configureServer(url)
  if (url) {
    ui.showToast('服务器配置已保存，正在连接…', 'success')
  } else {
    ui.showToast('已清除配置，回到自动模式', 'success')
  }
  closePanels()
}

function syncBadgeTitle(): string {
  if (syncStatus.value === 'online') {
    return '已连接服务器：' + (serverAddress.value || '同源部署') + '\n多浏览器/设备共享同一份数据'
  }
  if (syncStatus.value === 'local') {
    return '本地模式：未检测到服务器\n可在"服务器设置"里配置 NAS 地址，实现跨浏览器同步'
  }
  return '正在检测服务器…'
}

/** 主题 switch 状态：开 = 夜间（手动 dark，或 auto 且系统当前为暗色） */
const themeOn = computed(function() {
  return ui.themeMode === 'dark' || (ui.themeMode === 'auto' && ui.themeApplied === 'dark')
})

/** 点击 switch：手动切换为日间 / 夜间（显式覆盖，不再循环） */
function toggleTheme() {
  ui.setThemeMode(themeOn.value ? 'light' : 'dark')
}

function themeTitle(): string {
  const mode = ui.themeMode
  const label = mode === 'dark' ? '夜间' : mode === 'light' ? '日间' : '跟随系统（当前' + (ui.themeApplied === 'dark' ? '夜间' : '日间') + '）'
  return '主题：' + label
}

/** 移动端「更多」菜单（小屏幕收纳不常用的头部按钮） */
const showMoreMenu = ref(false)
function toggleMoreMenu() { showMoreMenu.value = !showMoreMenu.value }
function runMore(fn: () => void) { showMoreMenu.value = false; fn() }
</script>

<template>
  <header class="app-header">
    <div class="header-left">
      <h1>{{ APP_NAME }}</h1>
      <span class="brand-slogan">一知就了</span>
    </div>
    <div class="header-right">
      <span v-if="syncStatus === 'online'" class="sync-badge online" :title="syncBadgeTitle()">☁ 云端已同步</span>
      <span v-else-if="syncStatus === 'local'" class="sync-badge local" :title="syncBadgeTitle()">◌ 本地模式</span>
      <span v-else class="sync-badge checking" title="正在检测服务器…">… 检测中</span>
      <div class="theme-control" :title="themeTitle()">
        <button class="theme-auto-btn" :class="{ active: ui.themeMode === 'auto' }" @click="ui.setThemeMode('auto')" title="跟随系统">自动</button>
        <button class="theme-switch" :class="{ on: themeOn }" role="switch" :aria-checked="themeOn" @click="toggleTheme" :title="themeOn ? '切换到日间' : '切换到夜间'">
          <span class="theme-switch-track">
            <span class="theme-switch-thumb">{{ themeOn ? '🌙' : '☀' }}</span>
          </span>
        </button>
      </div>
      <div class="header-actions">
        <button class="header-btn" @click="togglePanel('history')">数据恢复</button>
        <button class="header-btn" @click="togglePanel('server')">服务器设置</button>
        <button class="header-btn" @click="togglePanel('about')">关于</button>
        <button class="header-btn" @click="onImportBackup">导入备份</button>
        <button class="header-btn" @click="onExportBackup">导出备份</button>
        <button class="header-btn danger" @click="onReset">重置全部</button>
      </div>
      <div class="header-more-wrap">
        <button class="header-btn more-btn" @click="toggleMoreMenu" title="更多操作">☰ 更多</button>
        <template v-if="showMoreMenu">
          <div class="more-overlay" @click="showMoreMenu = false"></div>
          <div class="more-menu">
            <button class="more-item" @click="runMore(function() { togglePanel('history') })">数据恢复</button>
            <button class="more-item" @click="runMore(function() { togglePanel('server') })">服务器设置</button>
            <button class="more-item" @click="runMore(function() { togglePanel('about') })">关于</button>
            <button class="more-item" @click="runMore(onImportBackup)">导入备份</button>
            <button class="more-item" @click="runMore(onExportBackup)">导出备份</button>
            <button class="more-item danger" @click="runMore(onReset)">重置全部</button>
          </div>
        </template>
      </div>
    </div>

    <!-- 点击浮层外的任意位置关闭（透明遮罩，不改变页面观感） -->
    <div v-if="activePanel" class="panel-scrim" @click="closePanels"></div>

    <Transition name="server-panel">
      <div v-if="activePanel === 'about'" class="server-panel about-panel">
        <div class="panel-head">
          <h3>关于{{ APP_NAME }}</h3>
          <button class="panel-close" type="button" title="关闭（Esc）" aria-label="关闭" @click="closePanels">×</button>
        </div>
        <div class="panel-body">
          <p class="about-slogan">{{ APP_SLOGAN }}</p>
          <div class="about-ver">
            版本 <b>{{ APP_VERSION }}</b> · 数据版本 v{{ DATA_SCHEMA_VERSION }}
          </div>
          <div class="about-changelog">
            <div v-for="entry in CHANGELOG" :key="entry.version" class="about-entry">
              <div class="about-entry-head">v{{ entry.version }} <span>{{ entry.date }}</span></div>
              <ul>
                <li v-for="(note, i) in entry.notes" :key="i">{{ note }}</li>
              </ul>
            </div>
          </div>
          <div class="server-actions">
            <button class="btn" @click="closePanels">关闭</button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 数据恢复：云端（NAS 内嵌窗口化历史）+ 本地（离线兜底 15 条） -->
    <Transition name="server-panel">
      <div v-if="activePanel === 'history'" class="server-panel history-panel">
        <div class="panel-head">
          <h3>数据恢复</h3>
          <div class="panel-head-tools">
            <button class="btn btn-sm" :disabled="historyLoading" @click="loadHistoryData">{{ historyLoading ? '加载中…' : '刷新' }}</button>
            <button class="panel-close" type="button" title="关闭（Esc）" aria-label="关闭" @click="closePanels">×</button>
          </div>
        </div>
        <div class="panel-body">
          <p class="server-tip">历史按时间窗口自动保留（近 7 天每日至少 1 条 + 当日最新状态）。恢复前系统会自动备份当前数据，可随时回退。</p>

          <div class="hist-section">
            <div class="hist-section-title">☁ 云端历史（服务器）</div>
            <div v-if="syncStatus === 'online'">
              <div v-if="cloudEntries.length === 0" class="hist-empty">暂无云端历史快照</div>
              <div v-for="e in cloudEntries" :key="e.id" class="hist-item">
                <div class="hist-info">
                  <div class="hist-time">{{ e.time }} <span class="hist-flag" v-if="e.firstOfDay" title="该日首条（固定保留）">首条</span></div>
                  <div class="hist-meta">
                    <span class="hist-kind" :class="kindLabel(e.kind).cls">{{ kindLabel(e.kind).text }}</span>
                    <span>学生 {{ e.studentCount }} 人</span>
                    <span>v{{ e.schemaVersion }}</span>
                    <span class="hist-mod" v-if="modsKnown(e)" :class="hasModule(e, 'hygiene') ? 'mod-on' : 'mod-off'">卫生值日{{ hasModule(e, 'hygiene') ? '✓' : '✗' }}</span>
                  </div>
                </div>
                <button class="btn btn-sm btn-primary" @click="restoreCloud(e.id, e.time)">恢复</button>
              </div>
            </div>
            <div v-else class="hist-empty">未连接服务器（可在"服务器设置"配置 NAS 地址）</div>
          </div>

          <div class="hist-section">
            <div class="hist-section-title">◌ 本地历史（本机）</div>
            <div v-if="localEntries.length === 0" class="hist-empty">暂无本地历史快照</div>
            <div v-for="e in localEntries" :key="e.id" class="hist-item">
              <div class="hist-info">
                <div class="hist-time">{{ e.time }} <span class="hist-flag" v-if="e.firstOfDay" title="该日首条（固定保留）">首条</span></div>
                <div class="hist-meta">
                  <span class="hist-kind" :class="kindLabel(e.kind).cls">{{ kindLabel(e.kind).text }}</span>
                  <span>学生 {{ e.studentCount }} 人</span>
                  <span :class="{ 'hist-bad': !localValidation[e.id]?.ok }">{{ localValidation[e.id]?.ok ? '校验通过' : '校验失败' }}</span>
                  <span class="hist-mod" v-if="modsKnown(e)" :class="hasModule(e, 'hygiene') ? 'mod-on' : 'mod-off'">卫生值日{{ hasModule(e, 'hygiene') ? '✓' : '✗' }}</span>
                </div>
              </div>
              <button class="btn btn-sm" :disabled="!localValidation[e.id]?.ok" @click="restoreLocal(e.id, e.time)">恢复</button>
            </div>
          </div>

          <div class="server-actions">
            <button class="btn" @click="closePanels">关闭</button>
          </div>
        </div>
      </div>
    </Transition>

    <Transition name="server-panel">
      <div v-if="activePanel === 'server'" class="server-panel">
        <div class="panel-head">
          <h3>服务器设置</h3>
          <button class="panel-close" type="button" title="关闭（Esc）" aria-label="关闭" @click="closePanels">×</button>
        </div>
        <div class="panel-body">
          <p class="server-tip">配置 NAS / 服务器地址后，本机数据将自动同步到服务器，其他浏览器/设备访问同一地址即可共享同一份数据。留空 = 自动检测（同源部署 / 本地模式）。</p>
          <input
            v-model="serverInput"
            class="server-input"
            placeholder="http://192.168.1.10:8080（留空则自动检测）"
            @keydown.enter="onSaveServer"
          />
          <div class="server-actions">
            <button class="btn btn-primary" @click="onSaveServer">保存并连接</button>
            <button class="btn" @click="closePanels">取消</button>
          </div>
        </div>
      </div>
    </Transition>
  </header>
</template>

<style scoped>
.app-header {
  height: var(--header-height);
  background: linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%);
  color: white;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  box-shadow: 0 2px 8px rgba(0,0,0,0.12);
  flex-shrink: 0;
  position: relative;
}
.header-left { display: flex; align-items: baseline; gap: 9px; min-width: 0; }
.header-left h1 { font-size: 19px; font-weight: 800; letter-spacing: 2px; }
.brand-slogan {
  font-size: 12px;
  color: rgba(255,255,255,0.78);
  letter-spacing: 1px;
  white-space: nowrap;
  padding-left: 9px;
  border-left: 1px solid rgba(255,255,255,0.35);
  line-height: 1;
}
.header-right { display: flex; gap: 8px; align-items: center; }
.sync-badge {
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 999px;
  white-space: nowrap;
}
.sync-badge.online { background: rgba(18, 185, 129, 0.9); color: #fff; }
.sync-badge.local { background: rgba(255,255,255,0.18); color: #fff; }
.sync-badge.checking { background: rgba(250,204,21,0.35); color: #fff; }
.header-btn {
  background: rgba(255,255,255,0.15);
  border: 1px solid rgba(255,255,255,0.25);
  color: #fff;
  padding: 6px 14px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 13px;
  transition: background 0.2s;
}
.header-btn:hover { background: rgba(255,255,255,0.3); }
.header-btn.danger { background: rgba(220,38,38,0.5); border-color: rgba(220,38,38,0.6); }
.header-btn.danger:hover { background: rgba(220,38,38,0.7); }

/* 主题控制：跟随系统按钮 + 日/夜 switch 开关 */
.theme-control { display: flex; align-items: center; gap: 6px; }
.theme-auto-btn {
  background: rgba(255,255,255,0.15);
  border: 1px solid rgba(255,255,255,0.25);
  color: rgba(255,255,255,0.85);
  font-size: 12px;
  padding: 3px 10px;
  border-radius: 999px;
  cursor: pointer;
  transition: all 0.2s;
  font-family: inherit;
}
.theme-auto-btn:hover { background: rgba(255,255,255,0.3); color: #fff; }
.theme-auto-btn.active { background: rgba(255,255,255,0.95); color: var(--primary-dark); font-weight: 600; border-color: transparent; }
.theme-switch {
  width: 58px;
  height: 30px;
  border-radius: 999px;
  border: 2px solid rgba(255,255,255,0.35);
  background: linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%);
  cursor: pointer;
  padding: 0;
  position: relative;
  transition: background 0.3s, border-color 0.3s;
  box-shadow: inset 0 1px 3px rgba(0,0,0,0.18);
  font-family: inherit;
  outline: none;
}
.theme-switch:focus-visible { box-shadow: 0 0 0 3px rgba(255,255,255,0.45); }
.theme-switch.on {
  background: linear-gradient(135deg, #5a76e8 0%, #1e2a5a 100%);
  border-color: rgba(255,255,255,0.55);
}
.theme-switch-track { position: absolute; inset: 0; }
.theme-switch-thumb {
  position: absolute;
  top: 50%;
  left: 2px;
  transform: translateY(-50%);
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 4px rgba(0,0,0,0.35);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  line-height: 1;
  transition: left 0.28s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.theme-switch.on .theme-switch-thumb { left: calc(100% - 24px); }

/* 桌面端头部按钮组（默认显示）；移动端收纳到「更多」菜单 */
.header-actions { display: flex; gap: 8px; align-items: center; }
.header-more-wrap { display: none; position: relative; }
.more-btn { display: inline-flex; }
.more-overlay { position: fixed; inset: 0; z-index: 1100; background: rgba(0,0,0,0.3); }
.more-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 1200;
  min-width: 170px;
  background: var(--bg-card);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 10px;
  box-shadow: var(--shadow-lg);
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.more-item {
  background: none;
  border: none;
  text-align: left;
  padding: 9px 12px;
  border-radius: 7px;
  font-size: 13px;
  color: var(--text);
  cursor: pointer;
  font-family: inherit;
  white-space: nowrap;
  transition: background 0.15s;
}
.more-item:hover { background: var(--gray-100); }
.more-item.danger { color: var(--danger); }
.more-item.danger:hover { background: var(--danger-light); }

/* ===== 移动端 / 平板适配 ===== */
@media (max-width: 1100px) {
  .header-actions { display: none; }
  .header-more-wrap { display: block; }
  .sync-badge { display: none; }
}
@media (max-width: 900px) {
  .header-left h1 { font-size: 15px; letter-spacing: 1px; }
  .brand-slogan { display: none; }
  .app-header { padding: 0 10px; }
  .theme-auto-btn { padding: 3px 8px; font-size: 11px; }
}

/* 浮层遮罩：透明，只负责「点空白处关闭」 */
.panel-scrim { position: fixed; inset: 0; z-index: 1090; background: transparent; }

.server-panel {
  position: absolute;
  top: calc(var(--header-height) - 6px);
  right: 24px;
  z-index: 1100; /* 高于旧编辑器 EditorHeader(z-index:100) 与页面 sticky 表头，防止被遮挡 */
  width: 420px;
  max-width: calc(100vw - 24px); /* 窄屏（手机）不溢出：宽面板按视口收窄 */
  max-height: 78vh;
  overflow: auto;
  display: flex;
  flex-direction: column;
  background: var(--bg-card);
  color: var(--text);
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0,0,0,0.18);
}
/* 标题栏吸顶：内容再长，× 也始终在右上方，不用滚到底 */
.panel-head {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 12px 10px 18px;
  flex: 0 0 auto;
  background: var(--bg-card);
  border-bottom: 1px solid var(--border);
  border-radius: 12px 12px 0 0;
}
.panel-head h3 { font-size: 15px; margin: 0; }
.panel-head-tools { display: flex; align-items: center; gap: 8px; }
.panel-close {
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: var(--gray-100);
  color: var(--text-light);
  font-size: 19px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.panel-close:hover { background: var(--danger-light); color: var(--danger); }
.panel-close:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
.panel-body { padding: 12px 18px 16px; flex: 0 0 auto; }
.server-tip { font-size: 12px; color: var(--text-light); line-height: 1.6; margin: 0 0 12px; }
.server-input {
  width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  font-size: 13px;
  box-sizing: border-box;
  outline: none;
  transition: border-color 0.2s;
}
.server-input:focus { border-color: var(--primary); }
.server-actions { display: flex; gap: 8px; margin-top: 12px; justify-content: flex-end; }

.about-panel { width: 480px; max-height: 72vh; }
.history-panel { width: 560px; max-height: 78vh; }
.hist-section { margin-top: 10px; }
.hist-section-title { font-size: 12px; font-weight: 600; color: var(--text-light); margin-bottom: 6px; }
.hist-empty { font-size: 12px; color: var(--text-light); padding: 10px; text-align: center; background: var(--gray-100); border-radius: 6px; }
.hist-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  margin-bottom: 6px;
  background: var(--bg-card);
}
.hist-info { min-width: 0; }
.hist-time { font-size: 13px; font-weight: 600; color: var(--text); display: flex; align-items: center; gap: 6px; }
.hist-flag { font-size: 10px; color: var(--warning); border: 1px solid var(--warning); border-radius: 3px; padding: 0 4px; }
.hist-meta { display: flex; flex-wrap: wrap; gap: 4px 8px; font-size: 11px; color: var(--text-light); margin-top: 3px; align-items: center; }
.hist-meta > span { white-space: nowrap; }
.hist-kind { padding: 1px 6px; border-radius: 3px; background: var(--gray-200); color: var(--text); }
.hist-kind.b-import { background: var(--primary-light); color: var(--primary); }
.hist-kind.b-reset { background: var(--warning-light); color: var(--warning); }
.hist-kind.b-restore { background: var(--primary-light); color: var(--primary); }
.hist-kind.b-ok { background: var(--success-light); color: var(--success); }
.hist-bad { color: var(--danger); }
.hist-mod { padding: 1px 6px; border-radius: 999px; font-size: 10px; white-space: nowrap; }
.hist-mod.mod-on { background: var(--success-light); color: var(--success); }
.hist-mod.mod-off { background: var(--gray-200); color: var(--text-light); }
.about-slogan { font-size: 13px; color: var(--primary); letter-spacing: 1px; margin: 0 0 6px; }
.about-ver { font-size: 14px; color: var(--text); margin: 4px 0 12px; }
.about-ver b { color: var(--primary); }
.about-changelog { display: flex; flex-direction: column; gap: 10px; }
.about-entry {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 12px;
  background: var(--gray-50);
}
.about-entry-head {
  font-size: 13px;
  font-weight: 700;
  color: var(--primary-dark);
  margin-bottom: 4px;
}
.about-entry-head span { font-weight: 400; color: var(--text-light); margin-left: 6px; }
.about-entry ul { margin: 0; padding-left: 18px; }
.about-entry li { font-size: 12px; color: var(--text); line-height: 1.7; }

.server-panel-enter-active, .server-panel-leave-active { transition: opacity 0.18s, transform 0.18s; }
.server-panel-enter-from, .server-panel-leave-to { opacity: 0; transform: translateY(-6px); }

/* 窄屏浮层定位放在最后，避免被上面的基础 .server-panel 规则覆盖 */
@media (max-width: 900px) {
  .server-panel { right: 12px; width: min(420px, calc(100vw - 24px)); }
}
</style>
