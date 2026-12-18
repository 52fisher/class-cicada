<script setup lang="ts">
/**
 * StudentPicker —— 单框学生选择器（公共组件）
 *
 * 交互（与宿舍床位分配弹窗一致，抽出来给各模块复用）：
 *  - 点输入框直接展开学生列表（不再需要“选择学生”按钮 + 第二个搜索框）
 *  - 在同一个框里继续打字即筛选，支持拼音首字母（如 bh → 布合力其）
 *  - ↑↓ 移动、Enter 选中、Esc 关闭、右侧 × 清空
 *  - 右侧可显示自定义标签（如“已住 302房 1床”“请假中 3 天”）
 *
 * 用法：
 *   <StudentPicker v-model:id-number="f.idNumber" v-model:name="f.name" :tag="tagOf" />
 * 说明：idNumber 为空表示未选择；allowManual=true 时允许输入名单外姓名（只有 name 有值）。
 */
import { ref, computed, watch, nextTick, onBeforeUnmount } from 'vue'
import { useStudentStore } from '../../store/useStudentStore'
import { matchQuery } from '../../utils/pinyinSearch'
import type { Student } from '../../types/student'

const props = withDefaults(defineProps<{
  /** 已选学生学籍号（v-model:id-number） */
  idNumber: string
  /** 已选学生姓名（v-model:name） */
  name: string
  /** 候选学生；不传则用全部学生 */
  students?: Student[]
  /** 额外过滤（如只要女生） */
  filter?: (s: Student) => boolean
  /** 右侧标签文案（如“已是请假记录”“已住 302房 1床”） */
  tag?: (s: Student) => string
  /** 标签为“占用”态时高亮（如已在别处使用） */
  tagWarn?: (s: Student) => boolean
  placeholder?: string
  /** 允许输入名单外姓名（只有 name，没有 idNumber） */
  allowManual?: boolean
  /** 尺寸：sm 用于紧凑行内 */
  size?: 'sm' | 'md'
  /** 最多渲染条数 */
  max?: number
  disabled?: boolean
  /** 无障碍名称 */
  ariaLabel?: string
}>(), {
  students: undefined,
  filter: undefined,
  tag: undefined,
  tagWarn: undefined,
  placeholder: '点击选择，或输入姓名 / 拼音首字母筛选',
  allowManual: false,
  size: 'md',
  max: 120,
  disabled: false,
  ariaLabel: '学生'
})

const emit = defineEmits<{
  (e: 'update:idNumber', v: string): void
  (e: 'update:name', v: string): void
  (e: 'select', s: Student): void
  (e: 'clear'): void
  (e: 'manual', name: string): void
}>()

const studentStore = useStudentStore()

const text = ref(props.name || '')
const typed = ref('')
const open = ref(false)
const activeIdx = ref(0)
const wrapEl = ref<HTMLElement>()
const inputEl = ref<HTMLInputElement>()
const listEl = ref<HTMLUListElement>()
const listStyle = ref<Record<string, string>>({})

const pool = computed<Student[]>(function () {
  const base = props.students || studentStore.students
  const list = base.filter(function (s) { return !!s.name })
  if (!props.filter) return list
  return list.filter(props.filter)
})

const matched = computed<Student[]>(function () {
  const q = typed.value.trim()
  let list = pool.value
  if (q) {
    list = list.filter(function (s) {
      return matchQuery(q, s.name || '', s.idNumber || '', s.classNo || '', String(s.seq == null ? '' : s.seq))
    })
    // 姓名以关键词开头 / 完全相同的排前面，减少同名误选
    const lower = q.toLowerCase()
    list = list.slice().sort(function (a, b) {
      const an = (a.name || '').toLowerCase()
      const bn = (b.name || '').toLowerCase()
      const ar = an === lower ? 0 : an.startsWith(lower) ? 1 : 2
      const br = bn === lower ? 0 : bn.startsWith(lower) ? 1 : 2
      return ar - br
    })
  }
  return list.slice(0, props.max)
})

const matchedCountText = computed(function () {
  return matched.value.length >= props.max ? '已显示前 ' + props.max + ' 人 · 继续输入缩小范围' : '共 ' + matched.value.length + ' 人'
})

const manualHint = computed(function () {
  if (!open.value || !props.allowManual) return ''
  const q = text.value.trim()
  if (!q) return ''
  const exact = pool.value.some(function (s) { return s.name === q })
  if (exact) return ''
  return '名单里没有「' + q + '」，保存时按手填姓名记录'
})

/** 测量输入框位置：弹层用 fixed 定位，避免被弹窗的 overflow 裁掉 */
function place() {
  const el = wrapEl.value
  if (!el) return
  const r = el.getBoundingClientRect()
  const rowH = props.size === 'sm' ? 30 : 34
  const desired = Math.min(258, Math.max(120, (matched.value.length + 1) * rowH + 16))
  const below = window.innerHeight - r.bottom - 8
  const above = r.top - 8
  const up = below < Math.min(desired, 180) && above > below
  const h = Math.max(120, Math.min(desired, up ? above : below))
  listStyle.value = {
    position: 'fixed',
    left: Math.round(r.left) + 'px',
    width: Math.round(r.width) + 'px',
    top: Math.round(up ? r.top - h - 4 : r.bottom + 4) + 'px',
    maxHeight: Math.round(h) + 'px'
  }
}

function onScrollOrResize() {
  if (open.value) place()
}

function openList() {
  if (props.disabled || open.value) return
  open.value = true
  typed.value = ''
  activeIdx.value = 0
  text.value = props.name || ''
  nextTick(place)
  window.addEventListener('scroll', onScrollOrResize, true)
  window.addEventListener('resize', onScrollOrResize)
}

function closeList() {
  if (!open.value) return
  open.value = false
  typed.value = ''
  window.removeEventListener('scroll', onScrollOrResize, true)
  window.removeEventListener('resize', onScrollOrResize)
}

function onFocus() {
  openList()
}

function onInput(e: Event) {
  text.value = (e.target as HTMLInputElement).value
  typed.value = text.value
  activeIdx.value = 0
  if (!open.value) openList()
  nextTick(place)
  // 输入到与某位学生姓名完全一致时自动带出学籍号（同名多人则不猜）
  const q = text.value.trim()
  if (!q) return
  const hits = pool.value.filter(function (s) { return s.name === q })
  if (hits.length === 1) {
    if (hits[0].idNumber !== props.idNumber) emit('update:idNumber', hits[0].idNumber || '')
  }
}

function onBlur() {
  // 延迟关闭，留出点击选项的时间（选项用 mousedown.prevent 已提前处理）
  window.setTimeout(function () {
    closeList()
    const q = text.value.trim()
    const hits = pool.value.filter(function (s) { return s.name === q })
    if (hits.length === 1) {
      if (hits[0].idNumber !== props.idNumber) emit('update:idNumber', hits[0].idNumber || '')
      return
    }
    if (hits.length === 0 && props.allowManual) {
      emit('manual', q)
      return
    }
    // 名单里没有 / 同名多人：回退到已选学生，避免“看着是甲、存的是乙”
    text.value = props.name || ''
  }, 130)
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (open.value) { e.stopPropagation(); closeList() }
    return
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    if (!open.value) { openList(); return }
    const total = matched.value.length
    if (!total) return
    const delta = e.key === 'ArrowDown' ? 1 : -1
    activeIdx.value = (activeIdx.value + delta + total) % total
    scrollActiveIntoView()
    return
  }
  if (e.key === 'Enter') {
    if (open.value && matched.value.length) {
      e.preventDefault()
      pick(matched.value[Math.min(activeIdx.value, matched.value.length - 1)])
    }
  }
}

function scrollActiveIntoView() {
  nextTick(function () {
    const root = listEl.value
    if (!root) return
    const el = root.querySelector('.sp-item.active') as HTMLElement | null
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' })
  })
}

function pick(s: Student) {
  text.value = s.name || ''
  emit('update:name', s.name || '')
  emit('update:idNumber', s.idNumber || '')
  emit('select', s)
  closeList()
}

function clear() {
  text.value = ''
  typed.value = ''
  emit('update:name', '')
  emit('update:idNumber', '')
  emit('clear')
  openList()
  inputEl.value?.focus()
}

function tagOf(s: Student): string {
  return props.tag ? props.tag(s) || '' : ''
}
function tagWarned(s: Student): boolean {
  return props.tagWarn ? !!props.tagWarn(s) : false
}

/** 外部改了姓名（如编辑另一条记录 / 保存后重置）时同步输入框 */
watch(function () { return props.name }, function (v) {
  if (!open.value && v !== text.value) text.value = v || ''
})
watch(function () { return props.idNumber }, function (v) {
  if (!v) { text.value = props.name || '' }
})

/** 打开状态下候选变化（父级数据刷新）时重新测量 */
watch(matched, function () { if (open.value) nextTick(place) })

onBeforeUnmount(function () {
  window.removeEventListener('scroll', onScrollOrResize, true)
  window.removeEventListener('resize', onScrollOrResize)
})

defineExpose({ focus: function () { inputEl.value?.focus(); openList() }, clear })
</script>

<template>
  <div class="sp" :class="[size === 'sm' ? 'sp-sm' : '', { open, disabled }]" ref="wrapEl">
    <input
      ref="inputEl"
      class="sp-input"
      type="text"
      role="combobox"
      :aria-label="ariaLabel"
      aria-autocomplete="list"
      :aria-expanded="open"
      :disabled="disabled"
      autocomplete="off"
      :value="text"
      :placeholder="placeholder"
      @input="onInput"
      @focus="onFocus"
      @keydown="onKeydown"
      @blur="onBlur"
    >
    <button v-if="text" type="button" class="sp-clear" title="清空" @mousedown.prevent @click="clear">×</button>
    <span class="sp-arrow" aria-hidden="true">▾</span>

    <ul class="sp-list" v-if="open" ref="listEl" :style="listStyle" role="listbox">
      <li
        v-for="(s, i) in matched"
        :key="(s.idNumber || s.name) + '_' + i"
        class="sp-item"
        :class="{ active: i === activeIdx }"
        role="option"
        :aria-selected="i === activeIdx"
        @mousedown.prevent="pick(s)"
        @mousemove="activeIdx = i"
      >
        <span class="sp-name">{{ s.name }}</span>
        <span class="sp-meta">
          <template v-if="s.classNo">{{ s.classNo }}</template>
          <template v-if="s.gender"> · {{ s.gender }}</template>
          <template v-if="s.seq"> · {{ s.seq }}号</template>
        </span>
        <span class="sp-tag" :class="{ warn: tagWarned(s) }" v-if="tagOf(s)">{{ tagOf(s) }}</span>
      </li>
      <li class="sp-empty" v-if="matched.length === 0">没有匹配的学生</li>
      <li class="sp-foot" v-if="matched.length > 0">{{ matchedCountText }} · ↑↓ 选择 · Enter 确认</li>
    </ul>
    <p class="sp-hint" v-if="manualHint">{{ manualHint }}</p>
  </div>
</template>

<style scoped>
.sp { position: relative; width: 100%; }
.sp-input {
  width: 100%; box-sizing: border-box; padding: 7px 52px 7px 10px;
  border: 1px solid var(--gray-300); border-radius: 6px; font-size: 13px;
  font-family: inherit; background: var(--bg-card); color: var(--text);
}
.sp-input:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 2px var(--primary-light); }
.sp-input:disabled { background: var(--gray-50); color: var(--gray-500); cursor: not-allowed; }
.sp-sm .sp-input { padding: 4px 46px 4px 8px; font-size: 12px; }
.sp-arrow { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); color: var(--gray-400); font-size: 10px; pointer-events: none; line-height: 1; }
.sp-clear {
  position: absolute; right: 24px; top: 50%; transform: translateY(-50%);
  border: none; background: none; color: var(--gray-400); font-size: 14px;
  line-height: 1; padding: 2px 4px; cursor: pointer; border-radius: 4px;
}
.sp-clear:hover { color: var(--danger); background: var(--gray-100); }
.sp-list {
  z-index: 1200; margin: 0; padding: 4px 0; list-style: none; overflow-y: auto;
  background: var(--bg-card); border: 1px solid var(--gray-200); border-radius: 8px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.16);
}
.sp-item { display: flex; align-items: center; gap: 6px; padding: 6px 10px; cursor: pointer; font-size: 13px; line-height: 1.3; }
.sp-item.active { background: var(--primary-light); }
.sp-name { font-weight: 600; font-size: 13px; color: var(--text); white-space: nowrap; }
.sp-meta { font-size: 11px; color: var(--gray-500); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sp-tag { margin-left: auto; font-size: 11px; color: var(--gray-500); background: var(--gray-100); border-radius: 10px; padding: 1px 7px; white-space: nowrap; }
.sp-tag.warn { color: var(--warning); background: var(--warning-light); }
.sp-empty { padding: 14px; text-align: center; font-size: 12px; color: var(--gray-400); }
.sp-foot { position: sticky; bottom: -4px; padding: 5px 10px; font-size: 11px; color: var(--gray-400); background: var(--bg-card); border-top: 1px solid var(--gray-100); }
.sp-hint { margin: 4px 0 0; font-size: 12px; color: var(--gray-500); }
</style>
