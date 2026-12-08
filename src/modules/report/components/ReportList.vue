<script setup lang="ts">
import { computed } from 'vue'
import { useReportStore } from '../store/useReportStore'
import { useUIStore } from '../../../shared/store/useUIStore'
import type { Report } from '../types'

const emit = defineEmits<{ (e: 'view', id: string): void; (e: 'create'): void; (e: 'edit', id: string): void }>()

const reportStore = useReportStore()
const ui = useUIStore()

const reports = computed(function() { return reportStore.reports })

function onDelete(r: Report) {
  ui.showModal({
    title: '确认删除',
    body: '<p>删除后不可恢复，确定删除报表「' + r.title + '」吗？</p>',
    footer: '<button class="btn btn-danger" onclick="document.dispatchEvent(new Event(\'confirm-delete-report\'))">删除</button><button class="btn" onclick="document.dispatchEvent(new Event(\'close-modal\'))">取消</button>'
  })
  const handler = function() {
    document.removeEventListener('confirm-delete-report', handler)
    reportStore.deleteReport(r.id)
    ui.closeModal()
    ui.showToast('报表已删除', 'success')
  }
  document.addEventListener('confirm-delete-report', handler)
}

function onDuplicate(r: Report) {
  const copy = reportStore.duplicateReport(r.id)
  ui.showToast(copy ? '已创建副本' : '复制失败', copy ? 'success' : 'error')
}

function fmtTime(t: string): string {
  if (!t) return ''
  return t.length > 16 ? t.slice(0, 16) : t
}
</script>

<template>
  <div class="report-list">
    <div class="rl-head">
      <h3>报表列表</h3>
      <span class="rl-hint">自定义报表：引用系统各模块数据，按学生姓名自动匹配</span>
      <span class="spacer"></span>
      <button class="btn btn-primary" @click="emit('create')">＋ 新增报表</button>
    </div>

    <div v-if="reports.length === 0" class="rl-empty">
      <div class="rl-empty-icon">📋</div>
      <p>还没有报表，点击右上角"新增报表"创建第一份报表</p>
    </div>

    <div class="rl-grid">
      <div v-for="r in reports" :key="r.id" class="rl-card">
        <div class="rl-card-title">{{ r.title || '（未命名报表）' }}</div>
        <div class="rl-card-meta">
          <span>表头 {{ r.fields.length }} 项</span>
          <span>学生 {{ r.studentIds.length }} 人</span>
          <span :class="'mode-' + r.listMode">{{ r.listMode === 'system' ? '系统名单' : '自定义名单' }}</span>
        </div>
        <div class="rl-card-time">创建 {{ fmtTime(r.createdAt) }} · 更新 {{ fmtTime(r.updatedAt) }}</div>
        <div class="rl-card-actions">
          <button class="btn btn-primary small" @click="emit('view', r.id)">查看</button>
          <button class="btn small" @click="emit('edit', r.id)">设计</button>
          <button class="btn small" @click="onDuplicate(r)">复制</button>
          <button class="btn small danger" @click="onDelete(r)">删除</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.report-list { padding: 14px 18px; height: 100%; overflow: auto; }
.rl-head { display: flex; align-items: baseline; gap: 12px; margin-bottom: 14px; }
.rl-head h3 { font-size: 17px; }
.rl-hint { font-size: 12px; color: var(--gray-400); }
.spacer { flex: 1; }
.rl-empty { text-align: center; color: var(--gray-400); padding: 60px 0; }
.rl-empty-icon { font-size: 40px; margin-bottom: 10px; }
.rl-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; }
.rl-card { background: var(--bg-card); border-radius: 10px; padding: 14px 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.08); border: 1px solid var(--gray-100); display: flex; flex-direction: column; gap: 8px; }
.rl-card:hover { box-shadow: 0 4px 14px rgba(0,0,0,0.1); }
.rl-card-title { font-size: 15px; font-weight: 600; }
.rl-card-meta { display: flex; gap: 10px; font-size: 12px; color: var(--gray-500); flex-wrap: wrap; }
.mode-system { color: var(--primary); background: var(--primary-light); padding: 1px 8px; border-radius: 10px; }
.mode-custom { color: var(--warning); background: var(--warning-light); padding: 1px 8px; border-radius: 10px; }
.rl-card-time { font-size: 11px; color: var(--gray-400); }
.rl-card-actions { display: flex; gap: 6px; margin-top: 2px; }
.btn.small { padding: 3px 10px; font-size: 12px; }
.btn.danger { color: var(--danger); border-color: var(--danger); background: var(--bg-card); }
.btn.danger:hover { background: var(--danger-light); }
</style>
