<script setup lang="ts">
/**
 * 表头冻结列单元：渲染 <th> + 图钉按钮（点击冻结至此列 / 再点当前边界列取消）
 * 配合 useFrozenColumns composable 使用：
 *   <FrozenTh :index="i" :frozen="fc.isFrozen(i)" :boundary="fc.isBoundary(i)"
 *             :styleObj="fc.colStyle(i)" @toggle="fc.toggle">列名</FrozenTh>
 */
const props = defineProps<{
  /** 列 index（0 基，与表头渲染顺序一致） */
  index: number
  /** 该列是否处于冻结区 */
  frozen: boolean
  /** 是否为当前冻结边界列（按钮高亮/显示取消） */
  boundary: boolean
  /** 冻结 left 偏移（未冻结时可不传） */
  styleObj?: Record<string, string>
}>()
const emit = defineEmits<{ (e: 'toggle', index: number): void }>()
</script>

<template>
  <th :class="{ 'fc-frozen': frozen }" :style="styleObj">
    <span class="fc-th">
      <slot />
      <button
        class="fc-btn"
        :class="{ active: boundary }"
        :title="boundary ? '取消冻结（恢复横向滚动）' : '冻结至此列（左侧各列保持固定）'"
        @click.stop="emit('toggle', index)"
      >📌</button>
    </span>
  </th>
</template>

<style scoped>
.fc-th {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
}
.fc-btn {
  margin: 0;
  padding: 1px 3px;
  border: none;
  background: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 11px;
  line-height: 1.2;
  color: inherit;
  opacity: 0.35;
  transition: opacity 0.15s, background 0.15s;
  vertical-align: middle;
  flex: none;
}
.fc-btn:hover { opacity: 1; background: var(--gray-200); }
.fc-btn.active { opacity: 1; background: var(--primary-light); }
</style>

<style>
/* ===== 冻结列公共样式（非 scoped：作用于各页面表头/表体的 fc-frozen 单元格） ===== */
.fc-frozen {
  position: sticky !important;
  left: 0; /* left 实际值由内联 style 注入（前 i 列累计宽度） */
  z-index: 98;
  background: var(--bg-card);
}
/* 冻结表头：需盖住冻结表体与滚动区（左上角交叉区用最高层） */
thead th.fc-frozen { z-index: 99!important; background: var(--gray-50); }
/* 行 hover 时冻结单元格跟随整行高亮，保持一体感 */
tbody tr:hover td.fc-frozen { background: var(--gray-50); }
/* 表尾汇总行的冻结单元格保持表尾底色 */
tfoot .fc-frozen { background: var(--gray-50); }
</style>
