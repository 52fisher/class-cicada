<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useReportStore } from './store/useReportStore'
import { useStudentStore } from '../../shared/store/useStudentStore'
import { useClubStore } from '../club/store/useClubStore'
import { useDormStore } from '../dorm/store/useDormStore'
import { useSocialSecurityStore } from '../social-security/store/useSocialSecurityStore'
import { useHygieneStore } from '../hygiene/store/useHygieneStore'
import { useGradeStore } from '../grade/store/useGradeStore'
import ReportList from './components/ReportList.vue'
import ReportDesigner from './components/ReportDesigner.vue'
import ReportViewer from './components/ReportViewer.vue'

const reportStore = useReportStore()
const studentStore = useStudentStore()
const clubStore = useClubStore()
const dormStore = useDormStore()
const ssStore = useSocialSecurityStore()
const hygStore = useHygieneStore()
const gradeStore = useGradeStore()

/** 页面视图状态机：list=列表；design=设计器；view=查看器 */
const view = ref<'list' | 'design' | 'view'>('list')
const currentId = ref<string | null>(null)

onMounted(function() {
  // 报表实时匹配依赖各模块数据：进入页面时统一初始化（幂等）
  studentStore.init()
  clubStore.init()
  dormStore.init()
  ssStore.init()
  hygStore.init()
  gradeStore.init()
  reportStore.init()
  reportStore.startAutoSave()
})

function onCreate() {
  currentId.value = null
  view.value = 'design'
}
function onEdit(id: string) {
  currentId.value = id
  view.value = 'design'
}
function onView(id: string) {
  currentId.value = id
  view.value = 'view'
}
function onSaved(id: string) {
  currentId.value = id
  view.value = 'view'
}
function onCancel() {
  currentId.value = null
  view.value = 'list'
}
function onBack() {
  currentId.value = null
  view.value = 'list'
}
</script>

<template>
  <div class="report-page">
    <ReportList v-if="view === 'list'" @view="onView" @edit="onEdit" @create="onCreate" />
    <ReportDesigner v-else-if="view === 'design'" :report-id="currentId" @saved="onSaved" @cancel="onCancel" />
    <ReportViewer v-else-if="view === 'view' && currentId" :report-id="currentId" @back="onBack" @edit="onEdit" />
  </div>
</template>

<style scoped>
.report-page { height: 100%; overflow: hidden; display: flex; flex-direction: column; }
</style>
