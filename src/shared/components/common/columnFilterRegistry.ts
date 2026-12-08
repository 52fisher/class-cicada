/**
 * 表头筛选面板的互斥登记表（模块级单例，跨组件实例共享）。
 *
 * 背景：筛选按钮用 @click.stop 阻止冒泡，点另一个列的筛选图标时 document 上的
 * 外部点击监听收不到事件，旧面板不会关闭，多个面板会叠在同一位置互相遮挡。
 * 打开新面板前先关闭登记在案的旧面板，保证同一时刻只有一个面板可见。
 */
let activeCloser: (() => void) | null = null

/** 登记当前面板为唯一打开的面板（会先关闭之前打开的那个） */
export function claimActivePanel(closer: () => void): void {
  if (activeCloser && activeCloser !== closer) activeCloser()
  activeCloser = closer
}

/** 面板关闭/组件卸载时注销登记（只注销自己，避免误清别人的） */
export function releaseActivePanel(closer: () => void): void {
  if (activeCloser === closer) activeCloser = null
}
