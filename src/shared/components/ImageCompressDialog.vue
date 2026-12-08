<script setup lang="ts">
/**
 * 图片压缩预览弹窗（社保卡照片 / 奖状底图共用）
 *
 * 为什么先预览再落库：
 *  - 旧流程选完图直接压到 600px（照片）或连压两次（底图 1400→1000），用户看不到结果，
 *    打印出来才发现模糊或锯齿，只能反复重传。
 *  - 这里并排给出「原图 / 压缩后」，标出尺寸、体积与显示倍率，质量可实时拖动，
 *    确认后才写入 IndexedDB。
 *
 * 倍率口径：A4 横向在 96dpi 下的 CSS 宽度为 1122px，长边 / 1122 即屏幕显示倍率。
 * 奖状底图仅用于屏幕预览（打印不输出底图），因此按屏幕 2 倍清晰度取 2000px 即可。
 */
import { ref, computed, watch } from 'vue'
import { loadImageSize, compressToDataUrl, dataUrlBytes, formatBytes, displayScale } from '../utils/imageCompress'

const props = defineProps<{
  visible: boolean
  src: string
  title?: string
  /** photo=社保卡照片（JPEG）；award=奖状底图（WebP，仅预览） */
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
    { label: '高清', edge: 1400, quality: 0.85, hint: '放大看细节更清楚，单张约 250–350KB' },
    { label: '省空间', edge: 800, quality: 0.78, hint: '只用于小尺寸展示，单张约 80–120KB' }
  ],
  award: [
    { label: '标准', edge: 2000, quality: 0.85, hint: '屏幕 2 倍清晰度，单张约 250–350KB' },
    { label: '高清', edge: 2400, quality: 0.9, hint: '大屏投影也够，单张约 400–600KB' },
    { label: '省空间', edge: 1400, quality: 0.8, hint: '老机器/低配平板用，单张约 150–220KB' }
  ]
}

const origW = ref(0)
const origH = ref(0)
const origBytes = ref(0)
const origUrl = ref('')

const maxEdge = ref(2000)
const quality = ref(0.85)
const presetIdx = ref(0)

const outUrl = ref('')
const outW = ref(0)
const outH = ref(0)
const outBytes = ref(0)
const busy = ref(false)
const errorMsg = ref('')

let seq = 0
let timer: ReturnType<typeof setTimeout> | null = null

function presetList(): Preset[] { return PRESETS[props.mode === 'photo' ? 'photo' : 'award'] }

function applyPreset(i: number) {
  const p = presetList()[i]
  if (!p) return
  presetIdx.value = i
  maxEdge.value = p.edge
  quality.value = p.quality
  void recompress()
}

function onQualityInput(e: Event) {
  quality.value = Number((e.target as HTMLInputElement).value)
  // 拖动时防抖，避免每一帧都做一次全图编码
  if (timer) clearTimeout(timer)
  timer = setTimeout(function() { void recompress() }, 180)
}

async function recompress() {
  if (!props.src) return
  const my = ++seq
  busy.value = true
  errorMsg.value = ''
  try {
    const mime: 'image/webp' | 'image/jpeg' = props.mode === 'photo' ? 'image/jpeg' : 'image/webp'
    const r = await compressToDataUrl(props.src, maxEdge.value, mime, quality.value)
    if (my !== seq) return // 已有更新的压缩任务
    outUrl.value = r.dataUrl
    outW.value = r.width
    outH.value = r.height
    outBytes.value = r.bytes
  } catch (err) {
    if (my === seq) errorMsg.value = (err as Error).message || '压缩失败'
  } finally {
    if (my === seq) busy.value = false
  }
}

async function init() {
  if (!props.src) return
  errorMsg.value = ''
  outUrl.value = ''
  origUrl.value = props.src
  origBytes.value = dataUrlBytes(props.src)
  try {
    const s = await loadImageSize(props.src)
    origW.value = s.width
    origH.value = s.height
  } catch {
    origW.value = 0
    origH.value = 0
  }
  const list = presetList()
  // 原图比标准档还小时，不放大：直接沿用原图长边
  const longEdge = Math.max(origW.value, origH.value)
  const std = list[0]
  maxEdge.value = longEdge > 0 && longEdge < std.edge ? longEdge : std.edge
  quality.value = std.quality
  presetIdx.value = 0
  await recompress()
}

watch(function() { return props.visible }, function(v) {
  if (v) void init()
})

watch(function() { return props.src }, function() {
  if (props.visible) void init()
})

function onConfirm() {
  if (!outUrl.value) return
  emit('confirm', outUrl.value)
}

function ratioText(): string {
  if (origBytes.value <= 0 || outBytes.value <= 0) return ''
  const pct = Math.round((1 - outBytes.value / origBytes.value) * 100)
  return pct > 0 ? '体积减少 ' + pct + '%' : (pct < 0 ? '体积增加 ' + (-pct) + '%' : '体积持平')
}

/** 原图比档位目标还小时，提示不会放大（避免用户以为没压到标注的体积） */
const hintText = computed(function() {
  const p = presetList()[presetIdx.value]
  if (!p) return ''
  const long = Math.max(origW.value, origH.value)
  if (long > 0 && long < p.edge) return '原图仅 ' + long + 'px，按原尺寸重编码，不放大'
  return p.hint
})
</script>

<template>
  <div class="ic-overlay" :class="{ show: visible }" @click.self="emit('close')" @click.stop>
    <div class="ic-dialog">
      <div class="ic-header">
        <h3>{{ title || (mode === 'photo' ? '照片压缩预览' : '底图压缩预览') }}</h3>
        <button class="ic-close" @click="emit('close')">×</button>
      </div>

      <div class="ic-body">
        <div class="ic-compare">
          <div class="ic-pane">
            <div class="ic-pane-title">原图</div>
            <div class="ic-img-box"><img v-if="origUrl" :src="origUrl" alt="原图"></div>
            <div class="ic-meta">
              <span>{{ origW }} × {{ origH }}</span>
              <span>{{ formatBytes(origBytes) }}</span>
            </div>
          </div>
          <div class="ic-pane">
            <div class="ic-pane-title">压缩后<span v-if="busy" class="ic-busy">处理中…</span></div>
            <div class="ic-img-box"><img v-if="outUrl" :src="outUrl" alt="压缩后"></div>
            <div class="ic-meta">
              <span>{{ outW }} × {{ outH }}</span>
              <span>{{ formatBytes(outBytes) }}</span>
            </div>
          </div>
        </div>

        <div class="ic-presets">
          <button
            v-for="(p, i) in presetList()"
            :key="p.label"
            class="ic-chip"
            :class="{ active: presetIdx === i }"
            @click="applyPreset(i)"
          >{{ p.label }}</button>
          <span class="ic-hint">{{ hintText }}</span>
        </div>

        <div class="ic-row">
          <label>画质</label>
          <input type="range" min="0.5" max="0.95" step="0.01" :value="quality" @input="onQualityInput">
          <span class="ic-q">{{ Math.round(quality * 100) }}%</span>
        </div>

        <div class="ic-summary">
          <span v-if="mode === 'award' && outW > 0">
            屏幕显示倍率约 {{ displayScale(Math.max(outW, outH)).toFixed(2) }}×
            <em>（底图仅预览，打印不输出）</em>
          </span>
          <span v-if="ratioText()">{{ ratioText() }}</span>
        </div>
        <div v-if="errorMsg" class="ic-error">{{ errorMsg }}</div>
      </div>

      <div class="ic-footer">
        <button class="btn-cancel" @click="emit('close')">取消</button>
        <button class="btn-save" :disabled="!outUrl || busy" @click="onConfirm">使用这张</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ic-overlay {
  position: fixed; inset: 0; background: rgba(0, 0, 0, 0.45); z-index: 1200;
  display: flex; align-items: center; justify-content: center;
  opacity: 0; pointer-events: none; transition: opacity 0.18s;
}
.ic-overlay.show { opacity: 1; pointer-events: auto; }
.ic-dialog {
  background: var(--bg-card); border-radius: 12px; width: 760px; max-width: 94vw;
  max-height: 90vh; display: flex; flex-direction: column; overflow: hidden;
}
.ic-header {
  display: flex; justify-content: space-between; align-items: center;
  padding: 14px 20px; border-bottom: 1px solid var(--gray-200);
}
.ic-header h3 { font-size: 16px; font-weight: 600; margin: 0; }
.ic-close {
  border: none; background: none; font-size: 24px; line-height: 1;
  color: var(--gray-400); cursor: pointer; padding: 0;
}
.ic-body { padding: 18px 20px; overflow-y: auto; }
.ic-compare { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.ic-pane { min-width: 0; }
.ic-pane-title { font-size: 13px; color: var(--gray-600); margin-bottom: 6px; }
.ic-busy { margin-left: 8px; color: var(--primary); font-size: 12px; }
.ic-img-box {
  height: 220px; background: var(--gray-100); border-radius: 8px;
  display: flex; align-items: center; justify-content: center; overflow: hidden;
}
.ic-img-box img { max-width: 100%; max-height: 100%; object-fit: contain; }
.ic-meta {
  display: flex; justify-content: space-between; font-size: 12px;
  color: var(--gray-500); margin-top: 6px;
}
.ic-presets { display: flex; align-items: center; gap: 8px; margin-top: 16px; flex-wrap: wrap; }
.ic-chip {
  padding: 5px 14px; border: 1px solid var(--gray-300); border-radius: 16px;
  background: var(--bg-card); font-size: 13px; cursor: pointer;
}
.ic-chip.active { background: var(--primary); border-color: var(--primary); color: #fff; }
.ic-hint { font-size: 12px; color: var(--gray-500); }
.ic-row { display: flex; align-items: center; gap: 10px; margin-top: 14px; }
.ic-row label { font-size: 13px; color: var(--gray-600); width: 36px; }
.ic-row input[type="range"] { flex: 1; }
.ic-q { font-size: 13px; color: var(--gray-600); width: 42px; text-align: right; }
.ic-summary {
  display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap;
  font-size: 12px; color: var(--gray-500); margin-top: 10px;
}
.ic-summary em { font-style: normal; color: var(--gray-400); }
.ic-error { color: #dc2626; font-size: 13px; margin-top: 8px; }
.ic-footer {
  display: flex; justify-content: flex-end; gap: 10px;
  padding: 14px 20px; border-top: 1px solid var(--gray-200);
}
.btn-cancel, .btn-save { padding: 8px 20px; border-radius: 6px; border: none; font-size: 14px; cursor: pointer; }
.btn-cancel { background: var(--gray-100); color: var(--gray-600); }
.btn-save { background: var(--primary); color: #fff; }
.btn-save:disabled { opacity: 0.5; cursor: not-allowed; }
@media (max-width: 640px) {
  .ic-compare { grid-template-columns: 1fr; }
  .ic-img-box { height: 160px; }
}
</style>