<script setup lang="ts">
// 数据入口已统一收敛到「学生基础信息」页（导入/导出/模板下载），本页仅保留标题。
// 移除导出Excel/保存/加载/重置按钮：困难认定数据与学生基础信息共享同一数据源（useStudentStore）。
</script>

<template>
  <div class="header">
    <h1>学生困难认定信息编辑器</h1>
  </div>
</template>

<style scoped>
.header { height: var(--header-height); background: var(--bg-card); border-bottom: 1px solid var(--gray-200); display: flex; align-items: center; padding: 0 20px; gap: 12px; z-index: 100; box-shadow: 0 1px 3px rgba(0,0,0,0.08); }
.header h1 { font-size: 18px; font-weight: 700; color: var(--gray-800); white-space: nowrap; }

@media (max-width: 768px) {
  .header h1 { font-size: 14px; }
}
</style>
