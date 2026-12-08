<script setup lang="ts">
/**
 * 奖状管理页面壳：批次列表 / 批次详情 / 模板列表 / 模板编辑器
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useAwardStore } from './store/useAwardStore'
import { pushBackHandler } from '../../shared/utils/nativeShell'
import AwardBatchList from './components/AwardBatchList.vue'
import AwardTemplateList from './components/AwardTemplateList.vue'
import AwardTemplateEditor from './components/AwardTemplateEditor.vue'
import AwardDetail from './components/AwardDetail.vue'

const store = useAwardStore()

type View = 'batches' | 'detail' | 'templates' | 'editor'
const view = ref<View>('batches')
const batchId = ref('')
const tplId = ref('')
/** 编辑器来源：从模板列表进还是从批次详情进，决定保存后回到哪 */
const editorOrigin = ref<'templates' | 'detail'>('templates')

let unregisterBack: (() => void) | null = null

onMounted(function() {
  if (store.templates.length === 0) store.init()
  store.startAutoSave()
  // 安卓返回键：详情/模板/编辑器先退回上一级，批次列表则交还给路由（回首页）
  unregisterBack = pushBackHandler(function() {
    if (view.value === 'detail' || view.value === 'templates') {
      backToList()
      return true
    }
    if (view.value === 'editor') {
      leaveEditor()
      return true
    }
    return false
  })
})

onBeforeUnmount(function() {
  store.stopAutoSave()
  if (unregisterBack) { unregisterBack(); unregisterBack = null }
})

function openBatch(id: string) {
  batchId.value = id
  view.value = 'detail'
}

function backToList() {
  view.value = 'batches'
  batchId.value = ''
}

function openTemplates() {
  view.value = 'templates'
}

function openEditor(id: string) {
  editorOrigin.value = 'templates'
  tplId.value = id
  view.value = 'editor'
}

function createTemplate() {
  const t = store.createTemplate()
  editorOrigin.value = 'templates'
  tplId.value = t.id
  view.value = 'editor'
}

function openEditorFromDetail(id: string) {
  editorOrigin.value = 'detail'
  tplId.value = id
  view.value = 'editor'
}

function leaveEditor() {
  view.value = editorOrigin.value === 'detail' ? 'detail' : 'templates'
}
</script>

<template>
  <div class="award-page">
    <AwardBatchList
      v-if="view === 'batches'"
      @open="openBatch"
      @templates="openTemplates"
    />

    <AwardDetail
      v-else-if="view === 'detail' && batchId"
      :batch-id="batchId"
      @back="backToList"
      @edit-template="openEditorFromDetail"
    />

    <AwardTemplateList
      v-else-if="view === 'templates'"
      @edit="openEditor"
      @create="createTemplate"
      @close="backToList"
    />

    <AwardTemplateEditor
      v-else-if="view === 'editor' && tplId"
      :template-id="tplId"
      @saved="leaveEditor"
      @close="leaveEditor"
    />
  </div>
</template>

<style scoped>
.award-page {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-page);
  overflow: hidden;
}
</style>
