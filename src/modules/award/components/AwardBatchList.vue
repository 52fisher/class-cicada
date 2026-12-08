<script setup lang="ts">
/** 奖状批次列表：每次打印任务一条记录 */
import { ref, computed } from 'vue'
import { useAwardStore } from '../store/useAwardStore'
import { useUIStore } from '../../../shared/store/useUIStore'
import type { AwardBatch } from '../types'
import AwardModal from './AwardModal.vue'

const emit = defineEmits<{
  (e: 'open', id: string): void
  (e: 'templates'): void
}>()

const store = useAwardStore()
const ui = useUIStore()

const batches = computed(function() {
  return store.batches.slice().sort(function(a, b) {
    return (b.updatedAt || '').localeCompare(a.updatedAt || '')
  })
})

const creating = ref(false)
const newTitle = ref('')
const newTemplateId = ref('')
const deleting = ref<AwardBatch | null>(null)

const templateName = function(id: string): string {
  const t = store.templateById(id)
  return t ? t.name : '（模板已删除）'
}

const printedCount = function(b: AwardBatch): number {
  return b.items.filter(function(it) { return (it.printedCount || 0) > 0 }).length
}

function openCreate() {
  const d = new Date()
  newTitle.value = '奖状批次 ' + d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate()
  newTemplateId.value = store.templates[0] ? store.templates[0].id : ''
  creating.value = true
}

function confirmCreate() {
  if (!newTitle.value.trim()) { ui.showToast('请填写批次名称', 'error'); return }
  const b = store.createBatch(newTitle.value.trim(), newTemplateId.value)
  creating.value = false
  emit('open', b.id)
}

function onDuplicate(b: AwardBatch) {
  const copy = store.duplicateBatch(b.id)
  ui.showToast(copy ? '已复制批次（打印记录已清零）' : '复制失败', copy ? 'success' : 'error')
}

function confirmDelete() {
  if (!deleting.value) return
  store.deleteBatch(deleting.value.id)
  deleting.value = null
  ui.showToast('批次已删除', 'success')
}

function fmtTime(t: string): string {
  return t && t.length > 16 ? t.slice(0, 16) : (t || '')
}
</script>

<template>
  <div class="aw-list">
    <div class="aw-head">
      <div>
        <h3>奖状列表</h3>
        <p class="aw-sub">每个批次 = 一次打印任务：绑定一个模板，管理名单、填词与打印记录</p>
      </div>
      <span class="spacer"></span>
      <button class="btn" @click="emit('templates')">🏆 模板管理</button>
      <button class="btn btn-primary" @click="openCreate">＋ 新建批次</button>
    </div>

    <div v-if="batches.length === 0" class="aw-empty">
      <div class="aw-empty-icon">🏆</div>
      <p>还没有奖状批次，先建一个批次，再从学生名单批量生成</p>
    </div>

    <div class="aw-grid">
      <div v-for="b in batches" :key="b.id" class="aw-card">
        <div class="aw-card-title">{{ b.title }}</div>
        <div class="aw-card-meta">
          <span class="aw-chip">{{ b.items.length }} 张</span>
          <span class="aw-chip printed" v-if="printedCount(b) > 0">已打印 {{ printedCount(b) }}</span>
          <span class="aw-chip" v-else>未打印</span>
        </div>
        <div class="aw-card-tpl">模板：{{ templateName(b.templateId) }}</div>
        <div class="aw-card-time">创建 {{ fmtTime(b.createdAt) }} · 更新 {{ fmtTime(b.updatedAt) }}</div>
        <div class="aw-card-actions">
          <button class="btn small btn-primary" @click="emit('open', b.id)">打开</button>
          <button class="btn small" @click="onDuplicate(b)">复制</button>
          <button class="btn small danger" @click="deleting = b">删除</button>
        </div>
      </div>
    </div>

    <AwardModal v-if="creating" title="新建奖状批次" width="460px" @close="creating = false">
      <label class="aw-form-label">批次名称</label>
      <input v-model="newTitle" class="aw-form-input" type="text" placeholder="如 2026 秋季期中表彰奖状" />
      <label class="aw-form-label">使用模板</label>
      <select v-model="newTemplateId" class="aw-form-input">
        <option v-for="t in store.templates" :key="t.id" :value="t.id">{{ t.name }}（{{ t.widthMm }}×{{ t.heightMm }}mm）</option>
      </select>
      <p class="aw-tip">创建后可随时在详情页切换模板、添加名单。</p>
      <template #footer>
        <button class="btn" @click="creating = false">取消</button>
        <button class="btn btn-primary" @click="confirmCreate">创建并打开</button>
      </template>
    </AwardModal>

    <AwardModal v-if="deleting" title="删除批次" width="420px" @close="deleting = null">
      <p>确定删除批次「{{ deleting.title }}」吗？名单与打印记录将一并删除，不可恢复。</p>
      <template #footer>
        <button class="btn" @click="deleting = null">取消</button>
        <button class="btn btn-danger" @click="confirmDelete">删除</button>
      </template>
    </AwardModal>
  </div>
</template>

<style scoped>
.aw-list { padding: 14px 18px; height: 100%; overflow: auto; }
.aw-head { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
.aw-head h3 { font-size: 17px; margin: 0; }
.aw-sub { font-size: 12px; color: var(--text-light); margin: 4px 0 0; }
.spacer { flex: 1; }
.aw-empty { text-align: center; color: var(--text-light); padding: 60px 0; }
.aw-empty-icon { font-size: 40px; margin-bottom: 10px; }
.aw-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(310px, 1fr)); gap: 12px; }
.aw-card {
  background: var(--bg-card); border: 1px solid var(--border); border-radius: 10px;
  padding: 14px 16px; display: flex; flex-direction: column; gap: 8px;
}
.aw-card:hover { box-shadow: 0 4px 14px rgba(16,24,40,.1); }
.aw-card-title { font-size: 15px; font-weight: 600; }
.aw-card-meta { display: flex; gap: 8px; flex-wrap: wrap; }
.aw-chip { font-size: 11px; padding: 1px 8px; border-radius: 10px; background: var(--gray-100); color: var(--text-light); }
.aw-chip.printed { background: var(--success-light); color: var(--success); }
.aw-card-tpl { font-size: 12px; color: var(--text-light); }
.aw-card-time { font-size: 11px; color: var(--text-light); }
.aw-card-actions { display: flex; gap: 6px; margin-top: 2px; }
.btn.small { padding: 3px 10px; font-size: 12px; }
.btn.danger { color: var(--danger); border-color: var(--danger); background: var(--bg-card); }
.btn.danger:hover { background: var(--danger-light); }
.aw-form-label { display: block; font-size: 12px; color: var(--text-light); margin: 8px 0 4px; }
.aw-form-input { width: 100%; box-sizing: border-box; padding: 7px 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg-page); color: var(--text); font-size: 13px; font-family: inherit; }
.aw-tip { font-size: 11px; color: var(--text-light); margin-top: 8px; }
</style>
