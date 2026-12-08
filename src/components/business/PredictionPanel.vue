<script setup lang="ts">
import { useStudentEditor } from '../../composables/useStudentEditor'
import { useStudentStore } from '../../shared/store/useStudentStore'
import { escapeHtml } from '../../shared/utils/formatHelper'

const { predictions, applyPredBasic, applyPredMember, applyAllPredictions } = useStudentEditor()
const store = useStudentStore()

function shouldShow() {
  if (!predictions.value) return false
  return predictions.value.basic.length > 0 || predictions.value.members.length > 0
}
</script>

<template>
  <div v-if="shouldShow()" class="prediction-panel">
    <h4>💡 智能预测 — 来源自家庭信息表（匹配学生：{{ predictions!.fi.name }}）</h4>

    <div v-if="predictions!.basic.length > 0" class="prediction-grid">
      <div v-for="(p, i) in predictions!.basic" :key="i" class="pred-item">
        <span class="pred-label">{{ p.label }}:</span>
        <span class="pred-current">{{ store.currentStudent[p.field] || '(空)' }}</span>
        <span class="pred-arrow">→</span>
        <span class="pred-value">{{ p.value }}</span>
        <span class="pred-apply" @click="applyPredBasic(i)">应用</span>
      </div>
    </div>

    <template v-if="predictions!.members.length > 0">
      <div class="member-pred-title">家庭成员预测：</div>
      <div class="member-pred-list">
        <div v-for="(mp, i) in predictions!.members" :key="i" class="pred-item member-pred-item">
          <span class="pred-label">成员{{ mp.memberIdx + 1 }}:</span>
          <span class="pred-current">{{ store.currentStudent.familyMembers[mp.memberIdx]?.name || '(空)' }}</span>
          <span class="pred-arrow">→</span>
          <span class="pred-value">{{ mp.fields.name }} ({{ mp.fields.relation }})</span>
          <span class="pred-apply" @click="applyPredMember(i)">应用</span>
        </div>
      </div>
    </template>

    <div class="pred-actions">
      <button class="btn btn-sm btn-primary" @click="applyAllPredictions()">一键应用全部预测</button>
    </div>
  </div>
</template>

<style scoped>
.prediction-panel { background: var(--info-light); border: 1px solid var(--info); border-radius: 8px; padding: 16px; margin-bottom: 16px; }
.prediction-panel h4 { font-size: 14px; color: var(--info); margin-bottom: 12px; display: flex; align-items: center; gap: 6px; }
.prediction-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 8px; }
.pred-item { display: flex; align-items: center; gap: 8px; font-size: 12px; padding: 6px 10px; background: var(--bg-card); border-radius: 5px; }
.pred-item .pred-label { color: var(--gray-500); min-width: 80px; }
.pred-item .pred-current { color: var(--gray-400); text-decoration: line-through; }
.pred-item .pred-arrow { color: var(--gray-400); }
.pred-item .pred-value { color: var(--info); font-weight: 600; }
.pred-item .pred-apply { color: var(--primary); cursor: pointer; font-size: 11px; padding: 2px 6px; border: 1px solid var(--primary); border-radius: 3px; margin-left: auto; }
.pred-item .pred-apply:hover { background: var(--primary); color: white; }
.pred-actions { display: flex; gap: 8px; margin-top: 12px; }
.member-pred-title { margin-top: 10px; font-size: 12px; color: var(--info); font-weight: 600; }
.member-pred-list { margin-top: 6px; }
.member-pred-item { margin-bottom: 4px; }
.btn { padding: 7px 14px; border: 1px solid var(--gray-300); border-radius: 6px; background: var(--bg-card); color: var(--gray-700); font-size: 13px; cursor: pointer; transition: all 0.15s; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.btn:hover { background: var(--gray-50); border-color: var(--gray-400); }
.btn-primary { background: var(--primary); border-color: var(--primary); color: white; }
.btn-primary:hover { background: var(--primary-dark); border-color: var(--primary-dark); }
.btn-sm { padding: 4px 10px; font-size: 12px; }
</style>
