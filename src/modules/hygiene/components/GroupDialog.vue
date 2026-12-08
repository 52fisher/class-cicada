<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useHygieneStore } from '../store/useHygieneStore'
import { useUIStore } from '../../../shared/store/useUIStore'
import { matchQuery } from '../../../shared/utils/pinyinSearch'
import { generateNames } from '../utils/hygieneTemplate'
import type { HygieneGroup } from '../store/useHygieneStore'

const props = defineProps<{ visible: boolean; group: HygieneGroup | null }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const store = useHygieneStore()
const ui = useUIStore()

const no = ref('')
const name = ref('')
const remark = ref('')
const genderType = ref<'' | '男' | '女'>('')
const memberQuery = ref('')
const post = ref('')
const activeTab = ref<'info' | 'members'>('info')

// 批量新建
const batchTemplate = ref('第1组')
const batchFormat = ref<'auto' | 'arab' | 'chinese'>('auto')
const batchStart = ref(1)
const batchCount = ref(5)
const batchGender = ref<'' | '男' | '女'>('')

/** 批量生成预览 */
const batchPreview = computed<string[]>(function() {
  const tpl = batchTemplate.value.trim()
  if (!tpl) return []
  const fmt = batchFormat.value === 'auto' ? undefined : batchFormat.value
  const list = generateNames(tpl, batchStart.value, Math.min(batchCount.value, 60), fmt as any)
  return list || []
})

function batchCreate() {
  const tpl = batchTemplate.value.trim()
  const count = Math.min(Math.max(batchCount.value, 1), 60)
  const start = Math.max(batchStart.value, 1)
  const fmt = batchFormat.value === 'auto' ? undefined : batchFormat.value
  const list = generateNames(tpl, start, count, fmt as any)
  if (!list) {
    ui.showToast('模板需包含序号，如 第1组 / 第一组 / {n}组', 'error')
    return
  }
  // 名称重复检查（小组以名称为唯一标识；已有仅编号未命名的组，按编号兜底比对）
  const existingNames = new Set(store.groups.map(function(g) { return g.name || g.no }))
  const dup = list.find(function(name) { return existingNames.has(name) })
  if (dup) {
    ui.showToast('小组名称「' + dup + '」已存在，请调整模板、起始序号或数量', 'error')
    return
  }
  list.forEach(function(name, i) {
    store.addGroup(String(start + i), name, '', batchGender.value)
  })
  ui.showToast('已批量创建 ' + count + ' 个小组', 'success')
  emit('close')
}

const isEdit = computed(function() { return !!props.group })

watch(function() { return props.visible }, function(v) {
  if (v) {
    no.value = props.group?.no || String(store.groups.length + 1)
    name.value = props.group?.name || ''
    remark.value = props.group?.remark || ''
    genderType.value = props.group?.gender || ''
    post.value = ''
    memberQuery.value = ''
    activeTab.value = 'info'
  }
})

const groupMembers = computed(function() {
  if (!props.group) return []
  return store.getGroupMembers(props.group.id)
})

/** 未分组的成员（可加入当前组；已分组/已在本组的成员不展示，避免重复） */
const ungroupedCandidates = computed(function() {
  const q = memberQuery.value.trim()
  return store.ungroupedMembers.filter(function(m) {
    if (!q) return true
    return matchQuery(q, m.name, m.idNumber)
  })
})

/** 将未分组的学生加入当前组（指定岗位，可选"卫生委员"等） */
function joinGroup(idNumber: string, name: string) {
  if (!props.group) return
  store.updateMember(idNumber, { groupId: props.group.id, post: post.value.trim() || undefined })
  post.value = ''
  memberQuery.value = ''
  ui.showToast(name + ' 已加入本组', 'success')
}

function save() {
  if (!no.value.trim()) {
    ui.showToast('请填写小组编号', 'error')
    return
  }
  if (isEdit.value && props.group) {
    store.updateGroup(props.group.id, { no: no.value.trim(), name: name.value.trim(), remark: remark.value.trim(), gender: genderType.value })
    ui.showToast('小组已更新', 'success')
  } else {
    store.addGroup(no.value.trim(), name.value.trim(), remark.value.trim(), genderType.value)
    ui.showToast('小组已创建', 'success')
  }
  emit('close')
}

/** 移出本组：回到未分组名单（保留岗位等数据，不删除） */
function removeFromGroup(idNumber: string, name: string) {
  if (!props.group) return
  if (!confirm('确定将 ' + name + ' 移出本组？\n（该生将回到未分组名单，仍保留卫生委员等岗位）')) return
  store.updateMember(idNumber, { groupId: '' })
  ui.showToast(name + ' 已移出本组，回到未分组名单', 'info')
}

function onMemberJob(idNumber: string, e: Event) {
  const v = (e.target as HTMLInputElement).value
  store.updateMember(idNumber, { post: v })
}
</script>

<template>
  <div v-if="visible" class="modal-mask" @click.self="emit('close')">
    <div class="modal-panel">
      <div class="modal-head">
        <span class="modal-title">{{ isEdit ? '编辑小组' : '新建小组' }}</span>
        <button class="modal-close" @click="emit('close')">×</button>
      </div>

      <div class="tabs">
        <button :class="{ active: activeTab === 'info' }" @click="activeTab = 'info'">小组信息</button>
        <button :class="{ active: activeTab === 'members' }" @click="activeTab = 'members'">成员管理</button>
      </div>

      <div class="modal-body">
        <!-- 小组信息 -->
        <div v-if="activeTab === 'info'" class="form">
          <div v-if="!isEdit" class="batch-create">
            <div class="bc-title">批量新建小组（模板：关键字 + 序号 + 关键字）</div>
            <div class="bc-row">
              <input v-model="batchTemplate" placeholder="如：第1组 / 第一组 / 组1 / {n}组" class="form-input" />
              <select v-model="batchFormat" class="form-input bc-select">
                <option value="auto">序号格式：跟随模板</option>
                <option value="arab">序号格式：阿拉伯数字（1、2、3）</option>
                <option value="chinese">序号格式：中文大写（一、二、三）</option>
              </select>
            </div>
            <div class="bc-row">
              <label class="bc-num">
                起始 <input v-model.number="batchStart" type="number" min="1" class="form-input bc-inline" />
              </label>
              <label class="bc-num">
                数量 <input v-model.number="batchCount" type="number" min="1" max="60" class="form-input bc-inline" />
              </label>
              <select v-model="batchGender" class="form-input bc-select">
                <option value="">组类型：混合（不限定）</option>
                <option value="男">组类型：👦 男生组</option>
                <option value="女">组类型：👧 女生组</option>
              </select>
              <button class="btn btn-primary" @click="batchCreate">批量创建</button>
            </div>
            <div v-if="batchPreview.length > 0" class="bc-preview">
              预览：{{ batchPreview.join('、') }}{{ batchGender ? '（' + (batchGender === '男' ? '男生组' : '女生组') + '）' : '' }}
            </div>
            <div v-else class="bc-preview warn">模板未识别到序号，无法批量生成</div>
          </div>
          <div v-if="!isEdit" class="bc-divider">或 单独新建</div>
          <label class="form-row">
            <span class="form-label">组类型</span>
            <span class="gender-opts">
              <label class="radio"><input type="radio" :checked="genderType === ''" @change="genderType = ''" /><span>混合（不限定）</span></label>
              <label class="radio"><input type="radio" :checked="genderType === '男'" @change="genderType = '男'" /><span>👦 男生组</span></label>
              <label class="radio"><input type="radio" :checked="genderType === '女'" @change="genderType = '女'" /><span>👧 女生组</span></label>
            </span>
          </label>
          <div class="type-tip">模式1（按性别分工）需分别建立男生组与女生组：每天由 1 个男生组 + 1 个女生组同时值日；模式2（不按性别）使用混合组即可。</div>
          <label class="form-row">
            <span class="form-label">小组编号</span>
            <input v-model="no" placeholder="如：1" class="form-input" />
          </label>
          <label class="form-row">
            <span class="form-label">小组名称</span>
            <input v-model="name" placeholder="如：第一小组（可空）" class="form-input" />
          </label>
          <label class="form-row">
            <span class="form-label">备注</span>
            <input v-model="remark" placeholder="选填" class="form-input" />
          </label>
        </div>

        <!-- 成员管理 -->
        <div v-else class="member-panel">
          <div v-if="!isEdit" class="hint">
            <span class="hint-icon">ℹ️</span> 请先保存小组信息后再管理成员
          </div>
          <template v-else>
            <div class="member-add">
              <input v-model="memberQuery" placeholder="搜索未分组学生（支持拼音首字母，如 abdl → 阿不都拉）" class="form-input search" />
              <input v-model="post" placeholder="岗位（可空）" list="job-options" class="form-input job" />
              <datalist id="job-options">
                <option value="卫生委员"></option>
                <option value="组长"></option>
                <option v-for="j in store.areaJobs" :key="j" :value="j"></option>
              </datalist>
            </div>
            <div class="candidate-list">
              <div v-if="store.members.length === 0" class="empty-tip">值日名单为空，请先回到页面点「从学生库导入成员」</div>
              <div v-else-if="store.ungroupedMembers.length === 0" class="empty-tip">没有未分组的学生（已全部加入小组）</div>
              <div v-else-if="ungroupedCandidates.length === 0" class="empty-tip">没有匹配的未分组学生，换个关键词试试</div>
              <button v-for="m in ungroupedCandidates.slice(0, 12)" :key="m.idNumber" class="candidate-item" @click="joinGroup(m.idNumber, m.name)">
                <span class="c-name">{{ m.name }}</span>
                <span class="c-gender">{{ m.gender }}</span>
                <span v-if="m.post === '卫生委员'" class="c-monitor">🧹卫生委员</span>
                <span class="c-add">+ 加入本组</span>
              </button>
            </div>
            <div class="member-list-title">本组成员（{{ groupMembers.length }} 人）</div>
            <div class="member-table">
              <div v-for="m in groupMembers" :key="m.idNumber" class="member-row">
                <span class="m-name">{{ m.name }}</span>
                <span class="m-gender">{{ m.gender }}</span>
                <input :value="m.post" class="m-job" placeholder="post" list="job-options" @input="onMemberJob(m.idNumber, $event)" />
                <button class="m-del" @click="removeFromGroup(m.idNumber, m.name)">移出本组</button>
              </div>
              <div v-if="groupMembers.length === 0" class="empty-tip">本组还没有成员</div>
            </div>
          </template>
        </div>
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
  background: var(--bg-card); border-radius: 10px; width: 560px; max-width: 92vw;
  max-height: 86vh; display: flex; flex-direction: column; box-shadow: 0 10px 40px rgba(0,0,0,0.2);
}
.modal-head { display: flex; justify-content: space-between; align-items: center; padding: 14px 18px; border-bottom: 1px solid var(--gray-200); }
.modal-title { font-size: 16px; font-weight: 600; color: var(--gray-800); }
.modal-close { background: none; border: none; font-size: 22px; color: var(--gray-400); cursor: pointer; line-height: 1; }
.tabs { display: flex; gap: 4px; padding: 8px 18px 0; border-bottom: 1px solid var(--gray-200); }
.tabs button { background: none; border: none; padding: 8px 14px; font-size: 13px; color: var(--gray-500); cursor: pointer; border-bottom: 2px solid transparent; font-family: inherit; }
.tabs button.active { color: var(--primary); border-bottom-color: var(--primary); font-weight: 600; }
.modal-body { padding: 16px 18px; overflow-y: auto; flex: 1; }
.form { display: flex; flex-direction: column; gap: 12px; }
.batch-create { display: flex; flex-direction: column; gap: 8px; background: var(--gray-50); border: 1px dashed var(--gray-300); border-radius: 8px; padding: 12px; }
.bc-title { font-size: 13px; font-weight: 600; color: var(--gray-600); }
.bc-row { display: flex; gap: 8px; align-items: center; }
.bc-select { max-width: 220px; flex: none; }
.bc-num { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--gray-600); }
.bc-inline { width: 64px; flex: none; padding: 5px 8px; }
.bc-preview { font-size: 12px; color: var(--primary); background: var(--primary-light); border-radius: 6px; padding: 6px 10px; word-break: break-all; }
.bc-preview.warn { color: var(--warning); background: var(--warning-light); }
.bc-divider { display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--gray-400); margin: 4px 0; }
.bc-divider::before, .bc-divider::after { content: ''; flex: 1; height: 1px; background: var(--gray-200); }
.form-row { display: flex; align-items: center; gap: 10px; }
.form-label { width: 76px; font-size: 13px; color: var(--gray-600); text-align: right; flex-shrink: 0; }
.gender-opts { display: flex; gap: 12px; flex-wrap: wrap; }
.type-tip { font-size: 12px; color: var(--primary); background: var(--primary-light); padding: 6px 10px; border-radius: 6px; }
.form-input { flex: 1; padding: 7px 10px; border: 1px solid var(--gray-300); border-radius: 6px; font-size: 14px; font-family: inherit; }
.form-input:focus { outline: none; border-color: var(--primary); }
.hint { background: var(--warning-light); color: var(--warning); padding: 8px 12px; border-radius: 6px; font-size: 13px; margin-bottom: 12px; }
.hint-icon { margin-right: 4px; }
.member-add { display: flex; gap: 8px; margin-bottom: 8px; }
.member-add .search { flex: 1; }
.member-add .job { width: 130px; flex: none; }
.candidate-list { display: flex; flex-direction: column; gap: 4px; max-height: 200px; overflow-y: auto; border: 1px solid var(--gray-200); border-radius: 6px; padding: 6px; margin-bottom: 12px; }
.candidate-item { display: flex; align-items: center; gap: 10px; padding: 6px 10px; border: none; background: var(--gray-50); border-radius: 6px; cursor: pointer; font-size: 13px; font-family: inherit; text-align: left; }
.candidate-item:hover { background: var(--primary-light); }
.c-name { flex: 1; color: var(--gray-700); font-weight: 500; }
.c-gender { color: var(--gray-400); width: 32px; }
.c-add { color: var(--primary); font-weight: 600; }
.c-monitor { color: var(--success); font-weight: 600; font-size: 12px; }
.empty-tip { color: var(--gray-400); font-size: 13px; padding: 10px; text-align: center; }
.member-list-title { font-size: 13px; font-weight: 600; color: var(--gray-600); margin: 8px 0 6px; }
.member-table { display: flex; flex-direction: column; gap: 4px; max-height: 220px; overflow-y: auto; }
.member-row { display: flex; align-items: center; gap: 10px; padding: 6px 10px; background: var(--gray-50); border-radius: 6px; }
.m-name { flex: 1; font-size: 13px; color: var(--gray-700); font-weight: 500; }
.m-gender { width: 32px; color: var(--gray-400); font-size: 13px; }
.m-job { width: 140px; padding: 4px 8px; border: 1px solid var(--gray-300); border-radius: 4px; font-size: 13px; font-family: inherit; }
.m-del { border: 1px solid var(--danger-light); background: var(--danger-light); color: var(--danger); padding: 3px 10px; border-radius: 4px; cursor: pointer; font-size: 12px; }
.m-del:hover { background: var(--danger); color: white; }
.modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--gray-200); }
</style>
