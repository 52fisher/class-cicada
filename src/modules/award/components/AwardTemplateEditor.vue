<script setup lang="ts">
/**
 * 奖状模板编辑器（类 Word 邮件合并的排版界面）
 *  - 纸张尺寸：预设或手动输入 mm；
 *  - 底图：上传后压缩存储，仅用于预览排版，打印自动剔除；
 *  - 占位词：8 个规范字段可逐一放置，鼠标拖动定位、右下手柄改大小，属性面板精确输入；
 *  - 支持固定文字（如「奖 状」标题）。
 */
import { computed, onBeforeUnmount, reactive, ref } from 'vue'
import { useAwardStore, DEFAULT_ISSUER, chineseToday } from '../store/useAwardStore'
import { useUIStore } from '../../../shared/store/useUIStore'
import {
  AWARD_FIELDS, AWARD_FONTS, AWARD_FONT_GROUPS, AWARD_SIZE_PRESETS, FIELD_META,
  genAwardId, fontOptionOf, toFontFamily, isLightColor, defaultIndentOf
} from '../types'
import type { AwardTemplate, AwardTemplateField, AwardFieldKey, AwardItem } from '../types'
import AwardCard from './AwardCard.vue'
import AwardModal from './AwardModal.vue'
import ImageCompressDialog from '../../../shared/components/ImageCompressDialog.vue'
import { fileToDataUrl } from '../../../shared/utils/imageCompress'

const props = defineProps<{ templateId: string }>()
const emit = defineEmits<{ (e: 'saved'): void; (e: 'close'): void }>()

const store = useAwardStore()
const ui = useUIStore()

const src = store.templateById(props.templateId)
const draft = ref<AwardTemplate>(src
  ? JSON.parse(JSON.stringify(src)) as AwardTemplate
  : {
      id: '', name: '未命名模板', widthMm: 297, heightMm: 210, background: '', backgroundOpacity: 1,
      fields: [], createdAt: '', updatedAt: ''
    })

if (!src) {
  ui.showToast('模板不存在', 'error')
  emit('close')
}

// 旧模板补齐首行缩进：评语 2 字符，其余 0（保存后写回模板）
draft.value.fields.forEach(function(f) {
  if (f.indent === undefined || f.indent === null || Number.isNaN(Number(f.indent))) {
    f.indent = defaultIndentOf(f.key)
  }
})

const zoom = ref(0.45)
const selectedId = ref<string>('')
const showGrid = ref(true)
const showBackground = ref(true)
/** 辅助框：导入底图后仍能看清每个元素的位置与边界（关闭后只看纯版面） */
const showOutlines = ref(true)
const hoverId = ref('')
/** 自定义字体名输入（草书等本机已安装字体） */
const customFont = ref('')
const previewOpen = ref(false)
const canvasArea = ref<HTMLElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const saving = ref(false)

/** 反缩放系数：边框、手柄、角标按屏幕像素显示，不随画布缩放变细 */
const antiZoom = computed(function() { return 1 / (zoom.value || 1) })

const W = computed(function() { return Number(draft.value.widthMm) || 297 })
const H = computed(function() { return Number(draft.value.heightMm) || 210 })
const PX_PER_MM = 3.7795275591
const pxPerMm = computed(function() { return PX_PER_MM * zoom.value })

const selected = computed(function() {
  return draft.value.fields.find(function(f) { return f.id === selectedId.value }) || null
})

const placedKeys = computed(function() {
  const set = new Set<string>()
  draft.value.fields.forEach(function(f) { if (f.kind === 'field' && f.key) set.add(f.key) })
  return set
})

const sampleItem = computed<AwardItem>(function() {
  return {
    id: 'sample',
    studentId: '',
    recipient: '张三',
    recipientType: 'student',
    values: {
      honor: '三好学生',
      rank: '第一名',
      comment: '该生学习刻苦，团结同学，积极参加班级活动，德智体美劳全面发展。',
      encouragement: '百尺竿头，更进一步。',
      issuer: DEFAULT_ISSUER,
      date: chineseToday(),
      className: '八年级1班'
    },
    printedCount: 0,
    lastPrintedAt: '',
    remark: ''
  }
})

function fieldLabel(f: AwardTemplateField): string {
  if (f.kind === 'static') return f.text ? '文字：' + f.text.slice(0, 8) : '固定文字'
  if (!f.key) return '占位词'
  return FIELD_META[f.key].label
}

// ===== 字体 =====
/** 下拉分组：标准 / 书法艺术 */
const fontGroups = computed(function() {
  return AWARD_FONT_GROUPS.map(function(g) {
    return { label: g.label, fonts: AWARD_FONTS.filter(function(f) { return f.group === g.key }) }
  })
})

/** 「荣誉称号」等字段的一键艺术字体 */
const ART_CHIP_LABELS = ['华文行楷', '华文新魏', '华文隶书', '华文楷体', '方正舒体', '华文琥珀']
const artChips = computed(function() {
  return AWARD_FONTS.filter(function(f) { return ART_CHIP_LABELS.indexOf(f.label) >= 0 })
})

/** 属性面板里的字体样张 */
const FONT_SAMPLE_TEXT: Record<string, string> = {
  honor: '三好学生',
  recipient: '张三',
  rank: '一等奖',
  comment: '该生学习刻苦，团结同学。',
  encouragement: '百尺竿头 更进一步',
  issuer: '',
  date: '2026年11月22日',
  className: '八年级7班'
}
const fontSample = computed(function() {
  const f = selected.value
  if (!f) return ''
  if (f.kind === 'static') return f.text || '固定文字'
  return (f.key && FONT_SAMPLE_TEXT[f.key]) || '示例文字'
})

const selectedFontLabel = computed(function() {
  const f = selected.value
  if (!f) return ''
  const opt = fontOptionOf(f.fontFamily)
  if (opt) return opt.label
  return f.fontFamily.replace(/['"]/g, '')
})

function useFont(value: string) {
  if (selected.value) selected.value.fontFamily = value
}

function applyCustomFont() {
  const fam = toFontFamily(customFont.value)
  if (!fam) { ui.showToast('请输入本机已安装的字体名，如 方正黄草', 'error'); return }
  if (!selected.value) return
  selected.value.fontFamily = fam
  ui.showToast('已应用字体「' + fam.replace(/['"]/g, '') + '」', 'success')
}

/** 编辑画布上的文字描边：深色字配白晕、浅色字配深晕，压在任何底图上都能读清 */
function textHalo(color: string): string {
  const c = isLightColor(color) ? 'rgba(15,23,42,.78)' : 'rgba(255,255,255,.95)'
  return '0 0 1px ' + c + ', 0 0 2px ' + c + ', 0 0 3px ' + c
}

/** 画布左下角的选中/悬停信息条 */
const hudText = computed(function() {
  let f = selected.value
  if (!f && hoverId.value) f = draft.value.fields.find(function(x) { return x.id === hoverId.value }) || null
  if (!f) return ''
  return fieldLabel(f) + '　X ' + f.x + '　Y ' + f.y + '　' + f.w + '×' + f.h + 'mm'
})

function onFieldEnter(f: AwardTemplateField) { hoverId.value = f.id }
function onFieldLeave() { hoverId.value = '' }

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}
function round1(v: number): number {
  return Math.round(v * 10) / 10
}

// ===== 拖拽 / 缩放 =====
interface DragState {
  mode: 'move' | 'resize'
  id: string
  startX: number
  startY: number
  ox: number
  oy: number
  ow: number
  oh: number
}
let drag: DragState | null = null

function onFieldDown(e: PointerEvent, f: AwardTemplateField) {
  if (e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  selectedId.value = f.id
  drag = { mode: 'move', id: f.id, startX: e.clientX, startY: e.clientY, ox: f.x, oy: f.y, ow: f.w, oh: f.h }
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', onDragUp)
}

function onResizeDown(e: PointerEvent, f: AwardTemplateField) {
  if (e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  selectedId.value = f.id
  drag = { mode: 'resize', id: f.id, startX: e.clientX, startY: e.clientY, ox: f.x, oy: f.y, ow: f.w, oh: f.h }
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', onDragUp)
}

function onDragMove(e: PointerEvent) {
  if (!drag) return
  const f = draft.value.fields.find(function(x) { return x.id === (drag as DragState).id })
  if (!f) return
  const d = drag
  const dx = (e.clientX - d.startX) / pxPerMm.value
  const dy = (e.clientY - d.startY) / pxPerMm.value
  if (d.mode === 'move') {
    f.x = round1(clamp(d.ox + dx, 0, Math.max(0, W.value - f.w)))
    f.y = round1(clamp(d.oy + dy, 0, Math.max(0, H.value - f.h)))
  } else {
    f.w = round1(clamp(d.ow + dx, 6, Math.max(6, W.value - f.x)))
    f.h = round1(clamp(d.oh + dy, 4, Math.max(4, H.value - f.y)))
  }
}

function onDragUp() {
  drag = null
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragUp)
}

/**
 * 点画布空白处才取消选中。
 * 元素上的 pointerdown 会选中自己，但随后的 click 会冒泡到这里；
 * 若不判断 target，刚选中的元素会被立刻清空，属性面板闪一下就消失。
 */
function onCanvasDown(e: MouseEvent) {
  const target = e.target as HTMLElement | null
  if (target && target.closest('.aw-f-box')) return
  selectedId.value = ''
}

onBeforeUnmount(function() {
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragUp)
})

// ===== 字段操作 =====
function addField(key: AwardFieldKey) {
  if (placedKeys.value.has(key)) {
    selectedId.value = draft.value.fields.find(function(f) { return f.key === key })?.id || ''
    return
  }
  const meta = FIELD_META[key]
  const idx = draft.value.fields.filter(function(f) { return f.kind === 'field' }).length
  const f: AwardTemplateField = {
    id: genAwardId('af'),
    kind: 'field',
    key,
    x: 20,
    y: round1(clamp(20 + idx * 14, 0, H.value - 10)),
    w: Math.min(120, W.value - 40),
    h: 10,
    fontSize: meta.multiline ? 12 : (key === 'honor' ? 24 : 14),
    bold: false,
    italic: false,
    align: key === 'honor' ? 'center' : 'left',
    color: '#111827',
    fontFamily: key === 'honor' ? 'STXingkai,KaiTi,serif' : AWARD_FONTS[0].value,
    lineHeight: meta.multiline ? 1.6 : 1.3,
    letterSpacing: 0,
    indent: defaultIndentOf(key)
  }
  draft.value.fields.push(f)
  selectedId.value = f.id
}

function addStatic() {
  const f: AwardTemplateField = {
    id: genAwardId('af'),
    kind: 'static',
    text: '固定文字',
    x: 20,
    y: 20,
    w: 100,
    h: 12,
    fontSize: 16,
    bold: false,
    italic: false,
    align: 'center',
    color: '#111827',
    fontFamily: AWARD_FONTS[1].value,
    lineHeight: 1.3,
    letterSpacing: 0,
    indent: 0
  }
  draft.value.fields.push(f)
  selectedId.value = f.id
}

function removeField(id: string) {
  draft.value.fields = draft.value.fields.filter(function(f) { return f.id !== id })
  if (selectedId.value === id) selectedId.value = ''
}

function centerField(f: AwardTemplateField) {
  f.x = round1(Math.max(0, (W.value - f.w) / 2))
}

/** 切换纸张尺寸：按比例缩放已有元素，避免全部跑位 */
function applySize(w: number, h: number) {
  const nw = Math.max(30, Number(w) || W.value)
  const nh = Math.max(30, Number(h) || H.value)
  const sx = nw / W.value
  const sy = nh / H.value
  const fs = Math.min(sx, sy)
  draft.value.fields = draft.value.fields.map(function(f) {
    return {
      ...f,
      x: round1(f.x * sx),
      y: round1(f.y * sy),
      w: round1(f.w * sx),
      h: round1(f.h * sy),
      fontSize: Math.max(6, round1(f.fontSize * fs)),
      letterSpacing: round1((f.letterSpacing || 0) * fs)
    }
  })
  draft.value.widthMm = nw
  draft.value.heightMm = nh
}

function onPresetChange(e: Event) {
  const idx = Number((e.target as HTMLSelectElement).value)
  if (idx < 0) return
  const p = AWARD_SIZE_PRESETS[idx]
  if (p) applySize(p.widthMm, p.heightMm)
}

function onWidthInput(e: Event) {
  applySize((e.target as HTMLInputElement).valueAsNumber, H.value)
}

function onHeightInput(e: Event) {
  applySize(W.value, (e.target as HTMLInputElement).valueAsNumber)
}

function fieldPlaceholder(f: AwardTemplateField): string {
  if (f.kind === 'static') return f.text || ''
  if (!f.key) return ''
  return FIELD_META[f.key].placeholder
}

// ===== 底图 =====
function pickBackground() {
  fileInput.value?.click()
}

/** 待压缩底图原图（先预览再落库，替换原来的「1400 压完不行再压 1000」两段压缩） */
const bgCompressSrc = ref('')
const bgCompressVisible = ref(false)

async function onBgFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files && input.files[0]
  input.value = ''
  if (!file) return
  if (!/^image\//.test(file.type)) { ui.showToast('请选择图片文件', 'error'); return }
  try {
    bgCompressSrc.value = await fileToDataUrl(file)
    bgCompressVisible.value = true
  } catch {
    ui.showToast('底图处理失败，请换一张图片', 'error')
  }
}

function onBgCompressConfirm(dataUrl: string) {
  draft.value.background = dataUrl
  bgCompressVisible.value = false
  bgCompressSrc.value = ''
  ui.showToast('底图已应用（仅屏幕预览，打印不输出底图）', 'success')
}

function removeBackground() {
  draft.value.background = ''
}

// ===== 保存 =====
function save() {
  if (!draft.value.name.trim()) { ui.showToast('请填写模板名称', 'error'); return }
  if (W.value < 50 || H.value < 50) { ui.showToast('纸张尺寸至少 50×50 mm', 'error'); return }
  saving.value = true
  store.updateTemplate(draft.value.id, {
    ...draft.value,
    fields: JSON.parse(JSON.stringify(draft.value.fields)) as AwardTemplateField[]
  })
  saving.value = false
  ui.showToast('模板已保存', 'success')
  emit('saved')
}

function fmt(v: number): number {
  return round1(Number(v) || 0)
}
</script>

<template>
  <div class="aw-editor">
    <!-- 左栏：基础设置 -->
    <aside class="aw-side">
      <div class="aw-side-block">
        <label class="aw-label">模板名称</label>
        <input v-model="draft.name" class="aw-input" type="text" placeholder="如 三好学生奖状" />
      </div>

      <div class="aw-side-block">
        <label class="aw-label">纸张尺寸（mm）</label>
        <select class="aw-input" :value="-1" @change="onPresetChange">
          <option value="-1">选择预设…</option>
          <option v-for="(p, i) in AWARD_SIZE_PRESETS" :key="i" :value="i">{{ p.label }}</option>
        </select>
        <div class="aw-size-row">
          <input :value="W" class="aw-input" type="number" min="30" step="1" @change="onWidthInput" />
          <span class="aw-times">×</span>
          <input :value="H" class="aw-input" type="number" min="30" step="1" @change="onHeightInput" />
        </div>
        <p class="aw-tip">也可直接输入宽高，改尺寸时已有元素按比例缩放。</p>
      </div>

      <div class="aw-side-block">
        <label class="aw-label">奖状底图</label>
        <div class="aw-bg-row">
          <button class="btn btn-sm" type="button" @click="pickBackground">上传底图</button>
          <button v-if="draft.background" class="btn btn-sm" type="button" @click="removeBackground">移除</button>
          <input ref="fileInput" type="file" accept="image/*" hidden @change="onBgFile" />
        </div>
        <div v-if="draft.background" class="aw-opacity">
          <span>预览透明度</span>
          <input v-model.number="draft.backgroundOpacity" type="range" min="0" max="1" step="0.05" />
          <span class="aw-opacity-val">{{ Math.round(draft.backgroundOpacity * 100) }}%</span>
        </div>
        <p class="aw-tip">底图只用于对齐排版，<b>打印与 PDF 不输出底图</b>（白底黑字），不会把模板花纹印出来。</p>
      </div>

      <div class="aw-side-block">
        <label class="aw-label">占位词（点击放置到版面）</label>
        <div class="aw-key-list">
          <button
            v-for="m in AWARD_FIELDS"
            :key="m.key"
            type="button"
            class="aw-key"
            :class="{ placed: placedKeys.has(m.key), active: selected?.key === m.key }"
            :title="m.hint + '（别名：' + m.aliases.join('、') + '）'"
            @click="addField(m.key)"
          >
            <span class="aw-key-name">{{ m.label }}</span>
            <span class="aw-key-state">{{ placedKeys.has(m.key) ? '已放置' : '＋' }}</span>
          </button>
        </div>
        <button class="btn btn-sm aw-add-static" type="button" @click="addStatic">＋ 添加固定文字</button>
        <p class="aw-tip">8 个规范占位词：获奖人、荣誉称号、名次、评语、鼓励语、颁发单位、落款日期、班级。</p>
      </div>

      <div class="aw-side-block">
        <label class="aw-label">版面元素（{{ draft.fields.length }}）</label>
        <div class="aw-el-list">
          <div
            v-for="f in draft.fields"
            :key="f.id"
            class="aw-el"
            :class="{ active: selectedId === f.id }"
            @click="selectedId = f.id"
          >
            <span class="aw-el-name">{{ fieldLabel(f) }}</span>
            <span class="aw-el-pos">{{ f.x }},{{ f.y }}</span>
            <button class="aw-el-del" type="button" title="删除" @click.stop="removeField(f.id)">×</button>
          </div>
        </div>
      </div>
    </aside>

    <!-- 右栏：画布 -->
    <section class="aw-main">
      <div class="aw-toolbar">
        <div class="aw-zoom">
          <span>缩放</span>
          <button v-for="z in [0.3, 0.45, 0.6, 0.8, 1]" :key="z" type="button" class="aw-zoom-btn" :class="{ active: zoom === z }" @click="zoom = z">{{ Math.round(z * 100) }}%</button>
        </div>
        <label class="aw-check"><input v-model="showGrid" type="checkbox" /> 网格</label>
        <label class="aw-check"><input v-model="showBackground" type="checkbox" /> 显示底图</label>
        <label class="aw-check" title="显示每个元素的位置框，导入底图后也能看清边界"><input v-model="showOutlines" type="checkbox" /> 辅助框</label>
        <span class="spacer"></span>
        <button class="btn btn-sm" type="button" @click="previewOpen = true">预览</button>
        <button class="btn btn-sm" type="button" @click="emit('close')">取消</button>
        <button class="btn btn-primary btn-sm" type="button" :disabled="saving" @click="save">保存模板</button>
      </div>

      <div ref="canvasArea" class="aw-canvas-area" @click="onCanvasDown">
        <div
          class="aw-sheet-wrap"
          :style="{ width: (W * zoom) + 'mm', height: (H * zoom) + 'mm' }"
        >
          <div
            class="aw-sheet"
            :class="{ 'hide-outline': !showOutlines }"
            :style="{ width: W + 'mm', height: H + 'mm', zoom: String(zoom), '--az': String(antiZoom) }"
          >
            <img v-if="draft.background && showBackground" class="aw-sheet-bg" :src="draft.background" :style="{ opacity: draft.backgroundOpacity }" alt="" />
            <div v-if="showGrid" class="aw-grid"></div>

            <div
              v-for="f in draft.fields"
              :key="f.id"
              class="aw-f-box"
              :class="{ selected: selectedId === f.id, hovering: hoverId === f.id }"
              :style="{
                left: f.x + 'mm', top: f.y + 'mm', width: f.w + 'mm', height: f.h + 'mm',
                fontFamily: f.fontFamily, fontSize: f.fontSize + 'pt',
                fontWeight: f.bold ? '700' : '400', fontStyle: f.italic ? 'italic' : 'normal',
                color: f.color, lineHeight: String(f.lineHeight), letterSpacing: f.letterSpacing + 'pt',
                textAlign: f.align
              }"
              @pointerenter="onFieldEnter(f)"
              @pointerleave="onFieldLeave"
              @pointerdown="onFieldDown($event, f)"
            >
              <span class="aw-f-text" :style="{ textShadow: textHalo(f.color), textIndent: (Number(f.indent) || 0) > 0 ? (Number(f.indent) + 'em') : '0' }">
                <template v-if="f.kind === 'static'">{{ f.text }}</template>
                <template v-else>{{ fieldPlaceholder(f) }}</template>
              </span>
              <span v-if="selectedId === f.id" class="aw-f-handle" @pointerdown="onResizeDown($event, f)"></span>
            </div>
          </div>
        </div>
        <div v-if="hudText" class="aw-hud">{{ hudText }}</div>
      </div>

      <!-- 属性面板 -->
      <div v-if="selected" class="aw-props">
        <div class="aw-props-row">
          <label>X</label>
          <input v-model.number="selected.x" type="number" step="0.5" min="0" :max="W - selected.w" @change="selected.x = fmt(selected.x)" />
          <label>Y</label>
          <input v-model.number="selected.y" type="number" step="0.5" min="0" :max="H - selected.h" @change="selected.y = fmt(selected.y)" />
          <label>宽</label>
          <input v-model.number="selected.w" type="number" step="0.5" min="4" :max="W - selected.x" @change="selected.w = fmt(selected.w)" />
          <label>高</label>
          <input v-model.number="selected.h" type="number" step="0.5" min="3" :max="H - selected.y" @change="selected.h = fmt(selected.h)" />
          <button class="btn btn-sm" type="button" @click="centerField(selected)">水平居中</button>
        </div>
        <div class="aw-props-row">
          <label>字号(pt)</label>
          <input v-model.number="selected.fontSize" type="number" step="0.5" min="6" max="200" />
          <label>字体</label>
          <select v-model="selected.fontFamily" class="aw-font-select">
            <optgroup v-for="g in fontGroups" :key="g.label" :label="g.label">
              <option v-for="fo in g.fonts" :key="fo.value" :value="fo.value">{{ fo.label }}{{ fo.note ? ' · ' + fo.note : '' }}</option>
            </optgroup>
          </select>
          <label>对齐</label>
          <select v-model="selected.align">
            <option value="left">左</option>
            <option value="center">中</option>
            <option value="right">右</option>
          </select>
          <label>颜色</label>
          <input v-model="selected.color" type="color" class="aw-color" />
          <label class="aw-check"><input v-model="selected.bold" type="checkbox" /> 粗体</label>
          <label class="aw-check"><input v-model="selected.italic" type="checkbox" /> 斜体</label>
        </div>
        <div class="aw-props-row">
          <label>行高</label>
          <input v-model.number="selected.lineHeight" type="number" step="0.1" min="0.8" max="4" />
          <label>字间距(pt)</label>
          <input v-model.number="selected.letterSpacing" type="number" step="0.5" min="-5" max="60" />
          <label title="单位：字符（按当前字号计），只缩首行">首行缩进</label>
          <input v-model.number="selected.indent" type="number" step="0.5" min="0" max="10" title="单位：字符，评语常用 2" />
          <label v-if="selected.kind === 'static'">文字</label>
          <input v-if="selected.kind === 'static'" v-model="selected.text" type="text" class="aw-static-text" />
          <span class="spacer"></span>
          <button class="btn btn-sm danger" type="button" @click="removeField(selected.id)">删除此元素</button>
        </div>

        <div class="aw-font-box">
          <div class="aw-font-preview" :style="{ fontFamily: selected.fontFamily, color: selected.color }">
            <span class="aw-font-caption">{{ selectedFontLabel }}</span>
            <span class="aw-font-sample">{{ fontSample }}</span>
          </div>
          <div class="aw-font-chips" title="书法字体一键切换（需本机已装，缺失时自动回退楷体）">
            <span class="aw-font-chips-label">书法速选</span>
            <button
              v-for="fo in artChips"
              :key="fo.value"
              type="button"
              class="aw-font-chip"
              :class="{ active: selected.fontFamily === fo.value }"
              :title="fo.note || fo.label"
              @click="useFont(fo.value)"
            >{{ fo.label }}</button>
          </div>
          <div class="aw-font-custom">
            <input v-model="customFont" class="aw-input" type="text" placeholder="自定义字体名（本机已装，如 方正黄草）" @keyup.enter="applyCustomFont" />
            <button class="btn btn-sm" type="button" @click="applyCustomFont">应用</button>
          </div>
          <p class="aw-tip">书法字体依赖本机安装（Windows / Office 通常自带华文系列）；草书可在安装字体后在这里输入字体名。</p>
        </div>
      </div>
      <div v-else class="aw-props aw-props-empty">选中版面上的元素后，可在这里精确输入位置、大小、字号与字体</div>
    </section>

    <!-- 预览 -->
    <AwardModal v-if="previewOpen" title="效果预览（示例数据，底图仅预览）" width="min(880px, 94vw)" @close="previewOpen = false">
      <div class="aw-preview-box">
        <AwardCard :template="draft" :item="sampleItem" :scale="0.55" :show-background="showBackground" :show-placeholder="true" />
      </div>
      <p class="aw-tip">打印时会去掉底图、按 {{ W }}×{{ H }} mm 实际纸张输出，文字位置与本预览一致。</p>
      <template #footer>
        <button class="btn" @click="previewOpen = false">关闭</button>
      </template>
    </AwardModal>

    <ImageCompressDialog
      :visible="bgCompressVisible"
      :src="bgCompressSrc"
      mode="award"
      title="奖状底图压缩预览"
      @close="bgCompressVisible = false"
      @confirm="onBgCompressConfirm"
    />
  </div>
</template>

<style scoped>
.aw-editor { display: flex; height: 100%; min-height: 0; overflow: hidden; }
.aw-side {
  width: 320px; flex: none; border-right: 1px solid var(--border);
  padding: 12px 14px; overflow: auto; background: var(--bg-card);
}
.aw-side-block { margin-bottom: 16px; }
.aw-label { display: block; font-size: 12px; font-weight: 600; color: var(--text-light); margin-bottom: 6px; }
.aw-input { width: 100%; box-sizing: border-box; padding: 6px 9px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg-page); color: var(--text); font-size: 13px; font-family: inherit; }
.aw-size-row { display: flex; align-items: center; gap: 6px; margin-top: 6px; }
.aw-times { color: var(--text-light); font-size: 12px; }
.aw-tip { font-size: 11px; color: var(--text-light); line-height: 1.6; margin: 6px 0 0; }
.aw-bg-row { display: flex; gap: 8px; }
.aw-opacity { display: flex; align-items: center; gap: 8px; margin-top: 8px; font-size: 11px; color: var(--text-light); }
.aw-opacity input { flex: 1; }
.aw-opacity-val { width: 36px; text-align: right; }
.aw-key-list { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.aw-key {
  display: flex; align-items: center; justify-content: space-between; gap: 4px;
  padding: 6px 8px; border: 1px solid var(--border); border-radius: 6px;
  background: var(--bg-page); color: var(--text); cursor: pointer; font-size: 12px; text-align: left;
}
.aw-key:hover { border-color: var(--primary); }
.aw-key.placed { border-style: dashed; color: var(--text-light); }
.aw-key.active { border-color: var(--primary); background: var(--primary-light); color: var(--primary); }
.aw-key-state { font-size: 10px; color: var(--text-light); flex: none; }
.aw-add-static { margin-top: 8px; width: 100%; justify-content: center; }
.aw-el-list { display: flex; flex-direction: column; gap: 4px; max-height: 220px; overflow: auto; }
.aw-el { display: flex; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 5px; cursor: pointer; font-size: 12px; }
.aw-el:hover { background: var(--gray-100); }
.aw-el.active { background: var(--primary-light); color: var(--primary); }
.aw-el-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.aw-el-pos { color: var(--text-light); font-size: 10px; font-variant-numeric: tabular-nums; }
.aw-el-del { border: none; background: none; cursor: pointer; color: var(--text-light); font-size: 14px; line-height: 1; }
.aw-el-del:hover { color: var(--danger); }

.aw-main { flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; }
.aw-toolbar { display: flex; align-items: center; gap: 12px; padding: 8px 12px; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
.aw-zoom { display: flex; align-items: center; gap: 4px; font-size: 12px; color: var(--text-light); }
.aw-zoom-btn { padding: 2px 7px; font-size: 11px; border: 1px solid var(--border); background: var(--bg-card); color: var(--text-light); border-radius: 4px; cursor: pointer; }
.aw-zoom-btn.active { border-color: var(--primary); color: var(--primary); background: var(--primary-light); }
.aw-check { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--text-light); }
.spacer { flex: 1; }
.aw-canvas-area { position: relative; flex: 1 1 auto; overflow: auto; padding: 20px; background: var(--bg-page); }
.aw-sheet-wrap { margin: 0 auto; }
.aw-sheet { position: relative; background: #fff; box-shadow: 0 6px 24px rgba(16,24,40,.16); overflow: hidden; }
.aw-sheet-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; pointer-events: none; }
/* 网格：深色线 + 1px 亮边，白底与花底都能看清 */
.aw-grid {
  position: absolute; inset: 0; pointer-events: none;
  background-image:
    linear-gradient(to right, rgba(15,23,42,.20) calc(1px * var(--az)), transparent calc(1px * var(--az))),
    linear-gradient(to bottom, rgba(15,23,42,.20) calc(1px * var(--az)), transparent calc(1px * var(--az))),
    linear-gradient(to right, rgba(255,255,255,.65) calc(1px * var(--az)), transparent calc(1px * var(--az))),
    linear-gradient(to bottom, rgba(255,255,255,.65) calc(1px * var(--az)), transparent calc(1px * var(--az)));
  background-size: 10mm 10mm;
  background-position: 0 0, 0 0, calc(1px * var(--az)) 0, 0 calc(1px * var(--az));
}

/*
 * 元素框：双色描边（深线 + 白圈），导入花底后仍能看清边界；
 * 描边/手柄/角标尺寸按 1/zoom 补偿，100% 或 30% 缩放下屏幕粗细一致。
 */
.aw-f-box {
  position: absolute; display: flex; align-items: center; overflow: hidden;
  cursor: move; user-select: none; z-index: 1;
  outline: calc(1px * var(--az, 1)) dashed rgba(30,41,59,.62);
  outline-offset: 0;
  box-shadow: 0 0 0 calc(1px * var(--az, 1)) rgba(255,255,255,.92);
  border-radius: calc(2px * var(--az, 1));
  transition: background-color .12s ease, outline-color .12s ease;
}
.aw-f-box.hovering {
  outline-style: solid;
  outline-color: #2563eb;
  background: rgba(37,99,235,.08);
}
.aw-f-box.selected {
  z-index: 4;
  outline: calc(2px * var(--az, 1)) solid #2563eb;
  background: rgba(37,99,235,.06);
  box-shadow:
    0 0 0 calc(1px * var(--az, 1)) #fff,
    0 0 0 calc(5px * var(--az, 1)) rgba(37,99,235,.28);
}
/* 关掉辅助框：只看真实版面（选中元素仍保留描边） */
.aw-sheet.hide-outline .aw-f-box:not(.selected) { outline: none; box-shadow: none; background: transparent; }
.aw-sheet.hide-outline .aw-f-box:not(.selected).hovering { outline: calc(1px * var(--az, 1)) solid #2563eb; }

.aw-f-text { display: block; width: 100%; white-space: pre-wrap; word-break: break-word; }
.aw-f-handle {
  position: absolute; right: 0; bottom: 0; z-index: 5;
  width: calc(16px * var(--az, 1)); height: calc(16px * var(--az, 1));
  background: #fff; border: calc(2px * var(--az, 1)) solid #2563eb;
  border-radius: calc(3px * var(--az, 1)); cursor: se-resize;
  box-shadow: 0 0 calc(8px * var(--az, 1)) rgba(15,23,42,.4);
}
.aw-hud {
  position: absolute; left: 21px; bottom: 16px; z-index: 12;
  max-width: calc(100% - 42px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  padding: 4px 10px; border-radius: 6px;
  background: rgba(15,23,42,.88); color: #fff;
  font-size: 12px; line-height: 1.5;
  box-shadow: 0 4px 14px rgba(15,23,42,.28);
  pointer-events: none;
}
.aw-props { flex: none; border-top: 1px solid var(--border); padding: 8px 12px; background: var(--bg-card); }
.aw-props-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; }
.aw-props-row label { font-size: 11px; color: var(--text-light); }
.aw-props-row input[type=number] { width: 64px; padding: 3px 6px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg-page); color: var(--text); font-size: 12px; }
.aw-props-row select { padding: 3px 6px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg-page); color: var(--text); font-size: 12px; }
.aw-props-row .aw-color { width: 34px; height: 24px; padding: 0; border: 1px solid var(--border); border-radius: 4px; background: none; }
.aw-static-text { flex: 1; min-width: 120px; padding: 3px 6px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg-page); color: var(--text); font-size: 12px; }
.aw-props-empty { font-size: 12px; color: var(--text-light); }

/* 字体：样张 + 书法速选 + 自定义字体名 */
.aw-font-box { margin-top: 8px; border-top: 1px dashed var(--border); padding-top: 8px; }
.aw-font-preview {
  display: flex; align-items: center; gap: 10px;
  min-height: 46px; padding: 6px 12px;
  border: 1px solid var(--border); border-radius: 8px;
  background: #fff;
  box-shadow: 0 1px 3px rgba(15,23,42,.08);
  overflow: hidden;
}
.aw-font-caption { flex: none; font-size: 11px; color: #64748b; background: #f1f5f9; border-radius: 4px; padding: 2px 6px; font-family: system-ui, sans-serif; }
.aw-font-sample { font-size: 22px; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.aw-font-chips { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
.aw-font-chips-label { font-size: 11px; color: var(--text-light); }
.aw-font-chip { padding: 3px 9px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg-page); color: var(--text); cursor: pointer; font-size: 11px; }
.aw-font-chip:hover { border-color: var(--primary); color: var(--primary); }
.aw-font-chip.active { border-color: var(--primary); background: var(--primary-light); color: var(--primary); }
.aw-font-custom { display: flex; gap: 8px; margin-top: 8px; }
.aw-font-custom .aw-input { flex: 1; }
.aw-font-select { max-width: 230px; }
.aw-preview-box { display: flex; justify-content: center; padding: 8px 0; overflow: auto; }
.aw-tip { font-size: 11px; color: var(--text-light); line-height: 1.6; }
.btn.small, .btn.btn-sm { padding: 2px 9px; font-size: 12px; }
.btn.danger { color: var(--danger); border-color: var(--danger); }

@media (max-width: 900px) {
  .aw-editor { flex-direction: column; }
  .aw-side { width: 100%; max-height: 42vh; border-right: none; border-bottom: 1px solid var(--border); }
  .aw-canvas-area { padding: 12px; }
  .aw-props-row input[type=number] { width: 56px; }
}
</style>
