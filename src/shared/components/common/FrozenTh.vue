<script setup lang="ts">
/**
 * 表格表头单元格（公共组件）：冻结列 + 点击排序 + 列筛选插槽
 *
 * 冻结：配合 useFrozenColumns，点右侧 📌 冻结到此列，再点当前边界列取消；
 * 排序：sortable 时点击列名在「升序 → 降序 → 取消」间切换（逻辑在 useTableSort）；
 * 筛选：默认插槽里放 <ColumnFilter>，其按钮自带 @click.stop，不会误触排序。
 *
 * 用法：
 *   <FrozenTh :index="i" :frozen="fc.isFrozen(i)" :boundary="fc.isBoundary(i)" :styleObj="fc.colStyle(i)"
 *             sortable :sortDir="sort.dirOf('total')" @toggle="fc.toggle" @sort="sort.toggle('total')">
 *     总分
 *   </FrozenTh>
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
  /** 是否可点击排序 */
  sortable?: boolean
  /** 当前排序方向（非本列时为 null） */
  sortDir?: 'asc' | 'desc' | null
}>()
const emit = defineEmits<{
  (e: 'toggle', index: number): void
  (e: 'sort', index: number): void
}>()

function ariaSort(): 'ascending' | 'descending' | 'none' | undefined {
  if (!props.sortable) return undefined
  if (props.sortDir === 'asc') return 'ascending'
  if (props.sortDir === 'desc') return 'descending'
  return 'none'
}

function sortTitle(): string {
  if (props.sortDir === 'asc') return '当前升序，点击改为降序'
  if (props.sortDir === 'desc') return '当前降序，点击取消排序'
  return '点击升序排序（再点降序，第三次取消）'
}
</script>

<template>
  <th
    :class="{ 'fc-frozen': frozen, 'fc-sorted': !!sortDir }"
    :style="styleObj"
    :aria-sort="ariaSort()"
  >
    <span class="fc-th">
      <span
        class="fc-label"
        :class="{ sortable: sortable }"
        :title="sortable ? sortTitle() : undefined"
        :role="sortable ? 'button' : undefined"
        :tabindex="sortable ? 0 : undefined"
        @click="sortable && emit('sort', index)"
        @keydown.enter.prevent="sortable && emit('sort', index)"
        @keydown.space.prevent="sortable && emit('sort', index)"
      >
        <slot />
        <span v-if="sortable" class="fc-arrow" :class="{ active: !!sortDir }" aria-hidden="true">{{
          sortDir === 'asc' ? '▲' : sortDir === 'desc' ? '▼' : '⇅'
        }}</span>
      </span>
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
.fc-label {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
}
.fc-label.sortable { cursor: pointer; user-select: none; }
.fc-label.sortable:hover { color: var(--primary); }
.fc-label.sortable:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; border-radius: 3px; }
.fc-arrow {
  font-size: 10px;
  line-height: 1;
  opacity: 0.4;
  transition: opacity 0.15s, color 0.15s;
}
.fc-label.sortable:hover .fc-arrow { opacity: 0.8; }
.fc-arrow.active { opacity: 1; color: var(--primary); }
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
/* 排序中的表头文字着色，便于一眼看出当前排序 */
thead th.fc-sorted { color: var(--primary); }
</style>
