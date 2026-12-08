<script setup lang="ts">
import { ref, watch } from 'vue'
import type { Club } from '../../../shared/types/common'

const props = defineProps<{
  visible: boolean
  club?: Club | null
  isEdit: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', data: { name: string; teacher: string; capacity: number; location: string; remark: string }): void
}>()

const form = ref({ name: '', teacher: '', capacity: 30, location: '', remark: '' })

watch(function() { return props.visible }, function(v) {
  if (v) {
    if (props.club) {
      form.value = {
        name: props.club.name,
        teacher: props.club.teacher,
        capacity: props.club.capacity,
        location: props.club.location,
        remark: props.club.remark
      }
    } else {
      form.value = { name: '', teacher: '', capacity: 30, location: '', remark: '' }
    }
  }
}, { immediate: true })

function onSave() {
  if (!form.value.name.trim()) return
  emit('save', {
    name: form.value.name.trim(),
    teacher: form.value.teacher,
    capacity: form.value.capacity,
    location: form.value.location,
    remark: form.value.remark
  })
}
</script>

<template>
  <div class="edit-overlay" :class="{ show: props.visible }" @click="emit('close')">
    <div class="edit-dialog" @click.stop>
      <div class="dialog-header">
        <h3>{{ props.isEdit ? '编辑社团' : '新建社团' }}</h3>
        <button class="close-btn" @click="emit('close')">&times;</button>
      </div>
      <div class="dialog-body">
        <div class="form-row">
          <label>社团名称</label>
          <input type="text" v-model="form.name" placeholder="如：篮球社">
        </div>
        <div class="form-row">
          <label>负责老师</label>
          <input type="text" v-model="form.teacher">
        </div>
        <div class="form-row">
          <label>容量上限</label>
          <input type="number" v-model.number="form.capacity" min="1" max="200">
        </div>
        <div class="form-row">
          <label>活动地点</label>
          <input type="text" v-model="form.location">
        </div>
        <div class="form-row">
          <label>备注</label>
          <input type="text" v-model="form.remark">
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
.edit-dialog { background: var(--bg-card); border-radius: 12px; width: 420px; max-width: 90vw; }
.dialog-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid var(--gray-200); }
.dialog-header h3 { font-size: 16px; font-weight: 600; }
.close-btn { border: none; background: none; font-size: 24px; cursor: pointer; color: var(--gray-400); padding: 0; line-height: 1; }
.dialog-body { padding: 20px; }
.form-row { margin-bottom: 14px; }
.form-row label { display: block; font-size: 13px; font-weight: 500; margin-bottom: 6px; color: var(--gray-600); }
.form-row input { width: 100%; padding: 8px 12px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; box-sizing: border-box; }
.dialog-footer { display: flex; justify-content: flex-end; gap: 10px; padding: 16px 20px; border-top: 1px solid var(--gray-200); }
.btn-cancel, .btn-save { padding: 8px 20px; border-radius: 6px; font-size: 14px; cursor: pointer; border: none; }
.btn-cancel { background: var(--gray-100); color: var(--gray-600); }
.btn-save { background: #3b82f6; color: white; }
.btn-save:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
