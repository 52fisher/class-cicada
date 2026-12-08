import { createRouter, createWebHashHistory } from 'vue-router'
import { MODULES } from '../shared/modules/registry'

/**
 * 路由由模块注册表（shared/modules/registry.ts）自动生成：
 * 新增模块 = 在 registry 的 MODULES 追加一条，路由随之生效。
 */
const routes = MODULES.map(function(m) {
  return {
    path: m.path,
    name: m.id,
    component: m.component,
    meta: { title: m.label }
  }
})

const router = createRouter({
  history: createWebHashHistory(),
  routes
})

export default router
