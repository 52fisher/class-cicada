<script setup lang="ts">
import { computed } from 'vue'
import { useStudentStore } from '../../shared/store/useStudentStore'
import { useStudentEditor } from '../../composables/useStudentEditor'
import { FAMILY_MEMBER_MAX } from '../../shared/types/constant'
import PredictionPanel from './PredictionPanel.vue'
import FamilyMemberCard from './FamilyMemberCard.vue'

const store = useStudentStore()
const { perCapitaIncome, memberCount, totalIncome } = useStudentEditor()

const student = computed(function() { return store.currentStudent })
const idx = computed(function() { return store.currentIndex })
const total = computed(function() { return store.students.length })

const memberLimitReached = computed(function() {
  const s = student.value
  return !s || (s.familyMembers || []).length >= FAMILY_MEMBER_MAX
})

function onBatchFillHealth() {
  const count = store.batchFillHealth()
  store.showToast('已为 ' + count + ' 名家庭成员填充"健康"', 'success')
}

function onBatchFillProfession() {
  const count = store.batchFillProfession()
  store.showToast('已为 ' + count + ' 名家庭成员填充"农民"', 'success')
}

function onAddMember() {
  store.addMember()
}

function onRemoveEmptyMember() {
  store.removeEmptyMember()
}
</script>

<template>
  <template v-if="student">
    <!-- 导航栏 -->
    <div class="nav-bar">
      <div class="student-info">第 <strong>{{ idx + 1 }}</strong> / {{ total }} 名学生 — <strong>{{ student.name || '未命名' }}</strong></div>
      <div>
        <button class="btn btn-sm" :disabled="idx === 0" @click="store.selectStudent(idx - 1)">上一名</button>
        <button class="btn btn-sm" :disabled="idx === total - 1" @click="store.selectStudent(idx + 1)">下一名</button>
      </div>
    </div>

    <!-- 预测面板 -->
    <PredictionPanel />

    <!-- 批量操作栏 -->
    <div class="batch-ops">
      <span class="label">批量操作：</span>
      <button class="btn btn-sm" @click="onBatchFillHealth">全部健康状态填"健康"</button>
      <button class="btn btn-sm" @click="onBatchFillProfession">空职业填"农民"</button>
      <button class="btn btn-sm" @click="onAddMember" :disabled="memberLimitReached">添加家庭成员（{{ memberCount }}/{{ FAMILY_MEMBER_MAX }}）</button>
      <button class="btn btn-sm" @click="onRemoveEmptyMember">删除末尾空成员</button>
      <div class="stats-info">
        <span>家庭成员: <strong>{{ memberCount }}</strong> 人</span>
        <span>家庭总收入: <strong>{{ totalIncome }}</strong> 元</span>
        <span>人均收入: <strong class="primary">{{ perCapitaIncome }}</strong> 元</span>
      </div>
    </div>

    <!-- 家庭成员卡片 -->
    <div class="family-cards">
      <FamilyMemberCard
        v-for="(member, i) in student.familyMembers"
        :key="i"
        :member="member"
        :index="i"
        :gender="student.gender"
      />
    </div>
    <datalist id="profession-list">
      <option value="农民" />
      <option value="务农" />
      <option value="自由职业" />
      <option value="学生" />
      <option value="厨师" />
      <option value="职工" />
      <option value="义务兵" />
      <option value="无" />
    </datalist>
  </template>
</template>

<style scoped>
.nav-bar { display: flex; justify-content: space-between; align-items: center; padding: 12px 0; }
.nav-bar .student-info { font-size: 14px; color: var(--gray-600); }
.nav-bar .student-info strong { color: var(--gray-800); }
.batch-ops { display: flex; gap: 8px; flex-wrap: wrap; padding: 12px 16px; background: var(--gray-50); border-radius: 8px; margin-bottom: 16px; align-items: center; }
.batch-ops .label { font-size: 13px; color: var(--gray-600); font-weight: 600; }
.batch-ops .stats-info { margin-left: auto; display: flex; gap: 12px; font-size: 13px; color: var(--gray-600); }
.batch-ops .stats-info .primary { color: var(--primary); }
.family-cards { display: flex; flex-direction: column; gap: 12px; }
.btn { padding: 7px 14px; border: 1px solid var(--gray-300); border-radius: 6px; background: var(--bg-card); color: var(--gray-700); font-size: 13px; cursor: pointer; transition: all 0.15s; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.btn:hover { background: var(--gray-50); border-color: var(--gray-400); }
.btn:active { transform: translateY(1px); }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-sm { padding: 4px 10px; font-size: 12px; }
</style>
