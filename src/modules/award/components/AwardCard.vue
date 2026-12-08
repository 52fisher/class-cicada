<script setup lang="ts">
/** 单张奖状预览（mm 精确排版；用于详情预览、打印预览网格、模板编辑器参考） */
import { computed } from 'vue'
import type { AwardTemplate, AwardItem, AwardTemplateField, AwardFieldKey } from '../types'
import { FIELD_META, recipientLabelPrint } from '../types'
import { textOfItem } from '../utils/awardRender'

const props = withDefaults(defineProps<{
  template: AwardTemplate
  item?: AwardItem | null
  /** 缩放（1 = 实际尺寸） */
  scale?: number
  /** 是否显示底图（仅预览用，打印自动剔除） */
  showBackground?: boolean
  /** 空占位词是否显示浅灰提示 */
  showPlaceholder?: boolean
}>(), {
  item: null,
  scale: 0.3,
  showBackground: true,
  showPlaceholder: true
})

const width = computed(function() { return Number(props.template.widthMm) || 297 })
const height = computed(function() { return Number(props.template.heightMm) || 210 })

const sheetStyle = computed(function() {
  return {
    width: width.value + 'mm',
    height: height.value + 'mm',
    zoom: String(props.scale),
    background: '#ffffff'
  }
})

function rawText(f: AwardTemplateField): string {
  if (f.kind === 'static') return f.text || ''
  if (!f.key) return ''
  if (f.key === 'recipient') return recipientLabelPrint(props.item)
  return textOfItem(props.item, f.key as AwardFieldKey)
}

function displayText(f: AwardTemplateField): string {
  const raw = rawText(f)
  if (raw) return raw
  if (props.showPlaceholder) {
    if (f.kind === 'static') return f.text || ''
    const meta = f.key ? FIELD_META[f.key] : null
    return meta ? meta.placeholder : ''
  }
  return ''
}

function boxStyle(f: AwardTemplateField): Record<string, string> {
  return {
    left: f.x + 'mm',
    top: f.y + 'mm',
    width: f.w + 'mm',
    height: f.h + 'mm',
    fontFamily: f.fontFamily || '"SimSun","宋体",serif',
    fontSize: (Number(f.fontSize) || 12) + 'pt',
    fontWeight: f.bold ? '700' : '400',
    fontStyle: f.italic ? 'italic' : 'normal',
    color: f.color || '#111827',
    lineHeight: String(Number(f.lineHeight) || 1.4),
    letterSpacing: (Number(f.letterSpacing) || 0) + 'pt',
    textAlign: f.align || 'left'
  }
}

function isEmpty(f: AwardTemplateField): boolean {
  return f.kind === 'field' && !String(rawText(f)).trim()
}

/** 首行缩进（字符）：作用在文本块上，flex 容器上的 text-indent 无效 */
function innerStyle(f: AwardTemplateField): Record<string, string> {
  const n = Number(f.indent) || 0
  return n > 0 ? { textIndent: n + 'em' } : {}
}
</script>

<template>
  <div class="award-sheet" :style="sheetStyle">
    <img
      v-if="template.background && showBackground"
      class="award-bg"
      :src="template.background"
      :style="{ opacity: template.backgroundOpacity }"
      alt=""
    />
    <div
      v-for="f in template.fields"
      :key="f.id"
      class="award-text"
      :class="{ 'is-empty': isEmpty(f) && showPlaceholder }"
      :style="boxStyle(f)"
    ><span class="award-text-inner" :style="innerStyle(f)">{{ displayText(f) }}</span></div>
  </div>
</template>

<style scoped>
.award-sheet {
  position: relative;
  overflow: hidden;
  box-shadow: 0 2px 10px rgba(16, 24, 40, 0.14);
  border-radius: 1mm;
  flex: none;
}
.award-bg {
  position: absolute;
  left: 0; top: 0;
  width: 100%; height: 100%;
  object-fit: fill;
  pointer-events: none;
}
.award-text {
  position: absolute;
  display: flex;
  align-items: center;
  overflow: hidden;
  box-sizing: border-box;
  white-space: pre-wrap;
  word-break: break-word;
}
.award-text-inner { display: block; width: 100%; }
.award-text.is-empty { color: #9ca3af !important; }
</style>
