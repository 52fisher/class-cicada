<script setup lang="ts">
/** 奖状模块通用对话框容器（标题 + 内容 + 底部按钮，遮罩点击关闭） */
withDefaults(defineProps<{ title: string; width?: string }>(), { width: '560px' })
const emit = defineEmits<{ (e: 'close'): void }>()
</script>

<template>
  <div class="aw-mask" @click.self="emit('close')">
    <div class="aw-modal" :style="{ width: width }">
      <div class="aw-modal-head">
        <h3>{{ title }}</h3>
        <button class="aw-x" type="button" aria-label="关闭" @click="emit('close')">×</button>
      </div>
      <div class="aw-modal-body"><slot /></div>
      <div v-if="$slots.footer" class="aw-modal-foot"><slot name="footer" /></div>
    </div>
  </div>
</template>

<style scoped>
.aw-mask {
  position: fixed;
  inset: 0;
  background: rgba(16, 24, 40, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1600;
  padding: 16px;
}
.aw-modal {
  max-width: 100%;
  max-height: calc(100vh - 32px);
  background: var(--bg-card);
  color: var(--text);
  border-radius: 10px;
  border: 1px solid var(--border);
  box-shadow: var(--shadow-lg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.aw-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
  flex: none;
}
.aw-modal-head h3 { font-size: 15px; margin: 0; }
.aw-x {
  border: none; background: none; cursor: pointer;
  font-size: 20px; line-height: 1; color: var(--text-light);
  padding: 0 4px;
}
.aw-x:hover { color: var(--danger); }
.aw-modal-body { padding: 14px 16px; overflow: auto; flex: 1 1 auto; }
.aw-modal-foot {
  display: flex; justify-content: flex-end; gap: 8px;
  padding: 10px 16px; border-top: 1px solid var(--border);
  flex: none;
}
</style>
