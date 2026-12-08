<script setup lang="ts">
import { ref, watch } from 'vue'
import { GENDER_OPTIONS } from '../../../shared/types/constant'
import type { DormBuilding } from '../../../shared/types/common'

const props = defineProps<{
  visible: boolean
  building?: DormBuilding | null
  isEdit: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', data: { name: string; floorCount: number; gender: string; remark: string }): void
}>()

const form = ref({ name: '', floorCount: 4, gender: '男', remark: '' })

watch(function() { return props.visible }, function(v) {
  if (v) {
    if (props.building) {
      form.value = {
        name: props.building.name,
        floorCount: props.building.floorCount,
        gender: props.building.gender,
        remark: props.building.remark
      }
    } else {
      form.value = { name: '', floorCount: 4, gender: '男', remark: '' }
    }
  }
}, { immediate: true })

function onSave() {
  if (!form.value.name.trim()) return
  emit('save', {
    name: form.value.name.trim(),
    floorCount: form.value.floorCount,
    gender: form.value.gender,
    remark: form.value.remark
  })
}
</script>

<template>
  <div class="edit-overlay" :class="{ show: props.visible }" @click="emit('close')">
    <div class="edit-dialog" @click.stop>
      <div class="dialog-header">
        <h3>{{ props.isEdit ? '编辑楼栋' : '新建楼栋' }}</h3>
        <button class="close-btn" @click="emit('close')">&times;</button>
      </div>
      <div class="dialog-body">
        <div class="form-row">
          <label>楼名</label>
          <input type="text" v-model="form.name" placeholder="如：1号楼">
        </div>
        <div class="form-row">
          <label>楼层数</label>
          <input type="number" v-model.number="form.floorCount" min="1" max="20">
        </div>
        <div class="form-row">
          <label>性别</label>
          <select v-model="form.gender">
            <option v-for="g in GENDER_OPTIONS" :key="g" :value="g">{{ g }}</option>
          </select>
        </div>
        <div class="form-row">
          <label>备注</label>
          <input type="text" v-model="form.remark" placeholder="可选">
        </div>
      </div>
      <div class="dialog-footer">
        <button class="btn-cancel" @click="emit('close')">取消</button>
        <button class="btn-save" @click="onSave" :disabled="!form.name.trim()">保存</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.edit-overlay { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.4); z-index: 1000; display: flex; align-items: center; justify-content: center; opacity: 0; pointer-events: none; transition: opacity 0.2s; }
.edit-overlay.show { opacity: 1; pointer-events: auto; }
.edit-dialog { background: var(--bg-card); border-radius: 12px; width: 420px; max-width: 90vw; max-height: 85vh; overflow: hidden; display: flex; flex-direction: column; }
.dialog-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid var(--gray-200); }
.dialog-header h3 { font-size: 16px; font-weight: 600; }
.close-btn { border: none; background: none; font-size: 24px; cursor: pointer; color: var(--gray-400); padding: 0; line-height: 1; }
.dialog-body { padding: 20px; overflow-y: auto; flex: 1; }
.form-row { margin-bottom: 16px; }
.form-row label { display: block; font-size: 13px; font-weight: 500; margin-bottom: 6px; color: var(--gray-600); }
.form-row input, .form-row select { width: 100%; padding: 8px 12px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; box-sizing: border-box; }
.dialog-footer { display: flex; justify-content: flex-end; gap: 10px; padding: 16px 20px; border-top: 1px solid var(--gray-200); }
.btn-cancel, .btn-save { padding: 8px 20px; border-radius: 6px; font-size: 14px; cursor: pointer; border: none; }
.btn-cancel { background: var(--gray-100); color: var(--gray-600); }
.btn-save { background: #3b82f6; color: white; }
.btn-save:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
