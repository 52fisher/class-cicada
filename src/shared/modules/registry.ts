/**
 * 模块注册表（可扩展架构核心）
 *
 * 新增业务模块只需三步：
 *   1. 在 src/modules/<id>/ 下实现页面组件与 store；
 *   2. 在下方 MODULES 数组中追加一条元数据（path/label/icon/color/desc/component/refresh）；
 *   3. 路由、主导航、首页入口卡、全局数据刷新将自动生效，无需改动其它文件。
 *
 * 约定：
 * - id 为模块唯一标识（同时作为路由 name），新增模块请勿与现有 id 重复；
 * - showInNav=true 显示于顶部主导航，showOnHome=true 显示于首页"功能模块"入口；
 * - refresh 采用动态 import，导入/重置备份后由 AppHeader 统一调用，模块可按需加载。
 */
import type { Component } from 'vue'

export interface AppModule {
  /** 唯一标识（= 路由 name），新增模块必须唯一 */
  id: string
  /** 路由路径 */
  path: string
  /** 显示名称 */
  label: string
  /** 入口图标（emoji） */
  icon: string
  /** 模块主色（CSS class 后缀，见 HomePage 的 module-card 配色） */
  color: string
  /** 首页入口卡描述 */
  desc: string
  /** 懒加载组件工厂 */
  component: () => Promise<Component>
  /** 是否显示于顶部主导航 */
  showInNav: boolean
  /** 是否显示于首页功能模块入口 */
  showOnHome: boolean
  /** 数据刷新（导入/重置备份后调用；动态 import，惰性加载） */
  refresh?: () => Promise<void>
}

/** 数据刷新工厂：各模块 store 重新 init（Pinia 激活后调用） */
function storeRefresh(
  loader: () => Promise<{ useStore: () => { init: () => void } }>
): () => Promise<void> {
  return async function() {
    const mod = await loader()
    mod.useStore().init()
  }
}

/** 学生核心 store（基础信息/困难认定/首页共用） */
const studentRefresh = storeRefresh(function() {
  return import('../store/useStudentStore').then(function(m) { return { useStore: m.useStudentStore } })
})

export const MODULES: AppModule[] = [
  {
    id: 'home',
    path: '/',
    label: '首页',
    icon: '🏠',
    color: 'blue',
    desc: '数据总览与模块入口',
    component: function() { return import('../../views/HomePage.vue') },
    showInNav: true,
    showOnHome: false,
    refresh: studentRefresh
  },
  {
    id: 'basic-info',
    path: '/basic-info',
    label: '学生基础信息',
    icon: '👥',
    color: 'blue',
    desc: '管理学生基本信息、保险、社保',
    component: function() { return import('../../modules/basic-info/BasicInfoPage.vue') },
    showInNav: true,
    showOnHome: true,
    refresh: studentRefresh
  },
  {
    id: 'difficulty',
    path: '/difficulty',
    label: '困难认定',
    icon: '📋',
    color: 'orange',
    desc: '家庭经济困难学生认定编辑与导出',
    component: function() { return import('../../modules/difficulty/DifficultyPage.vue') },
    showInNav: true,
    showOnHome: true,
    refresh: studentRefresh
  },
  {
    id: 'grade',
    path: '/grade',
    label: '成绩管理',
    icon: '📊',
    color: 'green',
    desc: '考试成绩录入、分析、导出',
    component: function() { return import('../../modules/grade/GradePage.vue') },
    showInNav: true,
    showOnHome: true,
    refresh: storeRefresh(function() {
      return import('../../modules/grade/store/useGradeStore').then(function(m) { return { useStore: m.useGradeStore } })
    })
  },
  {
    id: 'club',
    path: '/club',
    label: '选社团',
    icon: '🎭',
    color: 'purple',
    desc: '社团选择与花名册管理',
    component: function() { return import('../../modules/club/ClubPage.vue') },
    showInNav: true,
    showOnHome: true,
    refresh: storeRefresh(function() {
      return import('../../modules/club/store/useClubStore').then(function(m) { return { useStore: m.useClubStore } })
    })
  },
  {
    id: 'dorm',
    path: '/dorm',
    label: '宿舍管理',
    icon: '🏠',
    color: 'cyan',
    desc: '宿舍楼栋、房间、床位分配',
    component: function() { return import('../../modules/dorm/DormPage.vue') },
    showInNav: true,
    showOnHome: true,
    refresh: storeRefresh(function() {
      return import('../../modules/dorm/store/useDormStore').then(function(m) { return { useStore: m.useDormStore } })
    })
  },
  {
    id: 'social-security',
    path: '/social-security',
    label: '社保卡管理',
    icon: '💳',
    color: 'red',
    desc: '社保卡信息、银行开户行搜索',
    component: function() { return import('../../modules/social-security/SocialSecurityPage.vue') },
    showInNav: true,
    showOnHome: true,
    refresh: storeRefresh(function() {
      return import('../../modules/social-security/store/useSocialSecurityStore').then(function(m) { return { useStore: m.useSocialSecurityStore } })
    })
  },
  {
    id: 'hygiene',
    path: '/hygiene',
    label: '卫生值日',
    icon: '🧹',
    color: 'teal',
    desc: '小组分工、值日排班、打印张贴',
    component: function() { return import('../../modules/hygiene/HygienePage.vue') },
    showInNav: true,
    showOnHome: true,
    refresh: storeRefresh(function() {
      return import('../../modules/hygiene/store/useHygieneStore').then(function(m) { return { useStore: m.useHygieneStore } })
    })
  },
  {
    id: 'attendance',
    path: '/attendance',
    label: '考勤管理',
    icon: '📅',
    color: 'amber',
    desc: '每日考勤登记、请假管理、月度汇总',
    component: function() { return import('../../modules/attendance/AttendancePage.vue') },
    showInNav: true,
    showOnHome: true,
    refresh: storeRefresh(function() {
      return import('../../modules/attendance/store/useAttendanceStore').then(function(m) { return { useStore: m.useAttendanceStore } })
    })
  },
  {
    id: 'report',
    path: '/report',
    label: '报表填报',
    icon: '📄',
    color: 'indigo',
    desc: '自定义报表、引用各模块数据、导出',
    component: function() { return import('../../modules/report/ReportPage.vue') },
    showInNav: true,
    showOnHome: true,
    refresh: storeRefresh(function() {
      return import('../../modules/report/store/useReportStore').then(function(m) { return { useStore: m.useReportStore } })
    })
  },
  {
    id: 'award',
    path: '/award',
    label: '奖状管理',
    icon: '🏆',
    color: 'amber',
    desc: '模板排版、批量填词、打印与 PDF',
    component: function() { return import('../../modules/award/AwardPage.vue') },
    showInNav: true,
    showOnHome: true,
    refresh: storeRefresh(function() {
      return import('../../modules/award/store/useAwardStore').then(function(m) { return { useStore: m.useAwardStore } })
    })
  }
]

/** 主导航模块（按注册顺序） */
export const NAV_MODULES = MODULES.filter(function(m) { return m.showInNav })

/** 首页功能模块入口（按注册顺序） */
export const HOME_MODULES = MODULES.filter(function(m) { return m.showOnHome })

/** 刷新全部已注册模块的 store（去重：学生核心 store 只刷一次；单模块失败不阻断其它模块并记录日志） */
export async function refreshAllModuleStores(): Promise<void> {
  const seen = new Set<string>()
  const tasks: Promise<void>[] = []
  for (const m of MODULES) {
    if (!m.refresh) continue
    const key = m.id === 'home' ? 'student' : (m.id === 'basic-info' || m.id === 'difficulty' ? 'student' : m.id)
    if (seen.has(key)) continue
    seen.add(key)
    tasks.push(m.refresh())
  }
  await Promise.all(tasks.map(function(t) {
    return t.catch(function(err) {
      console.error('[模块刷新] 模块 store 刷新失败（已跳过，不影响其它模块）', err)
    })
  }))
}
