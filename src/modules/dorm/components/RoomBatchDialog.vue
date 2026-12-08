<script setup lang="ts">
import { ref, watch } from 'vue'
import type { DormBuilding } from '../../../shared/types/common'

const props = defineProps<{
  visible: boolean
  building: DormBuilding | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'batchAdd', data: { floor: number; 起始房号: number; 房间数: number; bedsPerRoom: number }): void
}>()

const form = ref({ floor: 1, 起始房号: 1, 房间数: 4, bedsPerRoom: 6 })

watch(function() { return props.visible }, function(v) {
  if (v) {
    form.value = { floor: 1, 起始房号: 1, 房间数: 4, bedsPerRoom: 6 }
  }
}, { immediate: true })

function onSave() {
  emit('batchAdd', {
    floor: form.value.floor,
    起始房号: form.value.起始房号,
    房间数: form.value.房间数,
    bedsPerRoom: form.value.bedsPerRoom
  })
}
</script>

<template>
  <div class="edit-overlay" :class="{ show: props.visible }" @click="emit('close')">
    <div class="edit-dialog" @click.stop>
      <div class="dialog-header">
        <h3>批量生成房间 — {{ building?.name }}</h3>
        <button class="close-btn" @click="emit('close')">&times;</button>
      </div>
      <div class="dialog-body">
        <div class="form-row">
          <label>楼层</label>
          <input type="number" v-model.number="form.floor" min="1" :max="building?.floorCount || 10">
        </div>
        <div class="form-row">
          <label>起始房间号</label>
          <input type="number" v-model.number="form.起始房号" min="1">
        </div>
        <div class="form-row">
          <label>房间数</label>
          <input type="number" v-model.number="form.房间数" min="1" max="50">
        </div>
        <div class="form-row">
          <label>每房床位数</label>
          <input type="number" v-model.number="form.bedsPerRoom" min="1" max="12">
        </div>
        <div class="hint">
          将在 {{ building?.name }} 第 {{ form.floor }} 层生成 {{ form.房间数 }} 个房间，
          房间号 {{ form.起始房号 }} - {{ form.起始房号 + form.房间数 - 1 }}，
          每间 {{ form.bedsPerRoom }} 个床位
        </div>
      </div>
      <div class="dialog-footer">
        <button class="btn-cancel" @click="emit('close')">取消</button>
        <button class="btn-save" @click="onSave">生成</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.edit-overlay { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.4); z-index: 1000; display: flex; align-items: center; justify-content: center; opacity: 0; pointer-events: none; transition: opacity 0.2s; }
.edit-overlay.show { opacity: 1; pointer-events: auto; }
.edit-dialog { background: var(--bg-card); border-radius: 12px; width: 420px; max-width: 90vw; }
.dialog-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid var(--gray-200); }
.dialog-header h3 { font-size: 15px; font-weight: 600; }
.close-btn { border: none; background: none; font-size: 24px; cursor: pointer; color: var(--gray-400); padding: 0; line-height: 1; }
.dialog-body { padding: 20px; }
.form-row { margin-bottom: 14px; }
.form-row label { display: block; font-size: 13px; font-weight: 500; margin-bottom: 6px; color: var(--gray-600); }
.form-row input { width: 100%; padding: 8px 12px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; box-sizing: border-box; }
.hint { font-size: 12px; color: var(--gray-500); background: var(--gray-50); padding: 10px 12px; border-radius: 6px; line-height: 1.6; }
.dialog-footer { display: flex; justify-content: flex-end; gap: 10px; padding: 16px 20px; border-top: 1px solid var(--gray-200); }
.btn-cancel, .btn-save { padding: 8px 20px; border-radius: 6px; font-size: 14px; cursor: pointer; border: none; }
.btn-cancel { background: var(--gray-100); color: var(--gray-600); }
.btn-save { background: #3b82f6; color: white; }
</style>
