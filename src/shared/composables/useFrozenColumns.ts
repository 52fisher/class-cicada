/**
 * 表格冻结列公共逻辑（类似 Excel 冻结窗格）
 *
 * 能力：
 * - 点击任意列头「冻结至此」→ 首列到该列保持固定（position: sticky; left 累计宽度）
 * - 再点当前冻结边界列 → 取消全部冻结
 * - 冻结位置按表格独立持久化到 localStorage，刷新/重开保留
 * - 列宽由表头实际渲染宽度动态测量，窗口/列变化自动重算
 *
 * 用法：
 *   const fc = useFrozenColumns({ storageKey: 'fc_xxx', defaultCols: 3 })
 *   fc.bind(headRowRef, tableWrapRef)   // onMounted 内绑定
 *   表头：<FrozenTh :index="i" :frozen="fc.isFrozen(i)" :boundary="fc.isBoundary(i)" :styleObj="fc.colStyle(i)" @toggle="fc.toggle">列名</FrozenTh>
 *   表体：<td :class="fc.colClass(i)" :style="fc.colStyle(i)">…</td>
 */
import { ref, onMounted, onBeforeUnmount, watch, type Ref } from 'vue'

export interface UseFrozenColumnsOptions {
  /** localStorage 键（每表格独立，勿跨表共用） */
  storageKey: string
  /** 默认冻结列数（无历史记忆时生效），动态列可传函数（如报表页跟随姓名列位置） */
  defaultCols: number | (() => number)
}

export function useFrozenColumns(opts: UseFrozenColumnsOptions) {
  /** 当前冻结列数（0 = 未冻结） */
  const frozenCols = ref(0)
  /** 表头总列数 */
  const totalCols = ref(0)
  /** 每列 left 起点（前 i 列累计宽度），下标 = 列 index（0 基） */
  const lefts = ref<number[]>([])

  let headEl: HTMLElement | null = null
  let ro: ResizeObserver | null = null
  let rafId = 0
  let inited = false

  function resolveDefault(): number {
    return typeof opts.defaultCols === 'function' ? opts.defaultCols() : opts.defaultCols
  }

  function clampTotal(n: number): number {
    return Math.max(0, Math.min(n, totalCols.value))
  }

  /** 测量表头各列累计宽度；列数收窄时冻结数自动收缩 */
  function measure() {
    if (!headEl) return
    const n = headEl.children.length
    if (n === 0) return
    totalCols.value = n
    const arr: number[] = []
    let acc = 0
    for (let i = 0; i < n; i++) {
      arr.push(acc)
      acc += (headEl.children[i] as HTMLElement).offsetWidth
    }
    lefts.value = arr
    if (frozenCols.value > n) {
      frozenCols.value = n
      persist()
    }
  }

  /** 载入初始冻结状态：历史记忆优先，否则使用默认值 */
  function loadInitial() {
    if (!headEl) return
    measure()
    const raw = localStorage.getItem(opts.storageKey)
    if (raw !== null && raw !== '') {
      const saved = Number(raw)
      if (Number.isFinite(saved) && saved >= 0) {
        frozenCols.value = clampTotal(saved)
        return
      }
    }
    frozenCols.value = clampTotal(resolveDefault())
  }

  function persist() {
    try {
      localStorage.setItem(opts.storageKey, String(frozenCols.value))
    } catch {
      /* 隐私模式等场景忽略持久化失败 */
    }
  }

  /** 设置冻结到第 n 列（n = 0 表示取消冻结） */
  function setFrozen(n: number) {
    frozenCols.value = clampTotal(n)
    persist()
  }

  /** 点击第 i 列（0 基）冻结按钮：冻结到此列；再点当前边界列则取消 */
  function toggle(i: number) {
    if (frozenCols.value === i + 1) setFrozen(0)
    else setFrozen(i + 1)
  }

  /** 该列是否处于冻结区 */
  function isFrozen(i: number): boolean {
    return i < frozenCols.value
  }

  /** 该列是否为当前冻结边界（按钮高亮） */
  function isBoundary(i: number): boolean {
    return i === frozenCols.value - 1
  }

  /** td/th 冻结 class */
  function colClass(i: number): Record<string, boolean> {
    return { 'fc-frozen': isFrozen(i) }
  }

  /** td/th 冻结 left 样式（未冻结时返回 undefined） */
  function colStyle(i: number): Record<string, string> | undefined {
    return isFrozen(i) && lefts.value[i] !== undefined
      ? { left: lefts.value[i] + 'px' }
      : undefined
  }

  function onWindowResize() {
    cancelAnimationFrame(rafId)
    rafId = requestAnimationFrame(function() { measure() })
  }

  /** 绑定表头行与滚动容器，启动测量与监听（在 setup 中调用即可，内部 onMounted 执行；
   *  表格为 v-if 条件渲染时，headRef 由 null 变为元素会自动重绑，无需外部处理） */
  function bind(headRef: Ref<HTMLElement | null>) {
    function initBinding() {
      if (inited || !headEl) return
      inited = true
      loadInitial()
      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(function() { measure() })
        ro.observe(headEl)
      }
      window.addEventListener('resize', onWindowResize)
    }
    onMounted(function() {
      headEl = headRef.value
      if (headEl) initBinding()
    })
    watch(headRef, function(el) {
      headEl = el
      if (el) initBinding()
    }, { flush: 'post' })
    onBeforeUnmount(function() {
      ro?.disconnect()
      window.removeEventListener('resize', onWindowResize)
      headEl = null
    })
  }

  return {
    frozenCols,
    totalCols,
    lefts,
    bind,
    toggle,
    setFrozen,
    isFrozen,
    isBoundary,
    colClass,
    colStyle,
  }
}
