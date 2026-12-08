<script setup lang="ts">
/**
 * 公共图片编辑弹窗（2026-12-08 新增，2026-12-08 扩充）
 *
 * 解决的问题：
 *  1. 社保卡照片常被竖着拍、拍进大片桌面、拍歪几度 —— 需要在保存前「摆正 + 裁到卡面」；
 *  2. 手机拍的照片偏暗/发灰，卡号看不清 —— 需要亮度、对比度、锐度层面的补救（去色可突出文字）；
 *  3. 原图动辄 3~8MB，实际只需要看清卡面 —— 压缩档位与实时体积一起展示，避免反复重传。
 *
 * 能力：
 *  - 旋转：左/右 90°、-15°~15° 微调摆正（旋转后自动扩画布，不裁掉四角）
 *  - 翻转：水平 / 垂直
 *  - 裁剪：自由框选，或按「银行卡 85.6×54 / 1:1 / 4:3」锁定比例
 *  - 画面：亮度、对比度、饱和度、黑白，另带「增强」一键预设
 *  - 压缩：标准/高清/省空间/原尺寸 + 画质滑杆，实时显示输出尺寸与体积
 *
 * 设计取舍：
 *  - 几何变换始终以「原图 + 累计参数」重绘，不在上一次结果上叠加，避免多次重编码掉画质；
 *  - 亮度等调整只在预览用 CSS filter 呈现，导出时在 canvas 像素上重算（兼容旧 WebView）；
 *  - 裁剪 + 缩放 + 调色 + 编码一次完成，不产生中间大图。
 *
 * 复用：社保卡列表大图预览、编辑弹窗共用；奖状底图等场景传 mode="award"。
 */
import { ref, computed, watch, onUnmounted } from 'vue'
import {
  loadImageSize, transformImage, cropToDataUrl, dataUrlBytes, formatBytes, displayScale,
  DEFAULT_ADJUST
} from '../utils/imageCompress'
import type { ImageAdjust, CropRect } from '../utils/imageCompress'

const props = defineProps<{
  visible: boolean
  src: string
  title?: string
  /** photo=社保卡照片（JPEG）；award=奖状底图（WebP，仅屏幕预览） */
  mode?: 'photo' | 'award'
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'confirm', dataUrl: string): void
}>()

interface Preset { label: string; edge: number; quality: number; hint: string }

const PRESETS: Record<'photo' | 'award', Preset[]> = {
  photo: [
    { label: '标准', edge: 1000, quality: 0.82, hint: '表格缩略图清晰，单张约 120–180KB' },
    { label: '高清', edge: 1400, quality: 0.85, hint: '放大看卡面细节更清楚，单张约 250–350KB' },
    { label: '省空间', edge: 800, quality: 0.78, hint: '只用于小尺寸展示，单张约 80–120KB' },
    { label: '原尺寸', edge: 0, quality: 0.92, hint: '保持像素不变，只重编码压体积' }
  ],
  award: [
    { label: '标准', edge: 2000, quality: 0.85, hint: '屏幕 2 倍清晰度，单张约 250–350KB' },
    { label: '高清', edge: 2400, quality: 0.9, hint: '大屏投影也够，单张约 400–600KB' },
    { label: '省空间', edge: 1400, quality: 0.8, hint: '老机器/低配平板用，单张约 150–220KB' },
    { label: '原尺寸', edge: 0, quality: 0.92, hint: '保持像素不变，只重编码压体积' }
  ]
}

/** 裁剪比例：银行卡标准尺寸 85.60 × 53.98 mm */
const RATIOS: { key: string; label: string; value: number }[] = [
  { key: 'free', label: '自由', value: 0 },
  { key: 'card', label: '银行卡 1.59', value: 85.6 / 53.98 },
  { key: '1:1', label: '1:1', value: 1 },
  { key: '4:3', label: '4:3', value: 4 / 3 }
]

const MODE = computed(function() { return props.mode === 'award' ? 'award' : 'photo' })
const MIME = computed(function(): 'image/webp' | 'image/jpeg' {
  return MODE.value === 'photo' ? 'image/jpeg' : 'image/webp'
})

const rotate90 = ref(0)
const fineAngle = ref(0)
const flipH = ref(false)
const flipV = ref(false)

const workUrl = ref('')
const workW = ref(0)
const workH = ref(0)
const srcBytes = ref(0)
const crop = ref<CropRect>({ x: 0, y: 0, w: 1, h: 1 })
const ratioKey = ref('free')
const ratioValue = computed(function() {
  const r = RATIOS.find(function(x) { return x.key === ratioKey.value })
  return r ? r.value : 0
})

const adjust = ref<ImageAdjust>(Object.assign({}, DEFAULT_ADJUST))

const maxEdge = ref(1000)
const quality = ref(0.82)
const presetIdx = ref(0)

const outUrl = ref('')
const outW = ref(0)
const outH = ref(0)
const outBytes = ref(0)
const busy = ref(false)
const errorMsg = ref('')

const stageRef = ref<HTMLElement | null>(null)

let previewSeq = 0
let previewTimer: ReturnType<typeof setTimeout> | null = null
let buildSeq = 0
let buildTimer: ReturnType<typeof setTimeout> | null = null

function presetList(): Preset[] { return PRESETS[MODE.value] }

async function init() {
  if (!props.src) return
  errorMsg.value = ''
  outUrl.value = ''
  rotate90.value = 0
  fineAngle.value = 0
  flipH.value = false
  flipV.value = false
  crop.value = { x: 0, y: 0, w: 1, h: 1 }
  ratioKey.value = 'free'
  adjust.value = Object.assign({}, DEFAULT_ADJUST)
  presetIdx.value = 0
  busy.value = true
  try {
    const s = await loadImageSize(props.src)
    srcBytes.value = dataUrlBytes(props.src)
    workUrl.value = props.src
    workW.value = s.width
    workH.value = s.height
    const list = presetList()
    const std = list[0]
    const longEdge = Math.max(s.width, s.height)
    maxEdge.value = longEdge > 0 && longEdge < std.edge ? longEdge : std.edge
    quality.value = std.quality
    schedulePreview(0)
  } catch (err) {
    errorMsg.value = (err as Error).message || '图片读取失败'
    busy.value = false
  }
}

/** 几何参数变化后重绘工作图（原图 + 全部参数），并保持裁剪框的有效性 */
function scheduleBuild(delay: number, keepCrop: boolean) {
  if (buildTimer) clearTimeout(buildTimer)
  buildTimer = setTimeout(function() { void buildWorking(keepCrop) }, delay)
}

async function buildWorking(keepCrop: boolean) {
  buildTimer = null
  if (!props.src) return
  const my = ++buildSeq
  busy.value = true
  try {
    const r = await transformImage(props.src, {
      rotate90: rotate90.value,
      angle: fineAngle.value,
      flipH: flipH.value,
      flipV: flipV.value,
      mime: MODE.value === 'award' ? 'image/png' : 'image/jpeg'
    })
    if (my !== buildSeq) return
    workUrl.value = r.dataUrl
    workW.value = r.width
    workH.value = r.height
    if (!keepCrop) applyRatio(true)
    schedulePreview(0)
  } catch (err) {
    if (my === buildSeq) {
      errorMsg.value = (err as Error).message || '图片处理失败'
      busy.value = false
    }
  }
}

/** 按当前比例把裁剪框放到画面正中（ratio=0 时铺满） */
function applyRatio(center: boolean) {
  const r = ratioValue.value
  if (!r || !workW.value || !workH.value) {
    crop.value = { x: 0, y: 0, w: 1, h: 1 }
    return
  }
  let w = 1
  let h = 1
  if (workW.value / workH.value > r) {
    w = (r * workH.value) / workW.value
  } else {
    h = workW.value / (r * workH.value)
  }
  crop.value = center
    ? { x: (1 - w) / 2, y: (1 - h) / 2, w: w, h: h }
    : Object.assign({}, crop.value, { w: w, h: h, x: Math.min(crop.value.x, 1 - w), y: Math.min(crop.value.y, 1 - h) })
}

function setRatio(key: string) {
  ratioKey.value = key
  applyRatio(true)
  schedulePreview(0)
}

function rotateBy(delta: number) {
  const d = ((delta % 360) + 360) % 360
  rotate90.value = (rotate90.value + d) % 360
  // 裁剪框跟着图片一起转，用户已框好的区域不丢
  if (d === 90) {
    const c = crop.value
    crop.value = { x: 1 - (c.y + c.h), y: c.x, w: c.h, h: c.w }
  } else if (d === 270) {
    const c = crop.value
    crop.value = { x: c.y, y: 1 - (c.x + c.w), w: c.h, h: c.w }
  } else if (d === 180) {
    const c = crop.value
    crop.value = { x: 1 - (c.x + c.w), y: 1 - (c.y + c.h), w: c.w, h: c.h }
  }
  scheduleBuild(0, true)
}

function toggleFlipH() {
  flipH.value = !flipH.value
  crop.value = Object.assign({}, crop.value, { x: 1 - crop.value.x - crop.value.w })
  scheduleBuild(0, true)
}

function toggleFlipV() {
  flipV.value = !flipV.value
  crop.value = Object.assign({}, crop.value, { y: 1 - crop.value.y - crop.value.h })
  scheduleBuild(0, true)
}

function onAngleInput(e: Event) {
  fineAngle.value = Number((e.target as HTMLInputElement).value)
  scheduleBuild(260, false)
}

function straighten() {
  fineAngle.value = 0
  scheduleBuild(0, false)
}

/** 画面调整 */
function setFilterPreset(kind: 'none' | 'boost' | 'mono') {
  if (kind === 'none') adjust.value = Object.assign({}, DEFAULT_ADJUST)
  if (kind === 'boost') adjust.value = { brightness: 1.03, contrast: 1.12, saturation: 1.12, grayscale: 0 }
  if (kind === 'mono') adjust.value = { brightness: 1.02, contrast: 1.08, saturation: 1, grayscale: 1 }
  schedulePreview(0)
}

function onAdjustInput(field: 'brightness' | 'contrast' | 'saturation', e: Event) {
  adjust.value = Object.assign({}, adjust.value, { [field]: Number((e.target as HTMLInputElement).value) })
  schedulePreview(150)
}

function applyPreset(i: number) {
  const p = presetList()[i]
  if (!p) return
  presetIdx.value = i
  maxEdge.value = p.edge > 0 ? p.edge : Math.max(workW.value, workH.value)
  quality.value = p.quality
  schedulePreview(0)
}

function onQualityInput(e: Event) {
  quality.value = Number((e.target as HTMLInputElement).value)
  presetIdx.value = -1
  schedulePreview(220)
}

function schedulePreview(delay: number) {
  if (previewTimer) clearTimeout(previewTimer)
  previewTimer = setTimeout(function() { void renderPreview() }, delay)
}

async function renderPreview() {
  previewTimer = null
  if (!workUrl.value) return
  const my = ++previewSeq
  busy.value = true
  errorMsg.value = ''
  try {
    const e = maxEdge.value > 0 ? maxEdge.value : Math.max(workW.value, workH.value)
    const r = await cropToDataUrl(workUrl.value, crop.value, e, MIME.value, quality.value, adjust.value)
    if (my !== previewSeq) return
    outUrl.value = r.dataUrl
    outW.value = r.width
    outH.value = r.height
    outBytes.value = r.bytes
  } catch (err) {
    if (my === previewSeq) errorMsg.value = (err as Error).message || '处理失败'
  } finally {
    if (my === previewSeq) busy.value = false
  }
}

/** ===== 裁剪框拖拽（新建 / 移动 / 四角缩放，支持比例锁） ===== */
interface DragState { mode: 'new' | 'move' | 'nw' | 'ne' | 'sw' | 'se'; startX: number; startY: number; base: CropRect }
let drag: DragState | null = null

const MIN = 0.04

function clamp(v: number, lo: number, hi: number): number { return Math.min(hi, Math.max(lo, v)) }

function normPoint(e: PointerEvent): { x: number; y: number } {
  const el = stageRef.value
  if (!el) return { x: 0, y: 0 }
  const r = el.getBoundingClientRect()
  return {
    x: clamp((e.clientX - r.left) / r.width, 0, 1),
    y: clamp((e.clientY - r.top) / r.height, 0, 1)
  }
}

function beginDrag(e: PointerEvent, mode: DragState['mode']) {
  e.preventDefault()
  e.stopPropagation()
  const p = normPoint(e)
  drag = { mode: mode, startX: p.x, startY: p.y, base: Object.assign({}, crop.value) }
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', endDrag)
  window.addEventListener('pointercancel', endDrag)
}

function onStageDown(e: PointerEvent) { beginDrag(e, 'new') }
function onMoveDown(e: PointerEvent) {
  // 初始为“整图”框：此时拖动应当直接画新框，否则整屏都是框、无法框选
  const c = crop.value
  if (c.w >= 0.999 && c.h >= 0.999) { beginDrag(e, 'new'); return }
  beginDrag(e, 'move')
}
function onHandleDown(e: PointerEvent, h: 'nw' | 'ne' | 'sw' | 'se') { beginDrag(e, h) }

/** 比例锁：按宽算高（hNorm = wNorm × workW / (ratio × workH)） */
function ratioK(): number {
  const r = ratioValue.value
  if (!r || !workW.value || !workH.value) return 0
  return workW.value / (r * workH.value)
}

function onPointerMove(e: PointerEvent) {
  if (!drag) return
  const p = normPoint(e)
  if (drag.mode === 'new') {
    const x = Math.min(drag.startX, p.x)
    const y = Math.min(drag.startY, p.y)
    let w = Math.max(MIN, Math.abs(p.x - drag.startX))
    let h = Math.max(MIN, Math.abs(p.y - drag.startY))
    w = Math.min(w, 1 - x)
    h = Math.min(h, 1 - y)
    const k = ratioK()
    if (k > 0) {
      // 以较紧的一边为准，保证框不越界
      if (w * k > h) w = h / k
      else h = w * k
      w = Math.min(w, 1 - x)
      h = Math.min(h, 1 - y)
    }
    crop.value = { x: x, y: y, w: w, h: h }
    return
  }
  if (drag.mode === 'move') {
    const dx = p.x - drag.startX
    const dy = p.y - drag.startY
    crop.value = {
      x: clamp(drag.base.x + dx, 0, 1 - drag.base.w),
      y: clamp(drag.base.y + dy, 0, 1 - drag.base.h),
      w: drag.base.w,
      h: drag.base.h
    }
    return
  }
  const b = drag.base
  let l = b.x
  let t = b.y
  let r = b.x + b.w
  let bt = b.y + b.h
  if (drag.mode === 'nw' || drag.mode === 'sw') l = clamp(p.x, 0, r - MIN)
  if (drag.mode === 'ne' || drag.mode === 'se') r = clamp(p.x, l + MIN, 1)
  if (drag.mode === 'nw' || drag.mode === 'ne') t = clamp(p.y, 0, bt - MIN)
  if (drag.mode === 'sw' || drag.mode === 'se') bt = clamp(p.y, t + MIN, 1)

  const k = ratioK()
  if (k > 0) {
    let w = r - l
    let h = w * k
    const maxH = (drag.mode === 'nw' || drag.mode === 'ne') ? bt : 1 - t
    const maxW = (drag.mode === 'nw' || drag.mode === 'sw') ? r : 1 - l
    if (h > maxH) { h = maxH; w = h / k }
    if (w > maxW) { w = maxW; h = w / k }
    if (drag.mode === 'nw' || drag.mode === 'sw') l = r - w
    if (drag.mode === 'nw' || drag.mode === 'ne') t = bt - h
    r = l + w
    bt = t + h
  }
  crop.value = { x: l, y: t, w: r - l, h: bt - t }
}

function endDrag() {
  if (!drag) return
  drag = null
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', endDrag)
  window.removeEventListener('pointercancel', endDrag)
  schedulePreview(160)
}

const cropStyle = computed(function() {
  const c = crop.value
  return {
    left: (c.x * 100) + '%',
    top: (c.y * 100) + '%',
    width: (c.w * 100) + '%',
    height: (c.h * 100) + '%'
  }
})

const previewFilter = computed(function() {
  const a = adjust.value
  return 'brightness(' + a.brightness + ') contrast(' + a.contrast + ') saturate(' + a.saturation + ') grayscale(' + a.grayscale + ')'
})

function resetCrop() {
  applyRatio(true)
  schedulePreview(0)
}

function resetAll() {
  void init()
}

const cropPixels = computed(function() {
  return {
    w: Math.max(1, Math.round(workW.value * crop.value.w)),
    h: Math.max(1, Math.round(workH.value * crop.value.h))
  }
})

const hintText = computed(function() {
  const p = presetList()[presetIdx.value]
  if (!p) return '拖动画质滑杆微调，或点上方档位一键压缩'
  const long = Math.max(workW.value, workH.value)
  if (p.edge > 0 && long > 0 && long < p.edge) return '原图仅 ' + long + 'px，按原尺寸重编码，不放大'
  return p.hint
})

function ratioText(): string {
  if (srcBytes.value <= 0 || outBytes.value <= 0) return ''
  const pct = Math.round((1 - outBytes.value / srcBytes.value) * 100)
  return pct > 0 ? '体积减少 ' + pct + '%' : (pct < 0 ? '体积增加 ' + (-pct) + '%' : '体积持平')
}

function onConfirm() {
  if (!outUrl.value || busy.value) return
  emit('confirm', outUrl.value)
}

function onKey(e: KeyboardEvent) {
  if (!props.visible) return
  if (e.key === 'Escape') { e.stopPropagation(); emit('close') }
}

onUnmounted(function() {
  window.removeEventListener('keydown', onKey, true)
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', endDrag)
  window.removeEventListener('pointercancel', endDrag)
  if (previewTimer) clearTimeout(previewTimer)
  if (buildTimer) clearTimeout(buildTimer)
})

watch(function() { return props.visible }, function(v) {
  if (v) {
    window.addEventListener('keydown', onKey, true)
    void init()
  } else {
    window.removeEventListener('keydown', onKey, true)
    endDrag()
  }
}, { immediate: true })

watch(function() { return props.src }, function() {
  if (props.visible) void init()
})
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" class="ie-overlay" @click.self="emit('close')">
      <div class="ie-dialog">
        <div class="ie-header">
          <h3>{{ title || (mode === 'photo' ? '编辑照片' : '编辑底图') }}</h3>
          <button class="ie-close" @click="emit('close')">×</button>
        </div>

        <div class="ie-body">
          <!-- 画布 -->
          <div class="ie-stage-wrap">
            <div class="ie-stage" ref="stageRef" @pointerdown="onStageDown">
              <img :src="workUrl" alt="编辑中" draggable="false" :style="{ filter: previewFilter }">
              <div class="ie-crop" :style="cropStyle" @pointerdown.stop="onMoveDown">
                <span class="ie-grid"></span>
                <span class="ie-handle nw" @pointerdown.stop="onHandleDown($event, 'nw')"></span>
                <span class="ie-handle ne" @pointerdown.stop="onHandleDown($event, 'ne')"></span>
                <span class="ie-handle sw" @pointerdown.stop="onHandleDown($event, 'sw')"></span>
                <span class="ie-handle se" @pointerdown.stop="onHandleDown($event, 'se')"></span>
              </div>
            </div>
            <div class="ie-stage-tip">在图上拖动框选保留区域；拖动框内可整体移动，拖四角可缩放</div>
          </div>

          <!-- 工具面板 -->
          <div class="ie-tools">
            <section class="ie-sec">
              <div class="ie-sec-title">旋转与翻转</div>
              <div class="ie-btn-row">
                <button class="ie-btn" @click="rotateBy(-90)">↺ 左转</button>
                <button class="ie-btn" @click="rotateBy(90)">↻ 右转</button>
                <button class="ie-btn" :class="{ on: flipH }" @click="toggleFlipH">⇋ 水平翻转</button>
                <button class="ie-btn" :class="{ on: flipV }" @click="toggleFlipV">⇵ 垂直翻转</button>
              </div>
              <div class="ie-row">
                <label>摆正</label>
                <input type="range" min="-15" max="15" step="0.5" :value="fineAngle" @input="onAngleInput">
                <span class="ie-val">{{ fineAngle > 0 ? '+' : '' }}{{ fineAngle }}°</span>
              </div>
              <button class="ie-link" @click="straighten">角度归零</button>
            </section>

            <section class="ie-sec">
              <div class="ie-sec-title">裁剪比例</div>
              <div class="ie-chips">
                <button
                  v-for="r in RATIOS"
                  :key="r.key"
                  class="ie-chip"
                  :class="{ active: ratioKey === r.key }"
                  @click="setRatio(r.key)"
                >{{ r.label }}</button>
                <button class="ie-link" @click="resetCrop">重置裁剪</button>
              </div>
            </section>

            <section class="ie-sec">
              <div class="ie-sec-title">画面调整</div>
              <div class="ie-chips">
                <button class="ie-chip" @click="setFilterPreset('none')">原图</button>
                <button class="ie-chip" @click="setFilterPreset('boost')">增强</button>
                <button class="ie-chip" @click="setFilterPreset('mono')">黑白</button>
              </div>
              <div class="ie-row">
                <label>亮度</label>
                <input type="range" min="0.6" max="1.5" step="0.01" :value="adjust.brightness" @input="onAdjustInput('brightness', $event)">
                <span class="ie-val">{{ Math.round(adjust.brightness * 100) }}%</span>
              </div>
              <div class="ie-row">
                <label>对比度</label>
                <input type="range" min="0.7" max="1.5" step="0.01" :value="adjust.contrast" @input="onAdjustInput('contrast', $event)">
                <span class="ie-val">{{ Math.round(adjust.contrast * 100) }}%</span>
              </div>
              <div class="ie-row">
                <label>饱和度</label>
                <input type="range" min="0" max="1.6" step="0.01" :value="adjust.saturation" @input="onAdjustInput('saturation', $event)">
                <span class="ie-val">{{ Math.round(adjust.saturation * 100) }}%</span>
              </div>
            </section>

            <section class="ie-sec">
              <div class="ie-sec-title">压缩</div>
              <div class="ie-chips">
                <button
                  v-for="(p, i) in presetList()"
                  :key="p.label"
                  class="ie-chip"
                  :class="{ active: presetIdx === i }"
                  @click="applyPreset(i)"
                >{{ p.label }}</button>
              </div>
              <div class="ie-row">
                <label>画质</label>
                <input type="range" min="0.5" max="0.95" step="0.01" :value="quality" @input="onQualityInput">
                <span class="ie-val">{{ Math.round(quality * 100) }}%</span>
              </div>
              <p class="ie-hint">{{ hintText }}</p>
            </section>

            <div class="ie-summary">
              <span class="ie-out" v-if="outW > 0">
                输出 <b>{{ outW }} × {{ outH }}</b> · <b>{{ formatBytes(outBytes) }}</b>
                <template v-if="ratioText()"> · {{ ratioText() }}</template>
              </span>
              <span class="ie-note">裁剪 {{ cropPixels.w }} × {{ cropPixels.h }}，原图 {{ workW }} × {{ workH }}</span>
              <span v-if="mode === 'award' && outW > 0" class="ie-note">
                屏幕显示倍率约 {{ displayScale(Math.max(outW, outH)).toFixed(2) }}×（底图仅预览，打印不输出）
              </span>
              <span v-if="busy" class="ie-busy">处理中…</span>
            </div>
            <div v-if="errorMsg" class="ie-error">{{ errorMsg }}</div>
            <button class="ie-link ie-reset" @click="resetAll">全部重置</button>
          </div>
        </div>

        <div class="ie-footer">
          <button class="ie-cancel" @click="emit('close')">取消</button>
          <button class="ie-save" :disabled="!outUrl || busy" @click="onConfirm">应用修改</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.ie-overlay {
  position: fixed; inset: 0; z-index: 9600; background: rgba(0,0,0,.6);
  display: flex; align-items: center; justify-content: center; padding: 16px;
}
.ie-dialog {
  width: 980px; max-width: 100%; max-height: 94vh; display: flex; flex-direction: column;
  background: var(--bg-card); border-radius: 12px; overflow: hidden; box-shadow: 0 24px 60px rgba(0,0,0,.4);
}
.ie-header { display: flex; align-items: center; justify-content: space-between; padding: 13px 18px; border-bottom: 1px solid var(--gray-200); flex: 0 0 auto; }
.ie-header h3 { font-size: 16px; margin: 0; }
.ie-close { border: none; background: none; font-size: 24px; line-height: 1; color: var(--gray-400); cursor: pointer; }
.ie-body {
  padding: 14px 18px; overflow: hidden; flex: 1 1 auto; min-height: 0;
  display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 16px;
}
.ie-stage-wrap { display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 8px; min-width: 0; overflow: auto; }
.ie-stage {
  position: relative; display: inline-block; max-width: 100%; line-height: 0;
  background: #111; border-radius: 8px; overflow: hidden; touch-action: none; cursor: crosshair;
  user-select: none;
}
.ie-stage img { display: block; max-width: 100%; max-height: 58vh; -webkit-user-drag: none; }
.ie-crop {
  position: absolute; box-sizing: border-box; border: 2px solid #fff;
  box-shadow: 0 0 0 9999px rgba(0,0,0,.5); cursor: move; touch-action: none;
}
.ie-grid {
  position: absolute; inset: 0;
  background-image:
    linear-gradient(to right, rgba(255,255,255,.35) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(255,255,255,.35) 1px, transparent 1px);
  background-size: 33.33% 33.33%;
  pointer-events: none;
}
.ie-handle {
  position: absolute; width: 14px; height: 14px; background: #fff; border: 2px solid var(--primary);
  border-radius: 50%; box-shadow: 0 1px 4px rgba(0,0,0,.4);
}
.ie-handle.nw { left: -8px; top: -8px; cursor: nwse-resize; }
.ie-handle.ne { right: -8px; top: -8px; cursor: nesw-resize; }
.ie-handle.sw { left: -8px; bottom: -8px; cursor: nesw-resize; }
.ie-handle.se { right: -8px; bottom: -8px; cursor: nwse-resize; }
.ie-stage-tip { font-size: 12px; color: var(--gray-400); text-align: center; }

.ie-tools { overflow-y: auto; min-height: 0; padding-right: 4px; display: flex; flex-direction: column; gap: 12px; }
.ie-sec { display: flex; flex-direction: column; gap: 7px; }
.ie-sec-title { font-size: 12px; font-weight: 600; color: var(--gray-500); letter-spacing: .02em; }
.ie-btn-row { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.ie-btn {
  padding: 5px 8px; font-size: 12px; border: 1px solid var(--gray-300); border-radius: 6px;
  background: var(--bg-card); color: var(--gray-700); cursor: pointer; white-space: nowrap;
}
.ie-btn:hover { border-color: var(--primary); color: var(--primary); }
.ie-btn.on { background: var(--primary-light, #eff6ff); border-color: var(--primary); color: var(--primary); }
.ie-chips { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ie-chip {
  padding: 3px 10px; border: 1px solid var(--gray-300); border-radius: 14px;
  background: var(--bg-card); font-size: 12px; cursor: pointer; color: var(--gray-700);
}
.ie-chip.active { background: var(--primary); border-color: var(--primary); color: #fff; }
.ie-link { border: none; background: none; color: var(--primary); font-size: 12px; cursor: pointer; padding: 0; text-align: left; }
.ie-row { display: flex; align-items: center; gap: 8px; }
.ie-row label { font-size: 12px; color: var(--gray-600); width: 42px; flex: 0 0 auto; }
.ie-row input[type="range"] { flex: 1; min-width: 0; }
.ie-val { font-size: 12px; color: var(--gray-600); width: 40px; text-align: right; flex: 0 0 auto; }
.ie-hint { font-size: 11px; color: var(--gray-400); line-height: 1.5; margin: 0; }
.ie-summary { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--gray-500); padding-top: 4px; border-top: 1px solid var(--gray-100); }
.ie-out b { color: var(--gray-700); }
.ie-note { color: var(--gray-400); }
.ie-busy { color: var(--primary); }
.ie-error { color: #dc2626; font-size: 12px; }
.ie-reset { color: var(--gray-400); }
.ie-footer { display: flex; justify-content: flex-end; gap: 10px; padding: 13px 18px; border-top: 1px solid var(--gray-200); flex: 0 0 auto; }
.ie-cancel, .ie-save { padding: 8px 20px; border-radius: 6px; border: none; font-size: 14px; cursor: pointer; }
.ie-cancel { background: var(--gray-100); color: var(--gray-600); }
.ie-save { background: var(--primary); color: #fff; }
.ie-save:disabled { opacity: .5; cursor: not-allowed; }

@media (max-width: 860px) {
  .ie-overlay { padding: 0; }
  .ie-dialog { max-height: 100vh; border-radius: 0; height: 100%; }
  .ie-body { grid-template-columns: 1fr; overflow-y: auto; gap: 10px; }
  .ie-stage-wrap { overflow: visible; }
  .ie-stage img { max-height: 34vh; }
  .ie-tools { overflow: visible; }
  .ie-stage-tip { display: none; }
}
</style>