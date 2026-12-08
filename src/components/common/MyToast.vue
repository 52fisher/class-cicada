<script setup lang="ts">
import { useStudentStore } from '../../shared/store/useStudentStore'

const store = useStudentStore()
</script>

<template>
  <div class="toast" :class="{ show: store.toastVisible, success: store.toastType === 'success', error: store.toastType === 'error', info: store.toastType === 'info' }">
    {{ store.toastMessage }}
  </div>
</template>

<style scoped>
.toast {
  position: fixed;
  top: 70px;
  right: 20px;
  padding: 12px 20px;
  background: var(--gray-800);
  color: white;
  border-radius: 6px;
  font-size: 13px;
  z-index: 9999;
  opacity: 0;
  transform: translateX(100px);
  transition: all 0.3s;
  max-width: 400px;
}
.toast.show { opacity: 1; transform: translateX(0); }
.toast.success { background: var(--success); }
.toast.error { background: var(--danger); }
.toast.info { background: var(--info); }
</style>
