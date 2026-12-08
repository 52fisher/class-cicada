<script setup lang="ts">
import { ref, computed } from 'vue'
import type { FamilyMember, Student } from '../../shared/types/student'
import { getRelationOptions, HEALTH_OPTIONS } from '../../shared/types/constant'
import { useStudentStore } from '../../shared/store/useStudentStore'

const props = defineProps<{
  member: FamilyMember
  index: number
  gender: string
}>()

const store = useStudentStore()
const collapsed = ref(!props.member.name && props.index > 1)

const initial = computed(function() { return props.member.name ? props.member.name.charAt(0) : '?' })
const hasData = computed(function() { return !!props.member.name })
const relationOptions = computed(function() { return getRelationOptions(props.gender) })

function toggle() {
  collapsed.value = !collapsed.value
}

function updateField(field: keyof FamilyMember, value: string) {
  store.updateMemberField(props.index, field as string, value)
}
</script>

<template>
  <div class="family-card" :class="{ collapsed }">
    <div class="family-card-header" @click="toggle">
      <div class="member-icon">{{ initial }}</div>
      <span class="member-name">{{ hasData ? member.name : '家庭成员 ' + (index + 1) }}</span>
      <span v-if="member.relation" class="member-relation">{{ member.relation }}</span>
      <span class="toggle-btn">▼</span>
    </div>
    <div class="family-card-body">
      <div class="form-grid">
        <div class="form-field">
          <label>姓名</label>
          <input type="text" :value="member.name || ''" @change="updateField('name', ($event.target as HTMLInputElement).value)">
        </div>
        <div class="form-field">
          <label>年龄</label>
          <input type="number" :value="member.age || ''" @change="updateField('age', ($event.target as HTMLInputElement).value)">
        </div>
        <div class="form-field">
          <label>与学生关系</label>
          <select @change="updateField('relation', ($event.target as HTMLSelectElement).value)">
            <option value="">请选择</option>
            <option v-for="o in relationOptions" :key="o" :value="o" :selected="member.relation === o">{{ o }}</option>
          </select>
        </div>
        <div class="form-field form-field-full">
          <label>工作（学习）单位</label>
          <input type="text" :value="member.workUnit || ''" @change="updateField('workUnit', ($event.target as HTMLInputElement).value)">
        </div>
        <div class="form-field">
          <label>职业</label>
          <input type="text" :value="member.occupation || ''" @change="updateField('occupation', ($event.target as HTMLInputElement).value)" list="profession-list">
        </div>
        <div class="form-field">
          <label>年收入（元）</label>
          <input type="number" :value="member.annualIncome || ''" @change="updateField('annualIncome', ($event.target as HTMLInputElement).value)">
        </div>
        <div class="form-field">
          <label>健康状况</label>
          <select @change="updateField('health', ($event.target as HTMLSelectElement).value)">
            <option value="">请选择</option>
            <option v-for="o in HEALTH_OPTIONS" :key="o" :value="o" :selected="member.health === o">{{ o }}</option>
          </select>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.family-card { background: var(--bg-card); border: 1px solid var(--gray-200); border-radius: 8px; overflow: hidden; }
.family-card-header { padding: 10px 14px; background: var(--gray-50); display: flex; align-items: center; gap: 10px; cursor: pointer; user-select: none; }
.family-card-header .member-icon { width: 32px; height: 32px; border-radius: 50%; background: var(--primary-light); color: var(--primary); display: flex; align-items: center; justify-content: center; font-size: 14px; font-weight: 700; }
.family-card-header .member-name { font-weight: 600; font-size: 14px; flex: 1; }
.family-card-header .member-relation { font-size: 12px; color: var(--gray-500); padding: 2px 8px; background: var(--gray-100); border-radius: 10px; }
.family-card-header .toggle-btn { color: var(--gray-400); transition: transform 0.2s; }
.family-card.collapsed .toggle-btn { transform: rotate(-90deg); }
.family-card-body { padding: 16px; display: block; }
.family-card.collapsed .family-card-body { display: none; }
.form-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 14px; }
.form-field { display: flex; flex-direction: column; gap: 4px; }
.form-field label { font-size: 12px; font-weight: 600; color: var(--gray-600); }
.form-field input, .form-field select { padding: 7px 10px; border: 1px solid var(--gray-300); border-radius: 5px; font-size: 13px; outline: none; transition: border-color 0.15s; }
.form-field input:focus, .form-field select:focus { border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-light); }
.form-field-full { grid-column: 1 / -1; }

@media (max-width: 768px) {
  .form-grid { grid-template-columns: 1fr; }
}
</style>
