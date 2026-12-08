<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import type { SocialSecurityCard } from '../../../shared/types/common'
import type { Student } from '../../../shared/types/student'
import { useStudentStore } from '../../../shared/store/useStudentStore'
import { useUIStore } from '../../../shared/store/useUIStore'
import { savePhoto, deletePhoto, getPhoto, fileToBase64 } from '../utils/photoStorage'
import { detectBankByCardNo } from '../../../shared/utils/bankBin'
import BankSelector from './BankSelector.vue'
import ImageEditorDialog from '../../../shared/components/ImageEditorDialog.vue'

const props = defineProps<{
  card: SocialSecurityCard
  visible: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', card: SocialSecurityCard): void
}>()

const studentStore = useStudentStore()
const ui = useUIStore()
const form = ref<SocialSecurityCard>(JSON.parse(JSON.stringify(props.card)))
const photoUrl = ref('')
/** 已点「移除」但尚未保存：只在本地标记，保存时才真正删除（取消即复原） */
const photoRemoved = ref(false)
/** 图片编辑弹窗 */
const editorVisible = ref(false)
const editorSrc = ref('')
/** 卡号识别出的银行名（识别不到为空） */
const detectedBank = ref('')
/** 用户手动选/填过收款人银行：此时卡号识别不得覆盖，否则保存会清掉已选支行 */
const bankManual = ref(false)
let detectTimer: ReturnType<typeof setTimeout> | null = null

/** 识别结果与已选银行不一致（提示，不改数据） */
const detectConflict = computed(function() {
  return !!(detectedBank.value && form.value.bank && detectedBank.value !== form.value.bank)
})

onMounted(async function() {
  if (props.card['hasPhoto']) {
    photoUrl.value = (await getPhoto(props.card.seq)) || ''
  }
  window.addEventListener('paste', onPaste)
  // 老数据只填了卡号没填银行时，打开即可补齐
  if (form.value.account && !form.value.bank) applyBankDetect()
})

onUnmounted(function() {
  window.removeEventListener('paste', onPaste)
  if (detectTimer) clearTimeout(detectTimer)
})

watch(function() { return props.card }, function(c) {
  form.value = JSON.parse(JSON.stringify(c)) as SocialSecurityCard
  detectedBank.value = ''
  bankManual.value = false
  photoRemoved.value = false
  if (detectTimer) { clearTimeout(detectTimer); detectTimer = null }
  if (c['hasPhoto']) {
    getPhoto(c.seq).then(function(p) { if (p) photoUrl.value = p })
  } else {
    photoUrl.value = ''
  }
})

// 从学生数据自动填充
const studentMatchResults = ref<{ student: Student; seq: number }[]>([])
function searchFromStudents() {
  const q = form.value.studentName.trim()
  if (!q) { studentMatchResults.value = []; return }
  studentMatchResults.value = studentStore.students
    .map(function(s, i) { return { student: s, seq: i } })
    .filter(function(item) { return item.student.name.includes(q) })
    .slice(0, 5)
}

function autoFillFromStudent(s: Student) {
  // 使用整体替换确保响应式更新
  form.value = {
    ...form.value,
    studentName: s.name,
    gender: s.gender,
    ethnicity: s.ethnicity,
    idNumber: s.idNumber,
    gradeClass: (s.grade || '八年级') + (s.classNo || '7班')
  }
  studentMatchResults.value = []
}

// 照片上传
async function onPhotoChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  await applyPhotoFile(file)
  input.value = ''   // 允许重复选择同一文件
}

/** 统一处理图片：转 dataURL → 直接进图片编辑器（裁剪/摆正/压缩一步到位） */
async function applyPhotoFile(file: File) {
  try {
    const dataUrl = await fileToBase64(file)
    openEditorWith(dataUrl)
  } catch (err) {
    ui.showToast('图片读取失败: ' + (err as Error).message, 'error')
  }
}

/** 打开图片编辑（给定源图，用于新上传/粘贴） */
function openEditorWith(dataUrl: string) {
  if (!dataUrl) return
  editorSrc.value = dataUrl
  editorVisible.value = true
}

/** 打开图片编辑：裁剪 / 旋转 / 压缩，结果先留在弹窗里，保存时随表单一起落库 */
function openPhotoEditor() {
  if (!photoUrl.value) return
  openEditorWith(photoUrl.value)
}

function onEditorConfirm(dataUrl: string) {
  photoUrl.value = dataUrl
  photoRemoved.value = false
  form.value = { ...form.value, 'hasPhoto': true }
  editorVisible.value = false
}

/** Ctrl+V 粘贴图片（截图 / 复制文件 / 复制网页图片均可） */
async function onPaste(e: ClipboardEvent) {
  const dt = e.clipboardData
  if (!dt) return
  let file: File | null = null
  const items = dt.items ? Array.from(dt.items) : []
  for (const it of items) {
    if (it.kind === 'file' && it.type.indexOf('image') === 0) {
      file = it.getAsFile()
      if (file) break
    }
  }
  if (!file && dt.files && dt.files.length > 0 && dt.files[0].type.indexOf('image') === 0) {
    file = dt.files[0]
  }
  if (!file) return   // 粘贴的是文字/数字，交还输入框默认行为
  e.preventDefault()
  await applyPhotoFile(file)
  ui.showToast('已从剪贴板粘贴照片', 'success')
}

/** 按钮方式：主动读取系统剪贴板（部分浏览器/移动端不支持，失败给提示） */
async function onPasteFromClipboard() {
  try {
    const nav = navigator as Navigator & { clipboard?: { read?: () => Promise<ClipboardItem[]> } }
    if (!nav.clipboard || typeof nav.clipboard.read !== 'function') {
      ui.showToast('当前环境不支持读取剪贴板，请复制图片后按 Ctrl+V 粘贴', 'error')
      return
    }
    const items = await nav.clipboard.read()
    for (const item of items) {
      const type = item.types.find(function(t) { return t.indexOf('image') === 0 })
      if (!type) continue
      const blob = await item.getType(type)
      openEditorWith(await fileToBase64(blob))
      return
    }
    ui.showToast('剪贴板里没有图片，请先复制/截图', 'error')
  } catch (err) {
    ui.showToast('读取剪贴板失败，请改用 Ctrl+V 粘贴：' + (err as Error).message, 'error')
  }
}

/**
 * 移除照片：只做「待移除」标记，不直接写库——否则点取消也会把照片删掉，
 * 破坏单向数据流（弹窗里的操作应当只在保存时提交）。
 */
function onRemovePhoto() {
  photoRemoved.value = true
}

/** 撤销移除，恢复原照片 */
function undoRemovePhoto() {
  photoRemoved.value = false
}

async function onSave() {
  // 只在「还没填银行」时用卡号兜底识别；已有银行（尤其手动选的）绝不覆盖
  if (!form.value.bank && form.value.account) applyBankDetect()
  if (photoRemoved.value) {
    await deletePhoto(form.value.seq)
    form.value = { ...form.value, 'hasPhoto': false }
  } else if (form.value['hasPhoto'] && photoUrl.value) {
    await savePhoto(form.value.seq, photoUrl.value)
  }
  emit('save', JSON.parse(JSON.stringify(form.value)) as SocialSecurityCard)
}

type BankField = 'bank' | 'bankBranch' | 'bankCode'

/** 银行信息回写（字段名必须与 SocialSecurityCard 一致，之前误用中文 key 导致保存无效） */
function onBankChange(field: BankField, value: string) {
  if (field === 'bank') bankManual.value = true   // 用户自己选/填的银行，后续识别不许覆盖
  form.value = { ...form.value, [field]: value }
}

/** ===== 收款人账户 → 自动识别收款人银行 ===== */
function onAccountInput(e: Event) {
  form.value.account = (e.target as HTMLInputElement).value
  if (detectTimer) clearTimeout(detectTimer)
  detectTimer = setTimeout(applyBankDetect, 250)
}

/**
 * BIN 识别：卡号前 6~10 位能唯一确定发卡行。
 * 识别结果与现有银行不同时整组替换，避免残留别家的开户行/行号。
 * 但用户手动选过银行时只提示、不覆盖 —— 否则会把刚选好的支行连同行号一起清掉。
 */
function applyBankDetect() {
  if (detectTimer) { clearTimeout(detectTimer); detectTimer = null }
  const account = form.value.account || ''
  const name = detectBankByCardNo(account)
  detectedBank.value = name
  if (!name) return
  if (form.value.bank === name) return
  if (bankManual.value) return
  form.value = {
    ...form.value,
    bank: name,
    bankBranch: '',
    bankCode: ''
  }
}
</script>

<template>
  <div class="edit-overlay" :class="{ show: props.visible }" @click="emit('close')">
    <div class="edit-dialog" @click.stop>
      <div class="dialog-header">
        <h3>编辑社保卡信息 — {{ form.studentName || ('序号' + form.seq) }}</h3>
        <button class="close-btn" @click="emit('close')">&times;</button>
      </div>

      <div class="dialog-body">
        <!-- 基本信息 -->
        <div class="form-section">
          <h4>基本信息</h4>
          <div class="form-grid">
            <div class="form-row">
              <label>序号</label>
              <input type="number" v-model.number="form.seq">
            </div>
            <div class="form-row">
              <label>学生姓名</label>
              <input type="text" :value="form.studentName" @input="form.studentName = ($event.target as HTMLInputElement).value; searchFromStudents()" placeholder="输入姓名可从学生库匹配">
              <div class="match-list" v-if="studentMatchResults.length > 0">
                <div v-for="item in studentMatchResults" :key="item.seq" class="match-item" @click="autoFillFromStudent(item.student)">
                  {{ item.student.name }} - {{ item.student.gender }} - {{ item.student.ethnicity }}
                </div>
              </div>
            </div>
            <div class="form-row">
              <label>性别</label>
              <select v-model="form.gender">
                <option value="">请选择</option>
                <option value="男">男</option>
                <option value="女">女</option>
              </select>
            </div>
            <div class="form-row">
              <label>民族</label>
              <input type="text" v-model="form.ethnicity">
            </div>
            <div class="form-row">
              <label>学籍号</label>
              <input type="text" v-model="form.idNumber">
            </div>
            <div class="form-row">
              <label>所在年级班级</label>
              <input type="text" v-model="form.gradeClass">
            </div>
          </div>
        </div>

        <!-- 照片 -->
        <div class="form-section">
          <h4>社保卡照片</h4>
          <div class="photo-area">
            <div class="photo-preview" v-if="photoUrl && !photoRemoved">
              <img :src="photoUrl" alt="社保卡照片" title="双击可裁剪 / 旋转 / 压缩" @dblclick="openPhotoEditor">
              <div class="photo-actions">
                <button type="button" class="btn-edit-photo" @click="openPhotoEditor">编辑</button>
                <button type="button" class="btn-remove-photo" @click="onRemovePhoto">移除</button>
              </div>
            </div>
            <div class="photo-removed" v-else-if="photoRemoved">
              <span>已标记移除，保存后生效</span>
              <button type="button" class="btn btn-sm" @click="undoRemovePhoto">撤销移除</button>
            </div>
            <label class="photo-upload" v-else>
              <span>点击上传照片</span>
              <input type="file" accept="image/*" @change="onPhotoChange" hidden>
            </label>
            <div class="photo-extra">
              <button type="button" class="btn btn-sm" @click="onPasteFromClipboard">粘贴剪贴板图片</button>
              <p class="paste-tip">手机截图、微信截图复制后，在本窗口按 <b>Ctrl + V</b> 即可直接粘贴；上传/粘贴后会先进入编辑窗口，可裁剪、摆正、压缩后再确认</p>
            </div>
          </div>
        </div>

        <!-- 银行信息 -->
        <div class="form-section">
          <h4>银行信息</h4>
          <BankSelector
            :bank-name="form.bank"
            :branch-name="form.bankBranch"
            :branch-number="form.bankCode"
            @update:bankName="onBankChange('bank', $event)"
            @update:branchName="onBankChange('bankBranch', $event)"
            @update:branchNumber="onBankChange('bankCode', $event)"
          />
        </div>

        <!-- 其他 -->
        <div class="form-section">
          <div class="form-grid">
            <div class="form-row">
              <label>收款人账户</label>
              <input type="text" :value="form.account" @input="onAccountInput" inputmode="numeric" placeholder="输入社保卡号可自动识别银行">
              <p class="detect-hint" v-if="detectedBank">
                卡号识别：<b>{{ detectedBank }}</b>
                <span class="conflict" v-if="detectConflict">（与已选银行不一致，已保留当前选择）</span>
              </p>
            </div>
            <div class="form-row">
              <label>备注</label>
              <input type="text" v-model="form.remark">
            </div>
          </div>
        </div>
      </div>

      <div class="dialog-footer">
        <button class="btn" @click="emit('close')">取消</button>
        <button class="btn btn-primary" @click="onSave">保存</button>
      </div>
    </div>

    <ImageEditorDialog
      :visible="editorVisible"
      :src="editorSrc"
      mode="photo"
      title="编辑社保卡照片"
      @close="editorVisible = false"
      @confirm="onEditorConfirm"
    />
  </div>
</template>

<style scoped>
.edit-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.4); z-index: 9000; display: none; align-items: center; justify-content: center; }
.edit-overlay.show { display: flex; }
.edit-dialog { background: var(--bg-card); border-radius: 10px; max-width: 640px; width: 90%; max-height: 85vh; overflow-y: auto; }
.dialog-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid var(--gray-200); position: sticky; top: 0; background: var(--bg-card); z-index: 1; }
.dialog-header h3 { font-size: 16px; }
.close-btn { background: none; border: none; font-size: 24px; cursor: pointer; color: var(--gray-400); }
.dialog-body { padding: 20px; }
.form-section { margin-bottom: 20px; }
.form-section h4 { font-size: 14px; color: var(--primary); margin-bottom: 12px; padding-bottom: 6px; border-bottom: 1px solid var(--gray-100); }
.form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.form-row { display: flex; flex-direction: column; gap: 4px; position: relative; }
.form-row label { font-size: 13px; color: var(--gray-600); font-weight: 500; }
.form-row input, .form-row select { padding: 6px 10px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; }
.match-list { position: absolute; top: 100%; left: 0; right: 0; background: var(--bg-card); border: 1px solid var(--gray-200); border-radius: 6px; box-shadow: 0 4px 12px rgba(0,0,0,0.12); z-index: 100; max-height: 160px; overflow-y: auto; }
.match-item { padding: 8px 10px; cursor: pointer; font-size: 13px; }
.match-item:hover { background: var(--primary-light); }
.photo-area { display: flex; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
.photo-extra { display: flex; flex-direction: column; gap: 8px; max-width: 260px; padding-top: 6px; }
.paste-tip { font-size: 12px; line-height: 1.7; color: var(--gray-400); }
.paste-tip b { color: var(--primary); }
.detect-hint { font-size: 12px; color: var(--gray-500); margin-top: 2px; }
.detect-hint b { color: var(--primary); font-weight: 600; }
.detect-hint .conflict { color: var(--warning, #d97706); }
.photo-preview { position: relative; display: inline-block; }
.photo-preview img { max-width: 240px; max-height: 180px; border-radius: 6px; border: 1px solid var(--gray-200); cursor: zoom-in; }
.photo-actions { position: absolute; top: 4px; right: 4px; display: flex; gap: 4px; }
.btn-edit-photo, .btn-remove-photo { color: white; border: none; border-radius: 4px; padding: 4px 8px; font-size: 12px; cursor: pointer; }
.btn-edit-photo { background: rgba(37,99,235,.85); }
.btn-remove-photo { background: rgba(220,38,38,.8); }
.photo-removed { width: 240px; height: 180px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  border: 1px dashed var(--gray-300); border-radius: 8px; background: var(--gray-50); color: var(--gray-500); font-size: 13px; }
.photo-upload { display: flex; align-items: center; justify-content: center; width: 240px; height: 180px; border: 2px dashed var(--gray-300); border-radius: 8px; cursor: pointer; color: var(--gray-400); font-size: 14px; }
.photo-upload:hover { border-color: var(--primary); color: var(--primary); }
.dialog-footer { display: flex; justify-content: flex-end; gap: 10px; padding: 16px 20px; border-top: 1px solid var(--gray-200); position: sticky; bottom: 0; background: var(--bg-card); }
</style>
