<script setup lang="ts">
import { computed } from 'vue'
import { useStudentStore } from '../../shared/store/useStudentStore'
import { useStudentEditor } from '../../composables/useStudentEditor'
import { GENDER_OPTIONS, ETHNIC_OPTIONS, DIFFICULTY_LEVELS } from '../../shared/types/constant'
import { findFamilyInfo } from '../../shared/utils/formatHelper'
import PredictionPanel from './PredictionPanel.vue'

const store = useStudentStore()
const { autoFillBirth, autoFillFromId } = useStudentEditor()

const student = computed(function() { return store.currentStudent })
const idx = computed(function() { return store.currentIndex })
const total = computed(function() { return store.students.length })
const hasPrediction = computed(function() {
  if (!student.value) return false
  return !!findFamilyInfo(student.value.name, store.familyInfo)
})
const canExtractFromId = computed(function() {
  return student.value && student.value.idNumber && student.value.idNumber.length === 18
})

function updateField(field: string, value: string) {
  store.updateField(field as keyof typeof student.value, value)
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

    <!-- 学生基本信息 -->
    <div class="form-section">
      <h3>学生基本信息 <span v-if="hasPrediction" class="badge">有预测数据</span></h3>
      <div class="form-grid">
        <div class="form-field"><label>序号</label><input type="number" :value="student.seq || ''" @change="updateField('seq', ($event.target as HTMLInputElement).value)"></div>
        <div class="form-field"><label>姓名</label><input type="text" :value="student.name || ''" @change="updateField('name', ($event.target as HTMLInputElement).value)"></div>
        <div class="form-field">
          <label>性别</label>
          <select @change="updateField('gender', ($event.target as HTMLSelectElement).value)">
            <option value="">请选择</option>
            <option v-for="o in GENDER_OPTIONS" :key="o" :value="o" :selected="student.gender === o">{{ o }}</option>
          </select>
        </div>
        <div class="form-field">
          <label>民族</label>
          <select @change="updateField('ethnicity', ($event.target as HTMLSelectElement).value)">
            <option value="">请选择</option>
            <option v-for="o in ETHNIC_OPTIONS" :key="o" :value="o" :selected="student.ethnicity === o">{{ o }}</option>
          </select>
        </div>
        <div class="form-field">
          <label>出生年月<span v-if="canExtractFromId" class="pred-hint" @click="autoFillBirth">从身份证提取</span></label>
          <input type="text" :value="student.birthDate || ''" placeholder="YYYY-MM-DD" @change="updateField('birthDate', ($event.target as HTMLInputElement).value)">
        </div>
        <div class="form-field">
          <label>身份证号码<span v-if="canExtractFromId" class="pred-hint" @click="autoFillFromId">自动提取性别和生日</span></label>
          <input type="text" :value="student.idNumber || ''" maxlength="18" @change="updateField('idNumber', ($event.target as HTMLInputElement).value)">
        </div>
        <div class="form-field form-field-full"><label>入学前户籍所在地</label><input type="text" :value="student.formerResidence || ''" @change="updateField('formerResidence', ($event.target as HTMLInputElement).value)"></div>
        <div class="form-field"><label>家长手机号码</label><input type="text" :value="student.guardianPhone || ''" maxlength="11" @change="updateField('guardianPhone', ($event.target as HTMLInputElement).value)"></div>
        <div class="form-field form-field-full"><label>详细通讯地址</label><input type="text" :value="student.address || ''" @change="updateField('address', ($event.target as HTMLInputElement).value)"></div>
      </div>
    </div>

    <!-- 困难认定与资助信息 -->
    <div class="form-section">
      <h3>困难认定与资助信息</h3>
      <div class="form-grid">
        <div class="form-field">
          <label>学生寄宿状态</label>
          <select @change="updateField('boardingStatus', ($event.target as HTMLSelectElement).value)">
            <option value="">请选择</option>
            <option value="寄宿生" :selected="student.boardingStatus === '寄宿生'">寄宿生</option>
            <option value="非寄宿生" :selected="student.boardingStatus === '非寄宿生'">非寄宿生</option>
          </select>
        </div>
        <div class="form-field">
          <label>上一期困难等级认定</label>
          <select @change="updateField('lastDifficultyLevel', ($event.target as HTMLSelectElement).value)">
            <option value="">请选择</option>
            <option v-for="o in DIFFICULTY_LEVELS" :key="o" :value="o" :selected="student.lastDifficultyLevel === o">{{ o }}</option>
          </select>
        </div>
        <div class="form-field"><label>获得资助项目</label><input type="text" :value="student.aidProject || ''" @change="updateField('aidProject', ($event.target as HTMLInputElement).value)"></div>
        <div class="form-field"><label>金额（元）</label><input type="number" :value="student.amount || ''" @change="updateField('amount', ($event.target as HTMLInputElement).value)"></div>
      </div>
    </div>
  </template>
</template>

<style scoped>
.nav-bar { display: flex; justify-content: space-between; align-items: center; padding: 12px 0; }
.nav-bar .student-info { font-size: 14px; color: var(--gray-600); }
.nav-bar .student-info strong { color: var(--gray-800); }
.form-section { background: var(--bg-card); border-radius: 8px; padding: 20px; margin-bottom: 16px; box-shadow: 0 1px 2px rgba(0,0,0,0.04); }
.form-section h3 { font-size: 15px; font-weight: 600; color: var(--gray-700); margin-bottom: 16px; padding-bottom: 8px; border-bottom: 2px solid var(--gray-100); display: flex; align-items: center; gap: 8px; }
.form-section h3 .badge { font-size: 11px; padding: 2px 8px; border-radius: 10px; background: var(--primary-light); color: var(--primary); font-weight: 500; }
.form-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 14px; }
.form-field { display: flex; flex-direction: column; gap: 4px; }
.form-field label { font-size: 12px; font-weight: 600; color: var(--gray-600); }
.form-field label .pred-hint { font-size: 11px; color: var(--info); font-weight: 400; cursor: pointer; margin-left: 6px; }
.form-field label .pred-hint:hover { text-decoration: underline; }
.form-field input, .form-field select { padding: 7px 10px; border: 1px solid var(--gray-300); border-radius: 5px; font-size: 13px; outline: none; transition: border-color 0.15s; }
.form-field input:focus, .form-field select:focus { border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-light); }
.form-field-full { grid-column: 1 / -1; }
.btn { padding: 7px 14px; border: 1px solid var(--gray-300); border-radius: 6px; background: var(--bg-card); color: var(--gray-700); font-size: 13px; cursor: pointer; transition: all 0.15s; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.btn:hover { background: var(--gray-50); border-color: var(--gray-400); }
.btn:active { transform: translateY(1px); }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-sm { padding: 4px 10px; font-size: 12px; }

@media (max-width: 768px) {
  .form-grid { grid-template-columns: 1fr; }
}
</style>
