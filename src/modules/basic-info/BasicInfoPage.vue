<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useStudentStore } from '../../shared/store/useStudentStore'
import { useUIStore } from '../../shared/store/useUIStore'
import { INSURANCE_OPTIONS, GRADE_OPTIONS, FAMILY_MEMBER_MAX } from '../../shared/types/constant'
import { getStudentStatus } from '../../shared/utils/formatHelper'
import { matchQuery } from '../../shared/utils/pinyinSearch'
import type { Student } from '../../shared/types/student'
import { SPECIAL_TAG_CATEGORIES, tagsByCategory, tagNameByCode, normalizeTagCodes, categoryColor, guardianKeywordsByGroup, guardianTextFromCodes, displayTagItems, hasGuardianKeyword } from '../../shared/types/specialTag'
import type { GuardianKeywordGroup } from '../../shared/types/specialTag'
import ColumnFilter from '../../shared/components/common/ColumnFilter.vue'
import FrozenTh from '../../shared/components/common/FrozenTh.vue'
import { useFrozenColumns } from '../../shared/composables/useFrozenColumns'
import { importBasicInfoExcel, exportBasicInfoTemplate, exportBasicInfoExcel } from './utils/basicInfoExcel'

const studentStore = useStudentStore()
const ui = useUIStore()

/** 表格冻结列：默认冻结到姓名列（状态/序号/姓名，第 3 列） */
const headRow = ref<HTMLElement | null>(null)
const tableWrap = ref<HTMLElement | null>(null)
const fc = useFrozenColumns({ storageKey: 'fc_basic_info', defaultCols: 3 })
fc.bind(headRow)

const searchQuery = ref('')
const insuranceFilter = ref('')
const socialSecurityFilter = ref('') // '' = 全部, 'yes' = 已购, 'no' = 未购
const gradeFilter = ref('')
/** 特殊学生标签筛选：'' = 全部学生, '*any' = 任意特殊学生, 其余为具体标签编码 */
const specialTagFilter = ref('')
/** 表头列筛选（Excel 风格）：字段 → 选中值列表（空数组 = 不过滤） */
const colFilters = ref<Record<string, string[]>>({})
const editingStudent = ref<Student | null>(null)
const editingIndex = ref(-1)
const basicFileInput = ref<HTMLInputElement>()

/** 移动端「筛选」折叠开关（桌面端筛选组始终显示，此值不起作用） */
const mobileFilterOpen = ref(false)

/** 单元格原始值：保险列空值统一视为「未购买」，与行内下拉的默认显示保持一致 */
function cellRaw(s: Student, field: string): string {
  const raw = String((s as unknown as Record<string, unknown>)[field] ?? '')
  if (field === 'insurance' && raw.trim() === '') return '未购买'
  return raw
}

/**
 * 应用「除 excludeField 之外」的全部筛选条件，返回候选行。
 * 过滤表用 excludeField=''；各列筛选面板的计数用 excludeField=当前列（该列自己的勾选不压缩自己的候选数量）。
 */
function baseList(excludeField = ''): { s: Student; i: number }[] {
  let list = studentStore.students.map(function(s, i) { return { s, i } })
  const q = searchQuery.value
  if (q.trim()) {
    list = list.filter(function(item) {
      // 支持拼音首字母：如 "abdl" 匹配 "阿不都拉"
      return matchQuery(q, item.s.name, item.s.idNumber, item.s.seq)
    })
  }
  if (insuranceFilter.value) {
    list = list.filter(function(item) {
      return (item.s.insurance || '未购买') === insuranceFilter.value
    })
  }
  if (socialSecurityFilter.value === 'yes') {
    list = list.filter(function(item) { return item.s.socialSecurity && item.s.socialSecurity.trim() })
  } else if (socialSecurityFilter.value === 'no') {
    list = list.filter(function(item) { return !item.s.socialSecurity || !item.s.socialSecurity.trim() })
  }
  if (gradeFilter.value) {
    list = list.filter(function(item) { return item.s.grade === gradeFilter.value })
  }
  // 特殊学生标签筛选（'' = 全部；'*any' = 任意特殊学生；具体编码 = 精确标签）
  if (specialTagFilter.value === '*any') {
    list = list.filter(function(item) { return (item.s.specialTags || []).length > 0 })
  } else if (specialTagFilter.value) {
    list = list.filter(function(item) { return (item.s.specialTags || []).includes(specialTagFilter.value) })
  }
  // 表头列筛选（Excel 风格）
  const activeFields = Object.keys(colFilters.value).filter(function(f) { return f !== excludeField && colFilterActive(f) })
  if (activeFields.length > 0) {
    list = list.filter(function(item) {
      return activeFields.every(function(f) { return passesColFilter(item.s, f) })
    })
  }
  return list
}

/** 生成某列的全部不同值 + 该项在当前其他筛选条件下的行数（供 ColumnFilter 显示"(n)"） */
function colValues(field: string, fallback = '(空)'): { display: string; raw: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const item of baseList(field)) {
    const raw = cellRaw(item.s, field)
    counts.set(raw, (counts.get(raw) || 0) + 1)
  }
  const seen = new Map<string, string>()
  for (const s of studentStore.students) {
    const raw = cellRaw(s, field)
    const display = raw.trim() === '' ? fallback : raw
    if (!seen.has(display)) seen.set(display, raw)
  }
  return Array.from(seen.entries()).sort(function(a, b) {
    if (a[1] === '' ) return 1
    if (b[1] === '') return -1
    return String(a[0]).localeCompare(String(b[0]), 'zh-Hans-CN')
  }).map(function(e) { return { display: e[0], raw: e[1], count: counts.get(e[1]) || 0 } })
}

/** 四个表头筛选列的选项（含人数），一次性计算并缓存 */
const filterOptions = computed(function() {
  return {
    gender: colValues('gender'),
    ethnicity: colValues('ethnicity'),
    insurance: colValues('insurance', '未购买'),
    socialSecurity: colValues('socialSecurity')
  }
})

/** 当前生效的筛选条件数量（移动端筛选按钮上的角标） */
const activeFilterCount = computed(function() {
  let n = 0
  if (insuranceFilter.value) n++
  if (socialSecurityFilter.value) n++
  if (gradeFilter.value) n++
  if (specialTagFilter.value) n++
  for (const k of Object.keys(colFilters.value)) {
    if (colFilterActive(k)) n++
  }
  return n
})

/** 判断某列当前是否有筛选 */
function colFilterActive(field: string): boolean {
  const v = colFilters.value[field]
  return Array.isArray(v) && v.length > 0
}

/** 单元格是否命中某列的筛选（空值项在筛选选中了空值时通过；保险空值按「未购买」口径） */
function passesColFilter(s: Student, field: string): boolean {
  const v = colFilters.value[field]
  if (!Array.isArray(v) || v.length === 0) return true
  const raw = cellRaw(s, field)
  if (v.includes(raw)) return true
  // 兼容旧版选择：保险列早期把空值保存为 ''，现在口径统一为「未购买」
  if (field === 'insurance' && raw === '未购买' && v.includes('')) return true
  return false
}

/** 导入统一基础信息表（含家庭基本信息，允许留空） */
function onImportBasicClick() { basicFileInput.value?.click() }

async function onBasicFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    if (!confirm('导入将替换当前全部学生信息（含家庭信息），是否继续？')) { input.value = ''; return }
    const data = await importBasicInfoExcel(file)
    // 家庭信息保护：导入表中若缺少家庭成员列（全部为空），保留现有学生的家庭成员，防止误删
    const existing = new Map<string, Student>()
    studentStore.students.forEach(function(s) { if (s.idNumber) existing.set(s.idNumber, s) })
    data.students.forEach(function(s) {
      const hasMember = Array.isArray(s.familyMembers) && s.familyMembers.length > 0
      if (!hasMember) {
        const old = existing.get(s.idNumber)
        if (old && Array.isArray(old.familyMembers) && old.familyMembers.length > 0) {
          s.familyMembers = old.familyMembers.slice()
        }
      }
      // 特殊学生标签保护：导入表未含"特殊学生标签"列（旧模板）时保留现有标签，防止误清
      if (!data.hasSpecialTagColumn) {
        const old = existing.get(s.idNumber)
        if (old && Array.isArray(old.specialTags) && old.specialTags.length > 0) {
          s.specialTags = old.specialTags.slice()
        }
      }
    })
    studentStore.setAllData(data)
    ui.showToast('已导入 ' + data.students.length + ' 名学生（含家庭信息）', 'success')
  } catch(err) {
    ui.showToast('导入失败：' + (err as Error).message, 'error')
  }
  input.value = ''
}

onMounted(function() {
  // 切换到本页面时重新加载学生数据（可能其他模块修改了数据）
  studentStore.init()
})

const filteredList = computed(function() {
  return baseList('')
})

const stats = computed(function() {
  const total = studentStore.students.length
  const hasInsurance = studentStore.students.filter(function(s) {
    return s.insurance && s.insurance !== '未购买'
  }).length
  const hasSocialSecurity = studentStore.students.filter(function(s) {
    return s.socialSecurity && s.socialSecurity.trim()
  }).length
  const specialCount = studentStore.students.filter(function(s) {
    return (s.specialTags || []).length > 0
  }).length
  return { total, hasInsurance, hasSocialSecurity, specialCount }
})

function openEdit(s: Student, i: number) {
  editingStudent.value = JSON.parse(JSON.stringify(s)) as Student
  // 特殊学生标签：深拷贝并补齐默认空数组（保证模板中 specialTags 恒为数组）
  editingStudent.value.specialTags = Array.isArray(editingStudent.value.specialTags)
    ? editingStudent.value.specialTags.slice()
    : []
  // 补齐家庭成员到6组，方便维护父母信息（与学生关系以"父/母"开头）；保存时仅保留非空成员
  const members = editingStudent.value.familyMembers || []
  // for (let k = members.length; k < FAMILY_MEMBER_MAX; k++) {
  //   members.push({ 'name': '', 'age': '', 'relation': '', 'workUnit': '', 'occupation': '', 'annualIncome': '', 'health': '' })
  // }
  //需要设置一个表头，用于显示家庭成员的字段
  editingStudent.value.familyMembers = members
  editingIndex.value = i
}

function saveEdit() {
  if (!editingStudent.value || editingIndex.value < 0) return
  // 家庭成员仅保留非空记录（任一字段有值即保留；兼容中英文 key 两态，防止误删真实成员）
  editingStudent.value.familyMembers = editingStudent.value.familyMembers.filter(function(m) {
    const rec = m as unknown as Record<string, unknown>
    return Object.values(rec).some(function(v) { return String(v ?? '').trim() !== '' })
  })
  // 特殊学生标签：去重 + 剔除非法编码（统计口径只认标准标签库）
  editingStudent.value.specialTags = normalizeTagCodes(editingStudent.value.specialTags)
  studentStore.students[editingIndex.value] = editingStudent.value
  studentStore.triggerAutoSave()
  editingStudent.value = null
  editingIndex.value = -1
  ui.showToast('学生信息已保存', 'success')
}

/** 编辑对话框内点击切换标签（多标签叠加；不写库，随保存统一落盘） */
function toggleTag(code: string) {
  if (!editingStudent.value) return
  const tags = editingStudent.value.specialTags || (editingStudent.value.specialTags = [])
  const i = tags.indexOf(code)
  if (i >= 0) tags.splice(i, 1)
  else tags.push(code)
}

/**
 * 监护类关键词点选（分组内单选，跨组叠加；点击已选项=取消该组选择）：
 * 基础状态最多 1、抚养方/后续状态各最多 1；同组新选先移除旧选，保证拼接唯一。
 */
function toggleGuardianKeyword(group: GuardianKeywordGroup, code: string) {
  if (!editingStudent.value) return
  const tags = editingStudent.value.specialTags || (editingStudent.value.specialTags = [])
  // 记录点击项原本是否已选中（用于取消语义）
  const wasSelected = tags.includes(code)
  // 先移除同组已选关键词（单选语义）
  for (const k of guardianKeywordsByGroup(group)) {
    const i = tags.indexOf(k.code)
    if (i >= 0) tags.splice(i, 1)
  }
  // 点击已选项 = 取消；点击未选项 = 选中
  if (!wasSelected) tags.push(code)
}

/** 当前编辑学生监护类某组是否已选某关键词（模板用） */
function hasGuardianKw(group: GuardianKeywordGroup, code: string): boolean {
  if (!editingStudent.value) return false
  // 校验该关键词确属指定组，防止跨组误亮（数据层已有归一化，防御脏数据）
  const kw = guardianKeywordsByGroup(group).find(function(k) { return k.code === code })
  return !!kw && hasGuardianKeyword(editingStudent.value.specialTags, code)
}

/** 监护类组合实时预览（如"离异-随父"；未选基础状态显示占位） */
const guardianPreview = computed(function() {
  return guardianTextFromCodes(editingStudent.value?.specialTags)
})

/** 当前编辑学生是否已选中某标签（模板用；specialTags 恒为数组，兜底防御） */
function hasTag(code: string): boolean {
  return !!editingStudent.value && (editingStudent.value.specialTags || []).includes(code)
}

/** 标签徽标配色（按标签类别，日/夜主题通用） */
function chipStyle(code: string): Record<string, string> {
  const c = categoryColor(code)
  return { background: c.bg, color: c.fg, borderColor: c.fg }
}

function cancelEdit() {
  editingStudent.value = null
  editingIndex.value = -1
}

/** 跳转困难认定页完善家庭信息：先关闭编辑对话框再跳转 */
function goDifficulty() {
  cancelEdit()
  window.location.hash = '#/difficulty'
}

function inlineUpdate(student: Student, field: keyof Student, value: string) {
  ;(student as unknown as Record<string, unknown>)[field as string] = value
  studentStore.triggerAutoSave()
}

/** 导出完整基础信息表（含家庭成员与家庭基本信息，与导入形成闭环，家庭信息不丢失） */
async function exportExcel() {
  const total = studentStore.students.length
  if (total === 0) {
    ui.showToast('暂无学生数据可导出', 'error')
    return
  }
  await exportBasicInfoExcel(studentStore.students)
  ui.showToast('已导出 ' + total + ' 条完整基础信息', 'success')
}

function statusColor(s: Student): string {
  const st = getStudentStatus(s)
  if (st === 'complete') return 'var(--success)'
  if (st === 'partial') return 'var(--warning)'
  return 'var(--gray-300)'
}
</script>

<template>
  <div class="basic-info-page">
    <!-- 工具栏 -->
    <div class="toolbar">
      <input class="search-input" type="text" placeholder="搜索姓名/身份证/序号（支持拼音首字母）..." v-model="searchQuery">
      <button class="btn filter-toggle" @click="mobileFilterOpen = !mobileFilterOpen">
        筛选<span v-if="activeFilterCount" class="filter-badge">{{ activeFilterCount }}</span>
        <span class="caret" :class="{ up: mobileFilterOpen }">▾</span>
      </button>
      <div class="filter-group" :class="{ 'mobile-open': mobileFilterOpen }">
        <select v-model="insuranceFilter" class="filter-select">
          <option value="">全部保险</option>
          <option v-for="opt in INSURANCE_OPTIONS" :key="opt" :value="opt">{{ opt }}</option>
        </select>
        <select v-model="socialSecurityFilter" class="filter-select">
          <option value="">全部社保</option>
          <option value="yes">已购社保</option>
          <option value="no">未购社保</option>
        </select>
        <select v-model="gradeFilter" class="filter-select">
          <option value="">全部年级</option>
          <option v-for="g in GRADE_OPTIONS" :key="g" :value="g">{{ g }}</option>
        </select>
        <select v-model="specialTagFilter" class="filter-select tag-filter-select">
          <option value="">全部学生</option>
          <option value="*any">★ 特殊学生（任意标签）</option>
          <optgroup v-for="cat in SPECIAL_TAG_CATEGORIES" :key="cat.code" :label="cat.name">
            <template v-if="cat.code === 'guardian'">
              <option v-for="k in guardianKeywordsByGroup('base')" :key="k.code" :value="k.code">基础·{{ k.name }}</option>
              <option v-for="k in guardianKeywordsByGroup('follow')" :key="k.code" :value="k.code">抚养·{{ k.name }}</option>
              <option v-for="k in guardianKeywordsByGroup('after')" :key="k.code" :value="k.code">后续·{{ k.name }}</option>
            </template>
            <template v-else>
              <option v-for="t in tagsByCategory(cat.code)" :key="t.code" :value="t.code">{{ t.name }}</option>
            </template>
          </optgroup>
        </select>
      </div>
      <div class="spacer"></div>
      <div class="action-group">
        <button class="btn" @click="onImportBasicClick">导入基础信息表</button>
        <button class="btn" @click="exportBasicInfoTemplate">下载填写模板</button>
        <button class="btn btn-primary" @click="exportExcel">导出基础信息表</button>
      </div>
      <input ref="basicFileInput" type="file" accept=".xlsx,.xls" style="display:none" @change="onBasicFileChange">
    </div>

    <!-- 统计 -->
    <div class="stats-bar">
      <span>共 {{ stats.total }} 人</span>
      <span class="sep">|</span>
      <span>已购保险 {{ stats.hasInsurance }} 人</span>
      <span class="sep">|</span>
      <span>已购社保 {{ stats.hasSocialSecurity }} 人</span>
      <span class="sep">|</span>
      <span>特殊学生 {{ stats.specialCount }} 人</span>
      <span class="sep">|</span>
      <span>当前筛选 {{ filteredList.length }} 人</span>
    </div>

    <!-- 学生表格 -->
    <div class="table-wrap" ref="tableWrap">
      <table class="data-table">
        <thead>
          <tr ref="headRow">
            <FrozenTh :index="0" :frozen="fc.isFrozen(0)" :boundary="fc.isBoundary(0)" :styleObj="fc.colStyle(0)" @toggle="fc.toggle">状态</FrozenTh>
            <FrozenTh :index="1" :frozen="fc.isFrozen(1)" :boundary="fc.isBoundary(1)" :styleObj="fc.colStyle(1)" @toggle="fc.toggle">序号</FrozenTh>
            <FrozenTh :index="2" :frozen="fc.isFrozen(2)" :boundary="fc.isBoundary(2)" :styleObj="fc.colStyle(2)" @toggle="fc.toggle">姓名</FrozenTh>
            <FrozenTh :index="3" :frozen="fc.isFrozen(3)" :boundary="fc.isBoundary(3)" :styleObj="fc.colStyle(3)" @toggle="fc.toggle">性别<ColumnFilter label="性别" :values="filterOptions.gender" v-model="colFilters['gender']" /></FrozenTh>
            <FrozenTh :index="4" :frozen="fc.isFrozen(4)" :boundary="fc.isBoundary(4)" :styleObj="fc.colStyle(4)" @toggle="fc.toggle">民族<ColumnFilter label="民族" :values="filterOptions.ethnicity" v-model="colFilters['ethnicity']" /></FrozenTh>
            <FrozenTh :index="5" :frozen="fc.isFrozen(5)" :boundary="fc.isBoundary(5)" :styleObj="fc.colStyle(5)" @toggle="fc.toggle">出生年月</FrozenTh>
            <FrozenTh :index="6" :frozen="fc.isFrozen(6)" :boundary="fc.isBoundary(6)" :styleObj="fc.colStyle(6)" @toggle="fc.toggle">身份证号码</FrozenTh>
            <FrozenTh :index="7" :frozen="fc.isFrozen(7)" :boundary="fc.isBoundary(7)" :styleObj="fc.colStyle(7)" @toggle="fc.toggle">家长手机</FrozenTh>
            <FrozenTh :index="8" :frozen="fc.isFrozen(8)" :boundary="fc.isBoundary(8)" :styleObj="fc.colStyle(8)" @toggle="fc.toggle">保险购买<ColumnFilter label="保险购买" :values="filterOptions.insurance" v-model="colFilters['insurance']" /></FrozenTh>
            <FrozenTh :index="9" :frozen="fc.isFrozen(9)" :boundary="fc.isBoundary(9)" :styleObj="fc.colStyle(9)" @toggle="fc.toggle">社保年份<ColumnFilter label="社保年份" :values="filterOptions.socialSecurity" v-model="colFilters['socialSecurity']" /></FrozenTh>
            <FrozenTh :index="10" :frozen="fc.isFrozen(10)" :boundary="fc.isBoundary(10)" :styleObj="fc.colStyle(10)" @toggle="fc.toggle">特殊标签</FrozenTh>
            <FrozenTh :index="11" :frozen="fc.isFrozen(11)" :boundary="fc.isBoundary(11)" :styleObj="fc.colStyle(11)" @toggle="fc.toggle">操作</FrozenTh>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in filteredList" :key="item.i">
            <td :class="fc.colClass(0)" :style="fc.colStyle(0)"><div class="status-dot" :style="{ background: statusColor(item.s) }"></div></td>
            <td :class="fc.colClass(1)" :style="fc.colStyle(1)">{{ item.s.seq }}</td>
            <td :class="fc.colClass(2)" :style="fc.colStyle(2)" class="name-cell">{{ item.s.name }}</td>
            <td :class="fc.colClass(3)" :style="fc.colStyle(3)">{{ item.s.gender }}</td>
            <td :class="fc.colClass(4)" :style="fc.colStyle(4)">{{ item.s.ethnicity }}</td>
            <td :class="fc.colClass(5)" :style="fc.colStyle(5)">{{ item.s.birthDate }}</td>
            <td :class="fc.colClass(6)" :style="fc.colStyle(6)" class="id-cell">{{ item.s.idNumber }}</td>
            <td :class="fc.colClass(7)" :style="fc.colStyle(7)">{{ item.s.guardianPhone }}</td>
            <td :class="fc.colClass(8)" :style="fc.colStyle(8)">
              <select class="inline-select" :value="item.s.insurance || '未购买'" @change="inlineUpdate(item.s, 'insurance', ($event.target as HTMLSelectElement).value)">
                <option v-for="opt in INSURANCE_OPTIONS" :key="opt" :value="opt">{{ opt }}</option>
              </select>
            </td>
            <td :class="fc.colClass(9)" :style="fc.colStyle(9)">
              <input class="inline-input" type="text" :value="item.s.socialSecurity || ''" @change="inlineUpdate(item.s, 'socialSecurity', ($event.target as HTMLInputElement).value)" placeholder="年份">
            </td>
            <td :class="fc.colClass(10)" :style="fc.colStyle(10)">
              <div v-if="(item.s.specialTags || []).length" class="tag-cell">
                <span v-for="(it, idx) in displayTagItems(item.s.specialTags || []).slice(0, 3)" :key="idx" class="tag-chip tag-chip-sm" :style="chipStyle(it.badgeCode)">{{ it.text }}</span>
                <span v-if="displayTagItems(item.s.specialTags || []).length > 3" class="tag-more">+{{ displayTagItems(item.s.specialTags || []).length - 3 }}</span>
              </div>
              <span v-else class="tag-none">—</span>
            </td>
            <td :class="fc.colClass(11)" :style="fc.colStyle(11)"><button class="btn btn-sm" @click="openEdit(item.s, item.i)">编辑</button></td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 编辑对话框 -->
    <div class="edit-overlay" :class="{ show: editingStudent }" @click="cancelEdit">
      <div class="edit-dialog" @click.stop v-if="editingStudent">
        <div class="dialog-header">
          <h3>编辑学生信息 — {{ editingStudent.name }}</h3>
          <button class="close-btn" @click="cancelEdit">&times;</button>
        </div>
        <div class="dialog-body">
          <div class="form-row">
            <label>序号</label>
            <input type="number" v-model.number="editingStudent.seq">
          </div>
          <div class="form-row">
            <label>姓名</label>
            <input type="text" v-model="editingStudent.name">
          </div>
          <div class="form-row">
            <label>性别</label>
            <select v-model="editingStudent.gender">
              <option value="">请选择</option>
              <option value="男">男</option>
              <option value="女">女</option>
            </select>
          </div>
          <div class="form-row">
            <label>民族</label>
            <input type="text" v-model="editingStudent.ethnicity">
          </div>
          <div class="form-row">
            <label>出生年月</label>
            <input type="text" v-model="editingStudent.birthDate" placeholder="YYYY-MM">
          </div>
          <div class="form-row">
            <label>身份证号码</label>
            <input type="text" v-model="editingStudent.idNumber">
          </div>
          <div class="form-row">
            <label>入学前户籍所在地</label>
            <input type="text" v-model="editingStudent.formerResidence">
          </div>
          <div class="form-row">
            <label>家长手机号码</label>
            <input type="text" v-model="editingStudent.guardianPhone">
          </div>
          <div class="form-row">
            <label>详细通讯地址</label>
            <input type="text" v-model="editingStudent.address">
          </div>
          <div class="form-row">
            <label>年级</label>
            <select v-model="editingStudent!.grade">
              <option value="">请选择</option>
              <option v-for="g in GRADE_OPTIONS" :key="g" :value="g">{{ g }}</option>
            </select>
          </div>
          <div class="form-row">
            <label>班级</label>
            <input type="text" v-model="editingStudent!.classNo">
          </div>
          <div class="form-row">
            <label>保险购买情况</label>
            <select v-model="editingStudent!.insurance">
              <option value="">未购买</option>
              <option v-for="opt in INSURANCE_OPTIONS" :key="opt" :value="opt">{{ opt }}</option>
            </select>
          </div>
          <div class="form-row">
            <label>社保购买年份</label>
            <input type="text" v-model="editingStudent!.socialSecurity" placeholder="如2024">
          </div>
          <div class="form-row">
            <label>学生寄宿状态</label>
            <select v-model="editingStudent!.boardingStatus">
              <option value="">请选择</option>
              <option value="走读生">走读生</option>
              <option value="寄宿生">寄宿生</option>
            </select>
          </div>
          <div class="form-row">
            <label>困难等级</label>
            <select v-model="editingStudent!.lastDifficultyLevel">
              <option value="">未认定</option>
              <option value="一般困难">一般困难</option>
              <option value="特别困难">特别困难</option>
            </select>
          </div>
          <div class="form-row">
            <label>获得资助项目</label>
            <input type="text" v-model="editingStudent!.aidProject">
          </div>
          <div class="form-row">
            <label>金额</label>
            <input type="text" v-model="editingStudent!.amount">
          </div>
          <div class="dialog-section member-section">
            <span class="member-section-title">家庭成员
              <span class="member-count">{{ editingStudent.familyMembers.length }}/{{ FAMILY_MEMBER_MAX }}</span>
            </span>
            <a class="member-nav-btn" href="#/difficulty" @click.prevent="goDifficulty">
              <svg class="member-nav-icon" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
              去困难认定完善家庭信息
            </a>
          </div>
          <div class="member-grid">
            <div class="member-row header">
              <span class="member-no">家人</span>
              <span class="member-no">姓名</span>
              <span class="member-no">年龄</span>
              <span class="member-no">与学生关系</span>
              <span class="member-no">工作单位</span>
              <span class="member-no">职业</span>
              <span class="member-no">年收入</span>
              <span class="member-no">健康状况</span>
            </div>
            <div v-for="(m, mi) in editingStudent.familyMembers" :key="mi" class="member-row data-row">
              <span class="member-no">家人{{ mi + 1 }}</span>
              <input type="text" v-model="m.name" placeholder="姓名">
              <input type="text" v-model="m.age" placeholder="年龄">
              <input type="text" v-model="m.relation" placeholder="与学生关系">
              <input type="text" v-model="m.workUnit" placeholder="工作单位">
              <input type="text" v-model="m.occupation" placeholder="职业">
              <input type="text" v-model="m.annualIncome" placeholder="年收入">
              <input type="text" v-model="m.health" placeholder="健康状况">
            </div>
            <div class="member-add-row">
              <button
                class="btn btn-sm"
                :disabled="editingStudent.familyMembers.length >= FAMILY_MEMBER_MAX"
                @click="editingStudent.familyMembers.push({ name:'', age:'', relation:'', workUnit:'', occupation:'', annualIncome:'', health:'' })"
              >＋ 添加成员</button>
              <span class="member-add-tip">空成员保存时自动去除（最多 {{ FAMILY_MEMBER_MAX }} 人）</span>
            </div>
          </div>
          <template v-if="editingStudent">
            <div class="dialog-section">特殊学生标签（点击选择/取消，可叠加多个；家庭监护结构类为基础状态+抚养方+后续状态自由拼接）</div>
            <div class="tag-group-grid">
              <div v-for="cat in SPECIAL_TAG_CATEGORIES" :key="cat.code" class="tag-category-box">
                <div class="tag-category-head">
                  <span class="tag-category-dot" :style="{ background: cat.fg }"></span>
                  <span class="tag-category-title" :style="{ color: cat.fg }">{{ cat.name }}</span>
                  <span class="tag-category-line"></span>
                </div>
                <template v-if="cat.code === 'guardian'">
                  <div class="guardian-subgroup">
                    <div class="tag-group-name">基础状态（单选，可再点取消）</div>
                    <div class="tag-group-tags">
                      <button
                        v-for="k in guardianKeywordsByGroup('base')"
                        :key="k.code"
                        type="button"
                        class="tag-chip"
                        :class="{ active: hasGuardianKw('base', k.code) }"
                        :style="hasGuardianKw('base', k.code) ? { background: cat.bg, color: cat.fg, borderColor: cat.fg } : {}"
                        @click="toggleGuardianKeyword('base', k.code)"
                      >{{ k.name }}</button>
                    </div>
                  </div>
                  <div class="guardian-subgroup">
                    <div class="tag-group-name">抚养方（可选）</div>
                    <div class="tag-group-tags">
                      <button
                        v-for="k in guardianKeywordsByGroup('follow')"
                        :key="k.code"
                        type="button"
                        class="tag-chip"
                        :class="{ active: hasGuardianKw('follow', k.code) }"
                        :style="hasGuardianKw('follow', k.code) ? { background: cat.bg, color: cat.fg, borderColor: cat.fg } : {}"
                        @click="toggleGuardianKeyword('follow', k.code)"
                      >{{ k.name }}</button>
                    </div>
                  </div>
                  <div class="guardian-subgroup">
                    <div class="tag-group-name">后续状态（可选）</div>
                    <div class="tag-group-tags">
                      <button
                        v-for="k in guardianKeywordsByGroup('after')"
                        :key="k.code"
                        type="button"
                        class="tag-chip"
                        :class="{ active: hasGuardianKw('after', k.code) }"
                        :style="hasGuardianKw('after', k.code) ? { background: cat.bg, color: cat.fg, borderColor: cat.fg } : {}"
                        @click="toggleGuardianKeyword('after', k.code)"
                      >{{ k.name }}</button>
                    </div>
                  </div>
                  <div class="guardian-subgroup tag-group-preview">当前组合：<span :class="{ 'guardian-preview-empty': !guardianPreview }">{{ guardianPreview || '（未选择基础状态）' }}</span></div>
                </template>
                <template v-else>
                  <div class="tag-group-tags">
                    <button
                      v-for="t in tagsByCategory(cat.code)"
                      :key="t.code"
                      type="button"
                      class="tag-chip"
                      :class="{ active: hasTag(t.code) }"
                      :style="hasTag(t.code) ? { background: cat.bg, color: cat.fg, borderColor: cat.fg } : {}"
                      @click="toggleTag(t.code)"
                    >{{ t.name }}</button>
                  </div>
                </template>
              </div>
            </div>
            <div class="dialog-section">家庭基本信息（父/母姓名、工作单位在"家庭成员"中维护）</div>
            <div class="family-grid">
              <div class="form-row">
                <label>父亲联系电话</label>
                <input type="text" v-model="editingStudent!.fatherPhone">
              </div>
              <div class="form-row">
                <label>母亲联系电话</label>
                <input type="text" v-model="editingStudent!.motherPhone">
              </div>
              <div class="form-row">
                <label>学生户籍地</label>
                <input type="text" v-model="editingStudent!.householdRegion">
              </div>
              <div class="form-row">
                <label>补助类型</label>
                <input type="text" v-model="editingStudent!.subsidyType">
              </div>
              <div class="form-row">
                <label>备注（父亲去世/父母离异等）</label>
                <input type="text" v-model="editingStudent!.remark">
              </div>
            </div>
          </template>
        </div>
        <div class="dialog-footer">
          <button class="btn" @click="cancelEdit">取消</button>
          <button class="btn btn-primary" @click="saveEdit">保存</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.basic-info-page { display: flex; flex-direction: column; height: 100%; padding: 16px; }
.toolbar { display: flex; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; align-items: center; }
.filter-toggle { display: none; }
.filter-group { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
.action-group { display: flex; gap: 10px; }
.filter-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 16px; padding: 0 5px; border-radius: 999px; background: var(--primary); color: #fff; font-size: 11px; font-weight: 600; }
.caret { font-size: 11px; line-height: 1; transition: transform 0.15s; }
.caret.up { transform: rotate(180deg); }
.search-input { padding: 7px 12px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; min-width: 200px; }
.filter-select { padding: 7px 10px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; background: var(--bg-card); }
.spacer { flex: 1; }
.stats-bar { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--gray-500); margin-bottom: 12px; padding: 8px 12px; background: var(--bg-card); border-radius: 6px; }
.sep { color: var(--gray-300); }
.table-wrap { flex: 1; overflow: auto; background: var(--bg-card); border-radius: 8px; border: 1px solid var(--gray-200); }
.data-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; }
thead th { background: var(--gray-50); padding: 10px 12px; text-align: left; font-weight: 600; color: var(--gray-600); border-bottom: 2px solid var(--gray-200); white-space: nowrap; position: sticky; top: 0; z-index: 1; }
tbody td { padding: 8px 12px; border-bottom: 1px solid var(--gray-100); }
tbody tr:hover { background: var(--gray-50); }
.status-dot { width: 10px; height: 10px; border-radius: 50%; }
.name-cell { font-weight: 600; white-space: nowrap;}
.id-cell { font-family: monospace; font-size: 12px; }
.inline-select, .inline-input { padding: 4px 6px; border: 1px solid var(--gray-200); border-radius: 4px; font-size: 13px; background: var(--bg-card); }
.inline-input { width: 80px; }
.btn-sm { padding: 4px 12px; font-size: 12px; }

/* 编辑对话框 */
.edit-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.4); z-index: 9000; display: none; align-items: center; justify-content: center; }
.edit-overlay.show { display: flex; }
.edit-dialog { background: var(--bg-card); border-radius: 10px; max-width: 600px; width: 90%; max-height: 80vh; overflow-y: auto; }
.dialog-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid var(--gray-200); }
.dialog-header h3 { font-size: 16px; }
.close-btn { background: none; border: none; font-size: 24px; cursor: pointer; color: var(--gray-400); }
.dialog-body { padding: 20px; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.form-row { display: flex; flex-direction: column; gap: 4px; }
.form-row label { font-size: 13px; color: var(--gray-600); font-weight: 500; }
.form-row input, .form-row select { padding: 6px 10px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; }
.dialog-section { grid-column: 1 / -1; font-size: 14px; font-weight: 600; color: var(--gray-700); margin-top: 8px; padding-top: 10px; border-top: 1px solid var(--gray-200); }
.dialog-section a { color: var(--primary); text-decoration: underline; }
.member-section { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.member-section-title { display: inline-flex; align-items: center; gap: 8px; }
.member-count { display: inline-flex; align-items: center; justify-content: center; min-width: 22px; height: 18px; padding: 0 6px; border-radius: 999px; font-size: 11px; font-weight: 600; color: var(--primary); background: var(--primary-light); }
.member-nav-btn { display: inline-flex; align-items: center; gap: 6px; padding: 6px 13px; border-radius: 999px; font-size: 12px; font-weight: 600; color: var(--primary); background: var(--primary-light); border: 1px solid var(--primary); text-decoration: none !important; cursor: pointer; transition: background 0.2s, color 0.2s, transform 0.2s, box-shadow 0.2s; }
.member-nav-btn:hover { background: var(--primary); color: #fff; transform: translateY(-1px); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15); }
.member-nav-btn:active { transform: translateY(0); }
.member-nav-icon { flex-shrink: 0; }
.member-grid { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 8px; }
.member-row { display: grid; grid-template-columns: 44px repeat(7, 1fr); gap: 6px; align-items: center; }
.member-no { font-size: 12px; color: var(--gray-500); white-space: nowrap; }
.data-row input { padding: 5px 8px; border: 1px solid var(--gray-300); border-radius: 5px; font-size: 12px; min-width: 0; width: 100%; background: var(--bg-card); color: var(--text); }
.member-add-row { display: flex; align-items: center; gap: 10px; }
.member-add-tip { font-size: 12px; color: var(--gray-400); }
.family-grid { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.family-grid .form-row:nth-child(7) { grid-column: 1 / -1; }
.dialog-footer { display: flex; justify-content: flex-end; gap: 10px; padding: 16px 20px; border-top: 1px solid var(--gray-200); }

/* 特殊学生标签：编辑对话框选择器（分类框 + 标题栏 + 子维度） */
.tag-group-grid { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 12px; }
.tag-category-box { border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; background: var(--bg-card); display: flex; flex-direction: column; gap: 8px; }
.tag-category-head { display: flex; align-items: center; gap: 8px; }
.tag-category-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; box-shadow: 0 0 0 3px rgba(128, 128, 128, 0.12); }
.tag-category-title { font-size: 13px; font-weight: 700; white-space: nowrap; letter-spacing: 0.3px; }
.tag-category-line { flex: 1; height: 1px; background: var(--border); }
.guardian-subgroup { padding-left: 4px; display: flex; flex-direction: column; }
.guardian-subgroup + .guardian-subgroup { border-top: 1px dashed var(--border); padding-top: 8px; }
.tag-group-name { font-size: 12px; font-weight: 600; color: var(--gray-500); margin-bottom: 6px; }
.tag-group-preview { margin-top: 2px; font-weight: 500; }
.tag-group-preview span { color: var(--primary); font-weight: 600; }
.tag-group-preview .guardian-preview-empty { color: var(--gray-400); font-weight: 400; }
.tag-group-tags { display: flex; flex-wrap: wrap; gap: 6px; }
.tag-chip { display: inline-flex; align-items: center; padding: 4px 10px; border-radius: 999px; font-size: 12px; line-height: 1.4; cursor: pointer; background: var(--bg-card); border: 1px solid var(--gray-300); color: var(--gray-600); transition: background 0.15s, color 0.15s, border-color 0.15s, transform 0.1s; user-select: none; }
.tag-chip:hover { border-color: var(--primary); color: var(--primary); }
.tag-chip:active { transform: scale(0.96); }
.tag-chip.active { font-weight: 600; }
/* 列表徽标列 */
.tag-cell { display: flex; flex-wrap: wrap; gap: 4px; max-width: 220px; align-items: center; }
.tag-chip-sm { padding: 2px 8px; font-size: 11px; cursor: default; }
.tag-chip-sm:hover { border-color: var(--gray-300); color: var(--gray-600); }
.tag-more { font-size: 11px; color: var(--gray-400); font-weight: 600; }
.tag-none { color: var(--gray-300); }
.tag-filter-select { max-width: 260px; }

/* 移动端：搜索框独占一行；筛选条件收进「筛选」按钮；三个操作按钮一行三等分。
   原先 4 个下拉 + 3 个按钮各自占位，手机上要 4-5 行才能显示完。 */
@media (max-width: 720px) {
  .basic-info-page { padding: 10px; }
  .toolbar { gap: 8px; }
  .search-input { flex: 1 1 0; width: auto; min-width: 0; }
  .filter-toggle { display: inline-flex; flex: none; padding: 7px 12px; font-size: 13px; }
  .filter-group { display: none; flex: 1 1 100%; gap: 8px; order: 10; }
  .filter-group.mobile-open { display: flex; }
  .filter-group .filter-select { flex: 1 1 calc(50% - 4px); min-width: 0; max-width: none; font-size: 13px; padding: 7px 8px; }
  .spacer { display: none; }
  .action-group { flex: 1 1 0; min-width: 0; gap: 6px; }
  .action-group .btn { flex: 1 1 0; min-width: 0; justify-content: center; padding: 7px 2px; font-size: 12px; white-space: nowrap; }
  .stats-bar { flex-wrap: wrap; gap: 4px 6px; font-size: 12px; padding: 6px 10px; }
}
@media (max-width: 400px) {
  /* 极窄屏：筛选按钮与操作按钮分开两行，避免按钮被压到无法辨认 */
  .action-group { flex: 1 1 100%; }
}
</style>
