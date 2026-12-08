<script setup lang="ts">
import { useStudentStore } from '../../shared/store/useStudentStore'

const store = useStudentStore()

function onOverlayClick(e: MouseEvent) {
  if ((e.target as HTMLElement).id === 'modal-overlay') {
    store.closeModal()
  }
}
</script>

<template>
  <div class="modal-overlay" :class="{ show: store.modalVisible }" id="modal-overlay" @click="onOverlayClick">
    <div class="modal" v-if="store.modalConfig">
      <h3>{{ store.modalConfig.title }}</h3>
      <div class="modal-body" v-html="store.modalConfig.body"></div>
      <div class="modal-footer" v-html="store.modalConfig.footer"></div>
    </div>
  </div>
</template>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.4);
  z-index: 9998;
  display: none;
  align-items: center;
  justify-content: center;
}
.modal-overlay.show { display: flex; }
.modal {
  background: var(--bg-card);
  border-radius: 10px;
  padding: 24px;
  max-width: 500px;
  width: 90%;
  max-height: 80vh;
  overflow-y: auto;
}
.modal h3 { font-size: 16px; margin-bottom: 16px; }
.modal-body { margin-bottom: 16px; }
.modal-footer { display: flex; gap: 8px; justify-content: flex-end; }
</style>
