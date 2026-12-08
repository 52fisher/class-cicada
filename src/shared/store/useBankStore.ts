import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import type { BankBranch } from '../types/common'
import { BANK_INDEX_URL, BANK_SHARD_URL } from '../types/constant'

/**
 * 开户行数据（14.8 万条网点 / 10MB 原始文本）
 *
 * 数据已由 scripts/gen-bank-branches.mjs 在构建期预处理好，运行时不再整表解析：
 *   1. public/data/bankBranches.index.json —— 银行名索引（已按中文排序），约 290KB，
 *      每项带 [银行名, 分片号, 分片内字节偏移, 字节长度]；
 *   2. public/data/bankBranches/p0..p15.txt —— 按银行切开的 16 个分片，单家银行只落在一个分片里。
 *
 * 查询某家银行时：下载它所在的单个分片（gzip 后约 30~80KB）→ 只解码这一小段字节 → 逐行切分。
 * 解析量与实际数据总量解耦（查一家银行只解析几百行），首次打开页面也只需拉 290KB 索引，
 * 既不会出现长任务，也不再需要 148k 个对象常驻内存。
 */

/** 索引单项（与生成脚本输出一致） */
interface BankEntry {
  name: string
  shard: number
  offset: number
  length: number
}

interface BankIndexPayload {
  v: number
  total: number
  shards: number
  banks: [string, number, number, number][]
}

let entries: BankEntry[] = []
let byName: Map<string, BankEntry> | null = null
let pending: Promise<void> | null = null

/** 分片字节缓存（只缓存被检索过的分片）与在途请求 */
const shardCache = new Map<number, Uint8Array>()
const shardPending = new Map<number, Promise<Uint8Array | null>>()

const decoder = new TextDecoder('utf-8')
const SEARCH_LIMIT = 50
const MAX_BANK_MATCH = 30

function mark(name: string): void {
  if (typeof performance !== 'undefined' && performance.mark) performance.mark(name)
}

async function loadShard(id: number): Promise<Uint8Array | null> {
  const cached = shardCache.get(id)
  if (cached) return cached
  const inflight = shardPending.get(id)
  if (inflight) return inflight
  const task = (async function() {
    try {
      mark('bank-shard:start')
      const resp = await fetch(BANK_SHARD_URL + 'p' + id + '.txt')
      if (!resp.ok) throw new Error('HTTP ' + resp.status)
      const buf = await resp.arrayBuffer()
      mark('bank-shard:end')
      if (typeof performance !== 'undefined' && performance.measure) {
        performance.measure('bank-shard', 'bank-shard:start', 'bank-shard:end')
      }
      const bytes = new Uint8Array(buf)
      shardCache.set(id, bytes)
      return bytes
    } catch (e) {
      console.error('加载银行分片失败:', e)
      return null
    } finally {
      shardPending.delete(id)
    }
  })()
  shardPending.set(id, task)
  return task
}

/** 「支行全名-行号」→ BankBranch */
function toBranch(line: string): BankBranch {
  const dash = line.lastIndexOf('-')
  return { name: line.slice(0, dash), branchNumber: line.slice(dash + 1) }
}

/** 解码某个银行条目对应的字节区，得到该行的原始行数组 */
function linesOf(entry: BankEntry, bytes: Uint8Array): string[] {
  const text = decoder.decode(bytes.subarray(entry.offset, entry.offset + entry.length))
  return text.split('\n')
}

export const useBankStore = defineStore('bank', function() {
  const bankNames = shallowRef<string[]>([])
  const loaded = ref(false)
  const loading = ref(false)
  const total = ref(0)

  /** 加载银行名索引（并发调用只会真正请求一次） */
  async function loadBankIndex(): Promise<void> {
    if (loaded.value) return
    if (pending) return pending
    loading.value = true
    pending = (async function() {
      const canMark = typeof performance !== 'undefined' && !!performance.measure
      if (canMark) mark('bank-data:start')
      try {
        const resp = await fetch(BANK_INDEX_URL)
        if (!resp.ok) throw new Error('HTTP ' + resp.status)
        const payload = (await resp.json()) as BankIndexPayload
        entries = payload.banks.map(function(b) {
          return { name: b[0], shard: b[1], offset: b[2], length: b[3] }
        })
        byName = new Map(entries.map(function(e) { return [e.name, e] }))
        bankNames.value = entries.map(function(e) { return e.name })
        total.value = payload.total
        loaded.value = true
      } catch (e) {
        console.error('加载银行索引失败:', e)
      } finally {
        if (canMark) {
          mark('bank-data:end')
          performance.measure('bank-data', {
            start: 'bank-data:start',
            end: 'bank-data:end',
            detail: { banks: bankNames.value.length, total: total.value }
          })
        }
        loading.value = false
        pending = null
      }
    })()
    return pending
  }

  /** 把用户输入的银行名解析成若干条目：先精确命中，再退化为包含匹配 */
  function resolveEntries(bankName: string): BankEntry[] {
    if (!byName) return []
    const key = bankName.trim()
    if (!key) return []
    const exact = byName.get(key)
    if (exact) return [exact]
    const out: BankEntry[] = []
    for (const e of entries) {
      if (e.name.indexOf(key) >= 0) {
        out.push(e)
        if (out.length >= MAX_BANK_MATCH) break
      }
    }
    return out
  }

  /** 搜索支行：空格分隔的关键词需全部命中，最多 50 条 */
  async function searchBranches(bankName: string, keyword: string): Promise<BankBranch[]> {
    const targets = resolveEntries(bankName)
    if (targets.length === 0) return []

    const keywords = keyword.toLowerCase().trim().split(/\s+/).filter(Boolean)
    const out: BankBranch[] = []

    for (const entry of targets) {
      const bytes = await loadShard(entry.shard)
      if (!bytes) continue
      const lines = linesOf(entry, bytes)
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        if (!line) continue
        if (keywords.length > 0) {
          const lower = line.toLowerCase()
          let hit = true
          for (let k = 0; k < keywords.length; k++) {
            if (lower.indexOf(keywords[k]) < 0) { hit = false; break }
          }
          if (!hit) continue
        }
        out.push(toBranch(line))
        if (out.length >= SEARCH_LIMIT) return out
      }
    }
    return out
  }

  /** 某银行下的支行（不传关键词时返回前 50 条） */
  function getBranchesByBank(bankName: string): Promise<BankBranch[]> {
    return searchBranches(bankName, '')
  }

  /** 预取某家银行所在的分片（用于打开编辑框、选定银行时提前下载，搜索时就无需再等） */
  function prefetchBank(bankName: string): void {
    const entry = resolveEntries(bankName)[0]
    if (entry) void loadShard(entry.shard)
  }

  return {
    bankNames, loaded, loading, total,
    loadBankIndex, getBranchesByBank, searchBranches, prefetchBank
  }
})