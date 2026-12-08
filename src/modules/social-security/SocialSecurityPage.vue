<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useSocialSecurityStore } from './store/useSocialSecurityStore'
import { useUIStore } from '../../shared/store/useUIStore'
import { useBankStore } from '../../shared/store/useBankStore'
import { useStudentStore } from '../../shared/store/useStudentStore'
import { getPhoto, savePhoto } from './utils/photoStorage'
import { exportCardsExcel, exportCardsEmbeddedExcel, importCardsExcel } from './utils/cardExport'
import CardEditDialog from './components/CardEditDialog.vue'
import ImageEditorDialog from '../../shared/components/ImageEditorDialog.vue'
import ColumnFilter from '../../shared/components/common/ColumnFilter.vue'
import FrozenTh from '../../shared/components/common/FrozenTh.vue'
import { useFrozenColumns } from '../../shared/composables/useFrozenColumns'

const store = useSocialSecurityStore()
const ui = useUIStore()
const bankStore = useBankStore()
const studentStore = useStudentStore()

/** 表格冻结列：默认冻结到姓名列（序号/学生姓名，第 2 列） */
const headRow = ref<HTMLElement | null>(null)
const tableWrap = ref<HTMLElement | null>(null)
const fc = useFrozenColumns({ storageKey: 'fc_social_security', defaultCols: 2 })
fc.bind(headRow)

const editingIndex = ref(-1)
const editingCard = ref<SocialSecurityCard | null>(null)
const fileInput = ref<HTMLInputElement>()

type SocialSecurityCard = import('../../shared/types/common').SocialSecurityCard

/** 表头列筛选（Excel 风格）：字段 → 选中值列表（空数组 = 不过滤） */
const colFilters = ref<Record<string, string[]>>({})

/** 单元格原始值 */
function cellRaw(c: SocialSecurityCard, field: string): string {
  return String((c as unknown as Record<string, unknown>)[field] ?? '')
}

/**
 * 应用「除 excludeField 之外」的全部表头筛选项后的候选卡。
 * store.filteredCards 已包含页面搜索/状态筛选，这里只叠加列筛选。
 */
function baseCards(excludeField = ''): SocialSecurityCard[] {
  const activeFields = Object.keys(colFilters.value).filter(function(f) { return f !== excludeField && colFilterActive(f) })
  if (activeFields.length === 0) return store.filteredCards
  return store.filteredCards.filter(function(c) {
    return activeFields.every(function(f) { return passesColFilter(c, f) })
  })
}

/** 生成某列的全部不同值 + 该项在当前其他条件下的条数 */
function colValues(field: keyof SocialSecurityCard, fallback = '(空)'): { display: string; raw: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const c of baseCards(field as string)) {
    const raw = cellRaw(c, field as string)
    counts.set(raw, (counts.get(raw) || 0) + 1)
  }
  const seen = new Map<string, string>()
  for (const c of store.cards) {
    const raw = cellRaw(c, field as string)
    const display = raw.trim() === '' ? fallback : raw
    if (!seen.has(display)) seen.set(display, raw)
  }
  return Array.from(seen.entries()).sort(function(a, b) {
    if (a[1] === '' ) return 1
    if (b[1] === '') return -1
    return String(a[0]).localeCompare(String(b[0]), 'zh-Hans-CN')
  }).map(function(e) { return { display: e[0], raw: e[1], count: counts.get(e[1]) || 0 } })
}

/** 五个表头筛选列的选项（含条数），一次性计算并缓存 */
const filterOptions = computed(function() {
  return {
    gender: colValues('gender'),
    ethnicity: colValues('ethnicity'),
    gradeClass: colValues('gradeClass'),
    bank: colValues('bank'),
    bankBranch: colValues('bankBranch')
  }
})

function colFilterActive(field: string): boolean {
  const v = colFilters.value[field]
  return Array.isArray(v) && v.length > 0
}

function passesColFilter(c: SocialSecurityCard, field: string): boolean {
  const v = colFilters.value[field]
  if (!Array.isArray(v) || v.length === 0) return true
  const raw = String((c as unknown as Record<string, unknown>)[field] ?? '')
  return v.includes(raw) || (raw.trim() === '' && v.includes(''))
}

/** 展示列表 = store 搜索过滤结果 叠加 表头列筛选 */
const displayCards = computed(function() {
  return baseCards('')
})

const stats = computed(function() {
  return store.stats
})

// 照片缩略图缓存
const photoCache = ref<Record<number, string>>({})

onMounted(async function() {
  studentStore.init()  // 确保学生数据已加载（用于编辑对话框中自动填充）
  store.init()
  store.startAutoSave()
  window.addEventListener('keydown', onViewerKey)
  document.addEventListener('click', closeExportMenu)
  // 开户行索引（290KB）在后台加载，不阻塞表格与照片渲染；
  // 具体支行数据在用户搜索时才按分片拉取
  bankStore.loadBankIndex()
  await loadThumbnails()
})

onUnmounted(function() {
  store.stopAutoSave()
  window.removeEventListener('keydown', onViewerKey)
  document.removeEventListener('click', closeExportMenu)
})

async function loadThumbnails() {
  // 并行加载照片（IndexedDB 逐张读取改为并发，加快缩略图显示）
  const tasks = store.cards
    .filter(function(c) { return c['hasPhoto'] && !photoCache.value[c.seq] })
    .map(async function(c) {
      const photo = await getPhoto(c.seq)
      if (photo) photoCache.value[c.seq] = photo
    })
  await Promise.all(tasks)
}

function openAdd() {
  const card = store.addCard()
  editingCard.value = JSON.parse(JSON.stringify(card)) as SocialSecurityCard
  editingIndex.value = store.cards.length - 1
}

function openEdit(index: number) {
  store.selectCard(index)
  editingCard.value = JSON.parse(JSON.stringify(store.cards[index])) as SocialSecurityCard
  editingIndex.value = index
}

function onSaveCard(card: SocialSecurityCard) {
  store.updateCard(editingIndex.value, card)
  editingCard.value = null
  editingIndex.value = -1
  ui.showToast('社保卡信息已保存', 'success')
  // 更新照片缓存
  if (card['hasPhoto']) {
    getPhoto(card.seq).then(function(p) {
      if (p) photoCache.value[card.seq] = p
    })
  } else {
    delete photoCache.value[card.seq]
  }
}

function onDelete(index: number) {
  ui.showModal({
    title: '确认删除',
    body: '<p>确定要删除"' + (store.cards[index].studentName || ('序号' + store.cards[index].seq)) + '"的社保卡记录吗？</p>',
    footer: '<button class="btn btn-danger" onclick="document.dispatchEvent(new Event(\'confirm-delete-card\'))">确认删除</button><button class="btn" onclick="document.dispatchEvent(new Event(\'close-modal\'))">取消</button>'
  })
  document.addEventListener('confirm-delete-card', function() {
    ui.closeModal()
    store.deleteCard(index)
    ui.showToast('已删除', 'success')
  }, { once: true })
}

/** ===== 照片大图预览（双击缩略图打开，支持旋转 / 缩放 / 键盘） ===== */
const viewer = ref<{ seq: number; url: string; name: string; rotate: number; scale: number } | null>(null)

function openPhoto(seq: number) {
  const url = photoCache.value[seq]
  if (!url) return
  const card = store.cards.find(function(c) { return c.seq === seq })
  viewer.value = { seq: seq, url: url, name: (card && card.studentName) || ('序号' + seq), rotate: 0, scale: 1 }
}
function closeViewer() { viewer.value = null }
/** 触屏设备没有「双击」习惯，单击即打开预览（桌面仍保留双击） */
function onThumbClick(seq: number) {
  if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
    openPhoto(seq)
  }
}
function rotateViewer(delta: number) {
  if (viewer.value) viewer.value.rotate = viewer.value.rotate + delta
}
function zoomViewer(delta: number) {
  if (!viewer.value) return
  const next = Math.round((viewer.value.scale + delta) * 100) / 100
  viewer.value.scale = Math.min(4, Math.max(0.3, next))
}
function resetViewer() {
  if (viewer.value) { viewer.value.rotate = 0; viewer.value.scale = 1 }
}
function onViewerWheel(e: WheelEvent) {
  zoomViewer(e.deltaY > 0 ? -0.1 : 0.1)
}
function onViewerKey(e: KeyboardEvent) {
  if (!viewer.value) return
  if (editorVisible.value) return   // 编辑器打开时，Esc / 方向键交给编辑器处理
  if (e.key === 'Escape') { closeViewer(); return }
  if (e.key === 'ArrowLeft') { rotateViewer(-90); return }
  if (e.key === 'ArrowRight') { rotateViewer(90); return }
  if (e.key === '+' || e.key === '=') { zoomViewer(0.1); return }
  if (e.key === '-') { zoomViewer(-0.1) }
}
function downloadPhoto() {
  if (!viewer.value) return
  const a = document.createElement('a')
  a.href = viewer.value.url
  a.download = (viewer.value.name || '社保卡照片') + '.jpg'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

/** ===== 图片编辑（裁剪 / 旋转 / 压缩）：从大图预览或编辑弹窗进入 ===== */
const editorVisible = ref(false)
const editorSeq = ref(0)
const editorSrc = ref('')

function openPhotoEditor(seq: number) {
  const url = photoCache.value[seq]
  if (!url) return
  editorSeq.value = seq
  editorSrc.value = url
  editorVisible.value = true
}

async function onPhotoEdited(dataUrl: string) {
  const seq = editorSeq.value
  await savePhoto(seq, dataUrl)
  photoCache.value[seq] = dataUrl
  if (viewer.value) {
    viewer.value.url = dataUrl
    viewer.value.rotate = 0
    viewer.value.scale = 1
  }
  editorVisible.value = false
  ui.showToast('照片已更新（裁剪 / 旋转 / 压缩已生效）', 'success')
}

/** 旋转 90/270 度后宽高互换，按视口重新限制尺寸，避免旋转后超出屏幕被裁掉 */
const viewerImgStyle = computed(function() {
  if (!viewer.value) return {}
  const rot = ((viewer.value.rotate % 360) + 360) % 360
  const swap = rot === 90 || rot === 270
  // 预览层左右留 32px、上 56px、下 96px（与 .pv-stage 内边距对应）
  const availW = Math.max(240, window.innerWidth - 64)
  const availH = Math.max(240, window.innerHeight - 152)
  return {
    maxWidth: (swap ? availH : availW) + 'px',
    maxHeight: (swap ? availW : availH) + 'px',
    transform: 'rotate(' + viewer.value.rotate + 'deg) scale(' + viewer.value.scale + ')'
  }
})

/** ===== 导出：压缩包（表格+照片） / 单文件（照片嵌入单元格，WPS） ===== */
const exportMenuOpen = ref(false)
function closeExportMenu() { exportMenuOpen.value = false }
function toggleExportMenu() { exportMenuOpen.value = !exportMenuOpen.value }

async function onExportZip() {
  exportMenuOpen.value = false
  if (store.cards.length === 0) { ui.showToast('暂无数据可导出', 'error'); return }
  ui.showToast('正在导出压缩包（Excel + 照片文件夹）...', 'info')
  try {
    await exportCardsExcel(store.cards)
    ui.showToast('已导出 ' + store.cards.length + ' 条社保卡信息（Excel + 照片）', 'success')
  } catch (e) {
    ui.showToast('导出失败: ' + (e as Error).message, 'error')
  }
}

async function onExportEmbedded() {
  exportMenuOpen.value = false
  if (store.cards.length === 0) { ui.showToast('暂无数据可导出', 'error'); return }
  ui.showToast('正在生成嵌入照片的 Excel，请稍等...', 'info')
  try {
    const n = await exportCardsEmbeddedExcel(store.cards)
    ui.showToast('已导出 ' + store.cards.length + ' 条，' + n + ' 张照片已嵌入单元格（需用 WPS 打开）', 'success')
  } catch (e) {
    ui.showToast('导出失败: ' + (e as Error).message, 'error')
  }
}

function onImportClick() { fileInput.value?.click() }

async function onImportFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  ui.showToast('正在导入Excel（提取照片中）...', 'info')
  try {
    const cards = await importCardsExcel(file)
    if (cards.length === 0) { ui.showToast('未解析到有效数据', 'error'); return }
    store.setCards(cards)
    // 清空旧缓存并重新加载所有照片缩略图
    photoCache.value = {}
    await loadThumbnails()
    ui.showToast('已导入 ' + cards.length + ' 条社保卡信息（含照片）', 'success')
  } catch(err) {
    ui.showToast('导入失败: ' + (err as Error).message, 'error')
  }
  input.value = ''
}
</script>

<template>
  <div class="ss-page">
    <!-- 工具栏 -->
    <div class="toolbar">
      <input type="text" class="search-input" placeholder="搜索姓名/学籍号/银行（支持拼音首字母）..." v-model="store.searchQuery">
      <div class="spacer"></div>
      <button class="btn" @click="onImportClick">导入Excel</button>
      <div class="export-wrap">
        <button class="btn btn-success" @click.stop="toggleExportMenu">导出Excel ▾</button>
        <div class="export-menu" v-if="exportMenuOpen" @click.stop>
          <button class="export-item" @click="onExportZip">
            <strong>压缩包（Excel + 照片文件夹）</strong>
            <span>表格与照片分开存放，任何软件都能打开</span>
          </button>
          <button class="export-item" @click="onExportEmbedded">
            <strong>单文件（照片嵌入单元格）</strong>
            <span>WPS 专用：照片直接显示在单元格里，Excel 打开会显示 #NAME?</span>
          </button>
        </div>
      </div>
      <button class="btn btn-primary" @click="openAdd">新增</button>
      <input type="file" ref="fileInput" accept=".xlsx,.xls,.zip" @change="onImportFile" hidden>
    </div>

    <!-- 统计 -->
    <div class="stats-bar">
      <span>共 {{ stats.total }} 条</span>
      <span class="sep">|</span>
      <span>有照片 {{ stats.withPhoto }} 条</span>
      <span class="sep">|</span>
      <span>有银行 {{ stats.withBank }} 条</span>
      <span class="sep">|</span>
      <span>当前筛选 {{ displayCards.length }} 条</span>
    </div>

    <!-- 表格 -->
    <div class="table-wrap" v-if="store.filteredCards.length > 0" ref="tableWrap">      <table class="data-table">
        <thead>
          <tr ref="headRow">
            <FrozenTh :index="0" :frozen="fc.isFrozen(0)" :boundary="fc.isBoundary(0)" :styleObj="fc.colStyle(0)" @toggle="fc.toggle">序号</FrozenTh>
            <FrozenTh :index="1" :frozen="fc.isFrozen(1)" :boundary="fc.isBoundary(1)" :styleObj="fc.colStyle(1)" @toggle="fc.toggle">学生姓名</FrozenTh>
            <FrozenTh :index="2" :frozen="fc.isFrozen(2)" :boundary="fc.isBoundary(2)" :styleObj="fc.colStyle(2)" @toggle="fc.toggle">性别<ColumnFilter label="性别" :values="filterOptions.gender" v-model="colFilters['gender']" /></FrozenTh>
            <FrozenTh :index="3" :frozen="fc.isFrozen(3)" :boundary="fc.isBoundary(3)" :styleObj="fc.colStyle(3)" @toggle="fc.toggle">民族<ColumnFilter label="民族" :values="filterOptions.ethnicity" v-model="colFilters['ethnicity']" /></FrozenTh>
            <FrozenTh :index="4" :frozen="fc.isFrozen(4)" :boundary="fc.isBoundary(4)" :styleObj="fc.colStyle(4)" @toggle="fc.toggle">学籍号</FrozenTh>
            <FrozenTh :index="5" :frozen="fc.isFrozen(5)" :boundary="fc.isBoundary(5)" :styleObj="fc.colStyle(5)" @toggle="fc.toggle">年级班级<ColumnFilter label="年级班级" :values="filterOptions.gradeClass" v-model="colFilters['gradeClass']" /></FrozenTh>
            <FrozenTh :index="6" :frozen="fc.isFrozen(6)" :boundary="fc.isBoundary(6)" :styleObj="fc.colStyle(6)" @toggle="fc.toggle">照片</FrozenTh>
            <FrozenTh :index="7" :frozen="fc.isFrozen(7)" :boundary="fc.isBoundary(7)" :styleObj="fc.colStyle(7)" @toggle="fc.toggle">收款人账户</FrozenTh>
            <FrozenTh :index="8" :frozen="fc.isFrozen(8)" :boundary="fc.isBoundary(8)" :styleObj="fc.colStyle(8)" @toggle="fc.toggle">收款人银行<ColumnFilter label="收款人银行" :values="filterOptions.bank" v-model="colFilters['bank']" /></FrozenTh>
            <FrozenTh :index="9" :frozen="fc.isFrozen(9)" :boundary="fc.isBoundary(9)" :styleObj="fc.colStyle(9)" @toggle="fc.toggle">开户行名称<ColumnFilter label="开户行名称" :values="filterOptions.bankBranch" v-model="colFilters['bankBranch']" /></FrozenTh>
            <FrozenTh :index="10" :frozen="fc.isFrozen(10)" :boundary="fc.isBoundary(10)" :styleObj="fc.colStyle(10)" @toggle="fc.toggle">开户行行号</FrozenTh>
            <FrozenTh :index="11" :frozen="fc.isFrozen(11)" :boundary="fc.isBoundary(11)" :styleObj="fc.colStyle(11)" @toggle="fc.toggle">备注</FrozenTh>
            <FrozenTh :index="12" :frozen="fc.isFrozen(12)" :boundary="fc.isBoundary(12)" :styleObj="fc.colStyle(12)" @toggle="fc.toggle">操作</FrozenTh>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(c, i) in displayCards" :key="c.seq">
            <td :class="fc.colClass(0)" :style="fc.colStyle(0)">{{ c.seq }}</td>
            <td :class="fc.colClass(1)" :style="fc.colStyle(1)" class="name-cell">{{ c.studentName }}</td>
            <td :class="fc.colClass(2)" :style="fc.colStyle(2)">{{ c.gender }}</td>
            <td :class="fc.colClass(3)" :style="fc.colStyle(3)">{{ c.ethnicity }}</td>
            <td :class="fc.colClass(4)" :style="fc.colStyle(4)" class="id-cell">{{ c.idNumber }}</td>
            <td :class="fc.colClass(5)" :style="fc.colStyle(5)">{{ c.gradeClass }}</td>
            <td :class="fc.colClass(6)" :style="fc.colStyle(6)">
              <div class="photo-thumb" v-if="photoCache[c.seq]" @dblclick="openPhoto(c.seq)" @click="onThumbClick(c.seq)" title="双击查看大图">
                <img :src="photoCache[c.seq]" alt="照片">
              </div>
              <span v-else class="no-photo">无</span>
            </td>
            <td :class="fc.colClass(7)" :style="fc.colStyle(7)" class="account-cell">{{ c.account }}</td>
            <td :class="fc.colClass(8)" :style="fc.colStyle(8)">{{ c.bank }}</td>
            <td :class="fc.colClass(9)" :style="fc.colStyle(9)" class="branch-cell">{{ c.bankBranch }}</td>
            <td :class="fc.colClass(10)" :style="fc.colStyle(10)" class="num-cell">{{ c.bankCode }}</td>
            <td :class="fc.colClass(11)" :style="fc.colStyle(11)" class="remark-cell" :title="c.remark">{{ c.remark }}</td>
            <td :class="fc.colClass(12)" :style="fc.colStyle(12)">
              <button class="btn btn-sm" @click="openEdit(store.cards.indexOf(c))">编辑</button>
              <button class="btn btn-sm btn-danger" @click="onDelete(store.cards.indexOf(c))">删除</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 空状态 -->
    <div class="empty-state" v-else>
      <div class="icon">💳</div>
      <h3>暂无社保卡信息</h3>
      <p>点击"新增"添加记录，或"导入Excel"批量导入</p>
    </div>

    <!-- 编辑对话框 -->
    <CardEditDialog
      v-if="editingCard"
      :card="editingCard"
      :visible="true"
      @close="editingCard = null"
      @save="onSaveCard"
    />

    <!-- 照片大图预览：双击缩略图打开 -->
    <Teleport to="body">
      <div v-if="viewer" class="pv-overlay" @click.self="closeViewer" @wheel.prevent="onViewerWheel">
        <div class="pv-title">{{ viewer.name }}</div>
        <div class="pv-stage">
          <img
            :src="viewer.url"
            :alt="viewer.name"
            :style="viewerImgStyle"
            @dblclick="resetViewer"
          >
        </div>
        <div class="pv-bar" @click.stop>
          <button class="btn btn-sm" @click="rotateViewer(-90)">↺ 逆时针</button>
          <button class="btn btn-sm" @click="rotateViewer(90)">↻ 顺时针</button>
          <button class="btn btn-sm" @click="zoomViewer(0.1)">放大</button>
          <button class="btn btn-sm" @click="zoomViewer(-0.1)">缩小</button>
          <button class="btn btn-sm" @click="resetViewer">复位</button>
          <button class="btn btn-sm" @click="openPhotoEditor(viewer.seq)">✂ 编辑</button>
          <button class="btn btn-sm" @click="downloadPhoto">下载</button>
          <button class="btn btn-sm btn-primary" @click="closeViewer">关闭</button>
        </div>
        <div class="pv-hint">滚轮缩放 · 双击图片复位 · ← → 旋转 · Esc 关闭 · 「编辑」可裁剪 / 旋转 / 压缩后保存</div>
      </div>
    </Teleport>

    <!-- 图片编辑：裁剪 / 旋转 / 压缩（公共组件） -->
    <ImageEditorDialog
      :visible="editorVisible"
      :src="editorSrc"
      mode="photo"
      title="编辑社保卡照片"
      @close="editorVisible = false"
      @confirm="onPhotoEdited"
    />
  </div>
</template>

<style scoped>
.ss-page { display: flex; flex-direction: column; height: 100%; padding: 16px; }
.toolbar { display: flex; gap: 10px; margin-bottom: 12px; align-items: center; flex-wrap: wrap; }
.search-input { padding: 7px 12px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; min-width: 220px; }
.spacer { flex: 1; }
.stats-bar { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--gray-500); margin-bottom: 12px; padding: 8px 12px; background: var(--bg-card); border-radius: 6px; }
.sep { color: var(--gray-300); }
.table-wrap { flex: 1; overflow: auto; background: var(--bg-card); border-radius: 8px; border: 1px solid var(--gray-200); }
.data-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; }
thead th { background: var(--gray-50); padding: 10px 8px; text-align: left; font-weight: 600; color: var(--gray-600); border-bottom: 2px solid var(--gray-200); white-space: nowrap; position: sticky; top: 0; z-index: 1; }
tbody td { padding: 8px; border-bottom: 1px solid var(--gray-100); }
tbody tr:hover { background: var(--gray-50); }
.name-cell { font-weight: 600; white-space: nowrap;}
.id-cell, .num-cell { font-family: monospace; font-size: 12px; }
.account-cell { font-family: monospace; font-size: 12px; }
.branch-cell { max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.photo-thumb { width: 40px; height: 40px; border-radius: 4px; overflow: hidden; }
.photo-thumb img { width: 100%; height: 100%; object-fit: cover; }
.no-photo { color: var(--gray-300); font-size: 12px; }
.empty-state { text-align: center; padding: 60px 20px; color: var(--gray-400); flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.empty-state .icon { font-size: 48px; margin-bottom: 16px; }
.empty-state h3 { font-size: 16px; margin-bottom: 8px; color: var(--gray-500); }
.btn-sm { padding: 4px 10px; font-size: 12px; margin-right: 4px; }

/* 备注列：内容过长时省略显示，避免撑宽表格（悬停看全文） */
.remark-cell { max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: default; }

/* 导出方式下拉菜单 */
.export-wrap { position: relative; flex: 0 0 auto; }
.export-menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 60; width: 330px; padding: 6px;
  background: var(--bg-card); border: 1px solid var(--gray-200); border-radius: 8px; box-shadow: 0 12px 30px rgba(0,0,0,.16); }
.export-item { display: flex; flex-direction: column; gap: 3px; width: 100%; padding: 9px 10px; text-align: left;
  background: none; border: none; border-radius: 6px; cursor: pointer; }
.export-item:hover { background: var(--gray-50); }
.export-item strong { font-size: 13px; color: var(--gray-700); }
.export-item span { font-size: 11px; line-height: 1.6; color: var(--gray-400); }

/* 照片大图预览（Teleport 到 body） */
.pv-overlay { position: fixed; inset: 0; z-index: 9500; display: flex; align-items: center; justify-content: center;
  background: rgba(0,0,0,.93); overflow: hidden; }
.pv-stage { display: flex; align-items: center; justify-content: center; padding: 56px 32px 96px; max-width: 100%; max-height: 100%; }
.pv-stage img { max-width: 100%; max-height: 100%; background: #fff; box-shadow: 0 10px 34px rgba(0,0,0,.55);
  transition: transform .16s ease; will-change: transform; }
.pv-title { position: absolute; top: 18px; left: 50%; transform: translateX(-50%); font-size: 14px; color: #f3f4f6; }
.pv-hint { position: absolute; top: 44px; left: 50%; transform: translateX(-50%); font-size: 12px; color: #9ca3af; }
.pv-bar { position: absolute; bottom: 22px; left: 50%; transform: translateX(-50%); display: flex; gap: 6px; flex-wrap: wrap;
  justify-content: center; max-width: 94vw; padding: 8px 10px; border-radius: 10px;
  background: rgba(255,255,255,.96); box-shadow: 0 8px 24px rgba(0,0,0,.4); }
.pv-bar .btn-sm { margin-right: 0; }

/* 移动端：搜索独占一行，导入/导出/新增 三个按钮一行三等分，不再逐行堆叠 */
@media (max-width: 720px) {
  .ss-page { padding: 10px; }
  .toolbar { gap: 6px; }
  .search-input { flex: 1 1 100%; width: 100%; min-width: 0; font-size: 13px; }
  .spacer { display: none; }
  .toolbar .btn { flex: 1 1 0; min-width: 0; justify-content: center; padding: 7px 4px; font-size: 12px; }
  .export-wrap { flex: 1 1 0; min-width: 0; }
  .export-wrap > .btn { width: 100%; }
  .export-menu { width: min(330px, 88vw); }
  .remark-cell { max-width: 150px; }
  /* 手机上不需要键盘快捷键提示 */
  .pv-hint { display: none; }
  .photo-thumb { cursor: pointer; }
  .stats-bar { flex-wrap: wrap; gap: 4px 6px; font-size: 12px; padding: 6px 10px; }
}
</style>
