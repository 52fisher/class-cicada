<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useHygieneStore } from '../store/useHygieneStore'
import { useUIStore } from '../../../shared/store/useUIStore'
import type { HygieneArea, AreaCategory } from '../store/useHygieneStore'

const props = defineProps<{ visible: boolean; area: HygieneArea | null }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const store = useHygieneStore()
const ui = useUIStore()

const 名称 = ref('')
const 分类 = ref<AreaCategory>('室外')
const 需要人数 = ref(1)
const 岗位分工 = ref('')

const isEdit = computed(function() { return !!props.area })

watch(function() { return props.visible }, function(v) {
  if (v) {
    名称.value = props.area?.name || ''
    分类.value = props.area?.category || '室外'
    需要人数.value = props.area?.requiredCount || 1
    岗位分工.value = props.area?.jobs || ''
  }
})

function save() {
  if (!名称.value.trim()) {
    ui.showToast('请填写区域名称', 'error')
    return
  }
  if (需要人数.value < 1) 需要人数.value = 1
  if (isEdit.value && props.area) {
    store.updateArea(props.area.id, { name: 名称.value.trim(), category: 分类.value, requiredCount: 需要人数.value, jobs: 岗位分工.value.trim() })
    ui.showToast('区域已更新', 'success')
  } else {
    store.addArea(名称.value.trim(), 分类.value, 需要人数.value, 岗位分工.value.trim())
    ui.showToast('区域已创建', 'success')
  }
  emit('close')
}
</script>

<template>
  <div v-if="visible" class="modal-mask" @click.self="emit('close')">
    <div class="modal-panel">
      <div class="modal-head">
        <span class="modal-title">{{ isEdit ? '编辑卫生区域' : '新建卫生区域' }}</span>
        <button class="modal-close" @click="emit('close')">×</button>
      </div>
      <div class="modal-body form">
        <label class="form-row">
          <span class="form-label">区域名称</span>
          <input v-model="名称" placeholder="如：教学楼前、教室、楼道" class="form-input" />
        </label>
        <label class="form-row">
          <span class="form-label">区域分类</span>
          <select v-model="分类" class="form-input">
            <option value="室外">室外</option>
            <option value="室内">室内</option>
          </select>
        </label>
        <label class="form-row">
          <span class="form-label">需要人数</span>
          <input v-model.number="需要人数" type="number" min="1" class="form-input" />
        </label>
        <label class="form-row">
          <span class="form-label">岗位分工</span>
          <input v-model="岗位分工" placeholder="可空，如：扫地、拖地、擦窗、倒垃圾（用顿号/逗号分隔）" class="form-input" />
        </label>
      </div>
      <div class="modal-foot">
        <button class="btn" @click="emit('close')">取消</button>
        <button class="btn btn-primary" @click="save">保存</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modal-mask {
  position: fixed; inset: 0; background: rgba(0,0,0,0.4); z-index: 1000;
  display: flex; align-items: center; justify-content: center;
}
.modal-panel {
  background: var(--bg-card); border-radius: 10px; width: 420px; max-width: 92vw;
  display: flex; flex-direction: column; box-shadow: 0 10px 40px rgba(0,0,0,0.2);
}
.modal-head { display: flex; justify-content: space-between; align-items: center; padding: 14px 18px; border-bottom: 1px solid var(--gray-200); }
.modal-title { font-size: 16px; font-weight: 600; color: var(--gray-800); }
.modal-close { background: none; border: none; font-size: 22px; color: var(--gray-400); cursor: pointer; line-height: 1; }
.modal-body { padding: 18px; }
.form { display: flex; flex-direction: column; gap: 14px; }
.form-row { display: flex; align-items: center; gap: 10px; }
.form-label { width: 76px; font-size: 13px; color: var(--gray-600); text-align: right; flex-shrink: 0; }
.form-input { flex: 1; padding: 7px 10px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; font-family: inherit; }
.form-input:focus { outline: none; border-color: var(--primary); }
.modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--gray-200); }
</style>
