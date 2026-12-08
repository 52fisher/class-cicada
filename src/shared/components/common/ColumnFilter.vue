<script setup lang="ts">
/**
 * 通用表头筛选组件（类似 Excel 列筛选）
 * 用法：<ColumnFilter :label="列名" :values="[{display,raw,count}]" v-model="selectedArray" />
 * values 由调用方从该列全部不同值生成；空值 display 显示为"(空)"；count 为该项在当前其他筛选条件下的行数。
 * 选中数组变化即时生效（父组件据此过滤行）。
 *
 * 面板关闭策略：document 上用「冒泡阶段 pointerdown + 目标判定」，点击面板内部（含输入框、复选框、
 * 全选/清空链接、完成按钮、空白处）一律不关闭；只有点到面板/触发按钮之外才关闭。
 * —— 早期版本用捕获阶段 click，事件在到达面板前就被 document 捕获，@click.stop 无法拦截，故一点面板就关。
 */
import { ref, computed, onBeforeUnmount } from 'vue'
import { matchQuery } from '../../utils/pinyinSearch'
import { claimActivePanel, releaseActivePanel } from './columnFilterRegistry'

const props = defineProps<{
  label: string
  values: { display: string; raw: string; count?: number }[]
  modelValue: string[]
}>()
const emit = defineEmits<{ (e: 'update:modelValue', v: string[]): void }>()

const open = ref(false)
const search = ref('')
const panel = ref({ top: 0, left: 0, width: 260, maxHeight: 360 })
const btnEl = ref<HTMLElement | null>(null)
const panelEl = ref<HTMLElement | null>(null)
/** 外部监听是否已挂载 */
let bound = false

const activeCount = computed(function() {
  return Array.isArray(props.modelValue) ? props.modelValue.length : 0
})

const filteredValues = computed(function() {
  let list = props.values
  const q = search.value.trim()
  if (q) {
    list = list.filter(function(v) {
      return v.display.includes(q) || matchQuery(q, v.display)
    })
  }
  return list
})

function isChecked(raw: string): boolean {
  return Array.isArray(props.modelValue) && props.modelValue.includes(raw)
}

function toggle(raw: string) {
  const cur = Array.isArray(props.modelValue) ? props.modelValue.slice() : []
  const idx = cur.indexOf(raw)
  if (idx >= 0) cur.splice(idx, 1)
  else cur.push(raw)
  emit('update:modelValue', cur)
}

function setAll(check: boolean) {
  emit('update:modelValue', check ? filteredValues.value.map(function(v) { return v.raw }) : [])
}

/** 计算面板位置：宽度不超视口，左右夹在 8px 安全边距内，下方空间不足时向上翻转 */
function placePanel() {
  const width = Math.min(280, Math.max(200, window.innerWidth - 16))
  const panelH = Math.min(380, window.innerHeight - 16)
  const rect = btnEl.value ? btnEl.value.getBoundingClientRect() : null
  let left = rect ? rect.left : 8
  left = Math.max(8, Math.min(left, window.innerWidth - width - 8))
  let top = rect ? rect.bottom + 4 : 60
  if (rect && top + panelH > window.innerHeight - 8) {
    const flipped = rect.top - panelH - 4
    top = flipped >= 8 ? flipped : Math.max(8, window.innerHeight - panelH - 8)
  }
  panel.value = { top, left, width, maxHeight: panelH }
}

function onOutside(e: PointerEvent) {
  const t = e.target as Node | null
  if (!t) return
  if (panelEl.value && panelEl.value.contains(t)) return
  if (btnEl.value && btnEl.value.contains(t)) return
  closePanel()
}

function bindOutside() {
  if (bound) return
  bound = true
  // 延后到本次事件分发结束再挂载，避免「打开」的那一次点击/触摸把面板立刻关掉
  window.setTimeout(function() {
    if (open.value) {
      document.addEventListener('pointerdown', onOutside, false)
      // 面板是 fixed 定位，表格横向/纵向滚动时重新贴住按钮
      window.addEventListener('scroll', onScroll, true)
    }
  }, 0)
}

function onScroll() {
  if (open.value) placePanel()
}

function unbindOutside() {
  document.removeEventListener('pointerdown', onOutside, false)
  window.removeEventListener('scroll', onScroll, true)
  bound = false
}

function openPanel() {
  // 先关掉其它列已打开的面板，避免多个面板重叠
  claimActivePanel(closePanel)
  search.value = ''
  open.value = true
  placePanel()
  bindOutside()
}

function closePanel() {
  open.value = false
  unbindOutside()
  releaseActivePanel(closePanel)
}

function onToggle() {
  if (open.value) closePanel()
  else openPanel()
}

onBeforeUnmount(function() {
  unbindOutside()
  releaseActivePanel(closePanel)
})
</script>

<template>
  <span class="cf-wrap">
    <button
      ref="btnEl"
      class="cf-btn"
      :class="{ active: activeCount > 0 }"
      :title="(activeCount > 0 ? '已筛选 ' + activeCount + ' 项，' : '') + '点击筛选' + label"
      @click.stop="onToggle"
    >
      <svg class="cf-icon" viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
        <path d="M1.5 3.5a.75.75 0 0 1 .75-.75h11.5a.75.75 0 0 1 0 1.5H2.25a.75.75 0 0 1-.75-.75ZM3 8a.75.75 0 0 1 .75-.75h8.5a.75.75 0 0 1 0 1.5h-8.5A.75.75 0 0 1 3 8Zm2.25 4a.75.75 0 0 1 .75-.75h4a.75.75 0 0 1 0 1.5h-4a.75.75 0 0 1-.75-.75Z"/>
      </svg>
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        ref="panelEl"
        class="cf-panel"
        :style="{ top: panel.top + 'px', left: panel.left + 'px', width: panel.width + 'px', maxHeight: panel.maxHeight + 'px' }"
        @click.stop
      >
        <div class="cf-head">
          <span class="cf-title">筛选：{{ label }}</span>
          <div class="cf-actions">
            <a href="#" @click.prevent="setAll(true)">全选</a>
            <a href="#" @click.prevent="setAll(false)">清空</a>
          </div>
        </div>
        <input v-model="search" class="cf-search" type="text" placeholder="搜索选项（支持拼音首字母）" />
        <div class="cf-list">
          <label v-for="v in filteredValues" :key="v.raw + v.display" class="cf-option">
            <input type="checkbox" :checked="isChecked(v.raw)" @change="toggle(v.raw)" />
            <span class="cf-opt-text">{{ v.display }}</span>
            <span v-if="typeof v.count === 'number'" class="cf-count">({{ v.count }})</span>
          </label>
          <div v-if="filteredValues.length === 0" class="cf-empty">无匹配选项</div>
        </div>
        <div class="cf-foot">
          <button class="btn btn-sm" @click="onToggle">完成</button>
        </div>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.cf-wrap { display: inline-flex; vertical-align: middle; }
.cf-btn {
  border: none;
  background: none;
  padding: 2px 4px;
  margin-left: 2px;
  border-radius: 4px;
  cursor: pointer;
  color: var(--gray-400);
  line-height: 1;
  transition: all 0.15s;
}
.cf-btn:hover { background: var(--gray-200); color: var(--gray-600); }
.cf-btn.active { color: var(--primary); background: var(--primary-light); }
.cf-icon { display: block; }

.cf-panel {
  position: fixed;
  z-index: 1200;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: var(--shadow-lg);
  padding: 10px;
  color: var(--text);
}
.cf-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; flex: none; }
.cf-title { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cf-actions { display: flex; gap: 10px; flex: none; }
.cf-actions a { font-size: 12px; color: var(--primary); text-decoration: none; }
.cf-actions a:hover { text-decoration: underline; }
.cf-search {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  font-size: 12px;
  background: var(--bg-page);
  color: var(--text);
  outline: none;
  margin-bottom: 8px;
  flex: none;
}
.cf-search:focus { border-color: var(--primary); }
.cf-list {
  flex: 1 1 auto;
  min-height: 56px;
  max-height: 240px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  overscroll-behavior: contain;
}
.cf-option {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
}
.cf-option:hover { background: var(--gray-100); }
.cf-option input { accent-color: var(--primary); flex: none; margin: 0; }
.cf-opt-text { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cf-count { flex: none; color: var(--text-light); font-size: 11px; font-variant-numeric: tabular-nums; }
.cf-empty { font-size: 12px; color: var(--text-light); padding: 8px 4px; text-align: center; }
.cf-foot { display: flex; justify-content: flex-end; margin-top: 8px; flex: none; }
</style>
