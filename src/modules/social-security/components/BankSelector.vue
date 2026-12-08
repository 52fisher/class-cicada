<script setup lang="ts">
import { ref, watch, onMounted, computed } from 'vue'
import { useBankStore } from '../../../shared/store/useBankStore'
import type { BankBranch } from '../../../shared/types/common'

const props = defineProps<{
  bankName: string
  branchName: string
  branchNumber: string
}>()

const emit = defineEmits<{
  (e: 'update:bankName', v: string): void
  (e: 'update:branchName', v: string): void
  (e: 'update:branchNumber', v: string): void
}>()

const bankStore = useBankStore()

const selectedBank = ref(props.bankName || '')
// 开户行名称 / 行号都是自由输入：系统里没有的网点，用户自己填
// 编辑已有记录时回显，避免让人误以为没保存
const branchName = ref(props.branchName || '')
const branchNumber = ref(props.branchNumber || '')
const searchResults = ref<BankBranch[]>([])
const showResults = ref(false)
const showBankDropdown = ref(false)
const searched = ref(false)

onMounted(async function() {
  await bankStore.loadBankIndex()
  selectedBank.value = props.bankName || ''
  // 编辑已有记录时预取该银行分片，点开「开户行名称」即可立刻出结果
  if (selectedBank.value) bankStore.prefetchBank(selectedBank.value)
})

watch(function() { return props.bankName }, function(v) {
  selectedBank.value = v || ''
  if (v) bankStore.prefetchBank(v)
})
watch(function() { return props.branchName }, function(v) { branchName.value = v || '' })
watch(function() { return props.branchNumber }, function(v) { branchNumber.value = v || '' })

// 银行名过滤列表
const filteredBankNames = computed(function() {
  if (!bankStore.loaded) return []
  const q = selectedBank.value.toLowerCase().trim()
  if (!q) return bankStore.bankNames.slice(0, 100)
  return bankStore.bankNames.filter(function(n) {
    return n.toLowerCase().includes(q)
  }).slice(0, 100)
})

// 银行名输入：自由输入，不再顺手清空已填的开户行/行号（否则边打字边丢内容）
function onBankInput(e: Event) {
  selectedBank.value = (e.target as HTMLInputElement).value
  emit('update:bankName', selectedBank.value)
  showBankDropdown.value = true
}

// 从下拉里明确改选银行，才清空开户行与行号（避免留下别家的网点）
function selectBankName(name: string) {
  selectedBank.value = name
  emit('update:bankName', name)
  showBankDropdown.value = false
  branchName.value = ''
  branchNumber.value = ''
  emit('update:branchName', '')
  emit('update:branchNumber', '')
  searchResults.value = []
  doSearch()
}

// 防抖搜索支行（数据在分片里按需加载，因此是异步的）
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let searchSeq = 0
function onBranchInput(e: Event) {
  branchName.value = (e.target as HTMLInputElement).value
  emit('update:branchName', branchName.value)
  // 关键词变了就先把上一轮结果收起来，避免用户点到的还是旧关键词的项
  searchResults.value = []
  searched.value = false
  showResults.value = false
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(function() {
    doSearch()
  }, 250)
}

async function doSearch() {
  if (!selectedBank.value) {
    searchResults.value = []
    searched.value = false
    return
  }
  const seq = ++searchSeq
  const rows = await bankStore.searchBranches(selectedBank.value, branchName.value)
  if (seq !== searchSeq) return // 已有更新的搜索，丢弃过期结果
  searchResults.value = rows
  searched.value = true
  showResults.value = true
}

function selectBranch(b: BankBranch) {
  branchName.value = b.name
  branchNumber.value = b.branchNumber
  emit('update:branchName', b.name)
  emit('update:branchNumber', b.branchNumber)
  showResults.value = false
}

// 行号自由输入：选中支行会自动填，查不到就手填
function onBranchNumberInput(e: Event) {
  branchNumber.value = (e.target as HTMLInputElement).value
  emit('update:branchNumber', branchNumber.value)
}

// 只在格式不像 CNAPS 行号时提示，不阻止保存
const numberWarn = computed(function() {
  const v = branchNumber.value.trim()
  if (!v) return ''
  return /^\d{12}$/.test(v) ? '' : '行号一般是 12 位数字，确认无误可直接保存'
})

const noMatchHint = computed(function() {
  return searched.value && branchName.value.trim() && searchResults.value.length === 0
})

function onBlurBank() {
  setTimeout(function() { showBankDropdown.value = false }, 200)
}
function onBlurBranch() {
  setTimeout(function() { showResults.value = false }, 200)
}
/** 聚焦时全选，便于直接输入替换（回显的旧值不会变成搜索词的前缀） */
function onFocusBank(e: FocusEvent) {
  const el = e.target as HTMLInputElement
  if (el.value) el.select()
  showBankDropdown.value = true
}
function onFocusBranch(e: FocusEvent) {
  const el = e.target as HTMLInputElement
  if (el.value) el.select()
  if (selectedBank.value) doSearch()
}
</script>

<template>
  <div class="bank-selector">
    <!-- 银行名输入+下拉 -->
    <div class="field-group">
      <label>收款人银行</label>
      <div class="input-wrap">
        <input type="text" class="bank-input" :value="selectedBank"
          @input="onBankInput" @focus="onFocusBank" @blur="onBlurBank"
          placeholder="选择或输入银行名称">
        <div class="dropdown" v-if="showBankDropdown && filteredBankNames.length > 0">
          <div v-for="name in filteredBankNames" :key="name" class="dropdown-item" @click="selectBankName(name)">
            {{ name }}
          </div>
        </div>
      </div>
    </div>

    <!-- 支行名：可搜索，也可直接输入 -->
    <div class="field-group">
      <label>开户行名称</label>
      <div class="input-wrap">
        <input type="text" class="branch-input" :value="branchName"
          @input="onBranchInput" @focus="onFocusBranch" @blur="onBlurBranch"
          :placeholder="selectedBank ? '输入关键词搜索，系统里没有的可直接填写' : '可直接填写开户行全称'">
        <div class="dropdown" v-if="showResults && searchResults.length > 0">
          <div v-for="b in searchResults" :key="b.branchNumber" class="dropdown-item branch-item" @click="selectBranch(b)">
            <span class="branch-name">{{ b.name }}</span>
            <span class="branch-num">{{ b.branchNumber }}</span>
          </div>
        </div>
        <div class="dropdown" v-if="showResults && noMatchHint">
          <div class="dropdown-item no-result">系统里没有匹配的网点，可直接填写名称</div>
        </div>
      </div>
    </div>

    <!-- 行号：可手填 -->
    <div class="field-group">
      <label>开户行行号<span class="num-warn" v-if="numberWarn">{{ numberWarn }}</span></label>
      <input type="text" class="branch-num-input" :class="{ warn: numberWarn }"
        :value="branchNumber" @input="onBranchNumberInput" inputmode="numeric" maxlength="20"
        placeholder="选中支行自动填充，系统没有的可直接填写">
    </div>
  </div>
</template>

<style scoped>
.bank-selector { display: flex; flex-direction: column; gap: 12px; }
.field-group { display: flex; flex-direction: column; gap: 4px; }
.field-group label { font-size: 13px; color: var(--gray-600); font-weight: 500; }
.input-wrap { position: relative; }
input { width: 100%; padding: 7px 10px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; background: var(--bg-card); box-sizing: border-box; }
input:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-light); }
input:disabled { background: var(--gray-100); cursor: not-allowed; }
.branch-num-input { font-family: monospace; }
.branch-num-input.warn { border-color: var(--warning, #e6a23c); }
.num-warn { margin-left: 8px; font-size: 12px; font-weight: 400; color: var(--warning, #e6a23c); }
.dropdown {
  position: absolute; top: 100%; left: 0; right: 0;
  max-height: 240px; overflow-y: auto;
  background: var(--bg-card); border: 1px solid var(--gray-200);
  border-radius: 6px; box-shadow: 0 4px 12px rgba(0,0,0,0.12);
  z-index: 100; margin-top: 4px;
}
.dropdown-item { padding: 8px 12px; cursor: pointer; font-size: 13px; transition: background 0.1s; }
.dropdown-item:hover { background: var(--primary-light); }
.branch-item { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.branch-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.branch-num { color: var(--gray-400); font-size: 12px; font-family: monospace; flex-shrink: 0; }
.no-result { color: var(--gray-400); text-align: center; cursor: default; }
.no-result:hover { background: var(--bg-card); }
</style>