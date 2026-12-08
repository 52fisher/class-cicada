<script setup lang="ts">
/** 奖状模板列表：缩略预览 + 编辑/复制/删除 */
import { ref, computed } from 'vue'
import { useAwardStore } from '../store/useAwardStore'
import { useUIStore } from '../../../shared/store/useUIStore'
import type { AwardTemplate } from '../types'
import AwardCard from './AwardCard.vue'
import AwardModal from './AwardModal.vue'

const emit = defineEmits<{
  (e: 'edit', id: string): void
  (e: 'create'): void
  (e: 'close'): void
}>()

const store = useAwardStore()
const ui = useUIStore()

const templates = computed(function() { return store.templates })
const deleting = ref<AwardTemplate | null>(null)

const PX_PER_MM = 3.7795275591
const THUMB_W = 248

function thumbScale(t: AwardTemplate): number {
  return THUMB_W / ((Number(t.widthMm) || 297) * PX_PER_MM)
}
function thumbBox(t: AwardTemplate): Record<string, string> {
  const s = thumbScale(t)
  return {
    width: THUMB_W + 'px',
    height: Math.round((Number(t.heightMm) || 210) * PX_PER_MM * s) + 'px'
  }
}

function fmtTime(t: string): string {
  return t && t.length > 16 ? t.slice(0, 16) : (t || '')
}

function onDuplicate(t: AwardTemplate) {
  const copy = store.duplicateTemplate(t.id)
  ui.showToast(copy ? '已创建模板副本' : '复制失败', copy ? 'success' : 'error')
}

function confirmDelete() {
  if (!deleting.value) return
  const r = store.deleteTemplate(deleting.value.id)
  if (r.ok) ui.showToast('模板已删除', 'success')
  else ui.showToast(r.reason || '删除失败', 'error')
  deleting.value = null
}
</script>

<template>
  <div class="aw-tpl-list">
    <div class="aw-head">
      <div>
        <h3>奖状模板</h3>
        <p class="aw-sub">设置纸张尺寸、上传底图（仅用于预览排版，打印自动剔除）、拖动占位词位置</p>
      </div>
      <span class="spacer"></span>
      <button class="btn" @click="emit('close')">返回批次列表</button>
      <button class="btn btn-primary" @click="emit('create')">＋ 新建模板</button>
    </div>

    <div v-if="templates.length === 0" class="aw-empty">
      <div class="aw-empty-icon">🏆</div>
      <p>还没有奖状模板，点击「新建模板」开始</p>
    </div>

    <div class="aw-tpl-grid">
      <div v-for="t in templates" :key="t.id" class="aw-tpl-card">
        <div class="aw-thumb" :style="thumbBox(t)">
          <AwardCard :template="t" :item="null" :scale="thumbScale(t)" :show-background="true" :show-placeholder="true" />
          <span v-if="t.background" class="aw-thumb-badge">含底图</span>
        </div>
        <div class="aw-tpl-name">{{ t.name }}</div>
        <div class="aw-tpl-meta">
          <span>{{ t.widthMm }}×{{ t.heightMm }} mm</span>
          <span>{{ t.fields.length }} 个元素</span>
        </div>
        <div class="aw-tpl-time">更新 {{ fmtTime(t.updatedAt) }}</div>
        <div class="aw-tpl-actions">
          <button class="btn small btn-primary" @click="emit('edit', t.id)">编辑</button>
          <button class="btn small" @click="onDuplicate(t)">复制</button>
          <button class="btn small danger" @click="deleting = t">删除</button>
        </div>
      </div>
    </div>

    <AwardModal v-if="deleting" title="删除模板" width="420px" @close="deleting = null">
      <p>确定删除模板「{{ deleting.name }}」吗？此操作不可恢复。</p>
      <p class="aw-warn">若已有批次在使用该模板，需先切换模板才能删除。</p>
      <template #footer>
        <button class="btn" @click="deleting = null">取消</button>
        <button class="btn btn-danger" @click="confirmDelete">删除</button>
      </template>
    </AwardModal>
  </div>
</template>

<style scoped>
.aw-tpl-list { padding: 14px 18px; height: 100%; overflow: auto; }
.aw-head { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
.aw-head h3 { font-size: 17px; margin: 0; }
.aw-sub { font-size: 12px; color: var(--text-light); margin: 4px 0 0; }
.spacer { flex: 1; }
.aw-empty { text-align: center; color: var(--text-light); padding: 60px 0; }
.aw-empty-icon { font-size: 40px; margin-bottom: 10px; }
.aw-tpl-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 14px; }
.aw-tpl-card {
  background: var(--bg-card); border: 1px solid var(--border); border-radius: 10px;
  padding: 12px; display: flex; flex-direction: column; gap: 6px;
}
.aw-tpl-card:hover { box-shadow: 0 4px 14px rgba(16,24,40,.1); }
.aw-thumb { position: relative; overflow: hidden; border-radius: 6px; background: #e9edf3; }
.aw-thumb-badge {
  position: absolute; right: 6px; bottom: 6px;
  font-size: 10px; padding: 1px 6px; border-radius: 8px;
  background: rgba(17,24,39,.72); color: #fff;
}
.aw-tpl-name { font-size: 14px; font-weight: 600; margin-top: 4px; }
.aw-tpl-meta { display: flex; gap: 10px; font-size: 12px; color: var(--text-light); }
.aw-tpl-time { font-size: 11px; color: var(--text-light); }
.aw-tpl-actions { display: flex; gap: 6px; margin-top: 4px; }
.btn.small { padding: 3px 10px; font-size: 12px; }
.btn.danger { color: var(--danger); border-color: var(--danger); background: var(--bg-card); }
.btn.danger:hover { background: var(--danger-light); }
.aw-warn { color: var(--warning); font-size: 12px; }
</style>
