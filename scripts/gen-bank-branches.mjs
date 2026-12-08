/**
 * 开户行数据预处理器
 * ------------------------------------------------------------------
 * 输入：reference/bankBranches.txt（原始数据，格式「支行全名-12位行号」，一行一条，勿手改）
 * 输出：public/data/bankBranches.index.json      银行名索引（已排序，含分片号/字节偏移/长度）
 *       public/data/bankBranches/p0.txt ... p15.txt  按银行切好的分片数据
 *
 * 为什么要预处理：
 *   14.8 万条 10MB 文本，浏览器端每次都要解码 + 逐行分组，既慢又占内存。
 *   预处理把「分组」搬到构建期做完，运行时只需读一个 200KB 左右的索引，
 *   真正查询某家银行时再按需下载它所在的分片、只解码这一小段文本，
 *   解析量与数据总量彻底解耦（查一家银行只需解析几百行）。
 *
 * 用法：node scripts/gen-bank-branches.mjs [--force]
 *   无 --force 时，如果产物比源文件新就跳过。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'reference', 'bankBranches.txt')
const OUT_INDEX = path.join(ROOT, 'public', 'data', 'bankBranches.index.json')
const OUT_DIR = path.join(ROOT, 'public', 'data', 'bankBranches')
/** 分片数：单家银行永远只落在一个分片里，分片越多单次下载越小 */
const SHARD_COUNT = 16

const force = process.argv.includes('--force')

if (!fs.existsSync(SRC)) {
  console.warn('[gen-bank-branches] 未找到 ' + path.relative(ROOT, SRC) + '，跳过（沿用已有产物）')
  process.exit(0)
}

if (!force && fs.existsSync(OUT_INDEX) && fs.statSync(OUT_INDEX).mtimeMs >= fs.statSync(SRC).mtimeMs) {
  console.log('[gen-bank-branches] 产物已是最新，跳过（需要重建请加 --force）')
  process.exit(0)
}

/** 从「支行全名-行号」提取银行名 */
const FALLBACK_TAILS = ['支行', '信用社', '合作联社', '农商行', '商行']
function bankNameOf(branchName) {
  const i = branchName.indexOf('银行')
  if (i > 0) return branchName.slice(0, i + 2)
  let best = -1
  let bestEnd = 0
  for (const tail of FALLBACK_TAILS) {
    const at = branchName.indexOf(tail)
    if (at > 0 && (best < 0 || at < best)) { best = at; bestEnd = at + tail.length }
  }
  return best > 0 ? branchName.slice(0, bestEnd) : ''
}

/**
 * 少数网点名里根本没写银行（如「宕昌农行长征路分理处」「甘肃省农村信用联合社」），
 * 靠名字归不了类。这类行按支付系统行号（CNAPS）前三位归类——这是人行的标准银行类别码，
 * 比丢弃数据或按上一行猜测都可靠。共 800 余条，占比 0.5%。
 */
const CNAPS_BANK = {
  '102': '中国工商银行',
  '103': '中国农业银行',
  '104': '中国银行',
  '105': '中国建设银行',
  '301': '交通银行',
  '302': '中信银行',
  '303': '中国光大银行',
  '304': '华夏银行',
  '305': '中国民生银行',
  '306': '广发银行',
  '307': '平安银行',
  '308': '招商银行',
  '309': '兴业银行',
  '310': '上海浦东发展银行',
  '311': '恒丰银行',
  '312': '浙商银行',
  '313': '城市商业银行',
  '314': '农村商业银行',
  '315': '村镇银行',
  '316': '外资银行',
  '317': '民营银行',
  '318': '农村合作银行',
  '320': '外资法人银行',
  '401': '城市信用社',
  '402': '农村信用社'
}

const t0 = Date.now()
const text = fs.readFileSync(SRC, 'utf8')
const lines = text.split('\n')

/** bankName -> 该银行的「支行名-行号」行数组 */
const groups = new Map()
let total = 0
let skipped = 0

for (const raw of lines) {
  const line = raw.trim()
  if (!line) continue
  const dash = line.lastIndexOf('-')
  if (dash <= 0) { skipped++; continue }
  const branchName = line.slice(0, dash).trim()
  const code = line.slice(dash + 1).trim()
  if (!branchName || !/^\d{6,}$/.test(code)) { skipped++; continue }
  const bank = bankNameOf(branchName) || CNAPS_BANK[code.slice(0, 3)] || ''
  if (!bank) { skipped++; continue }
  let arr = groups.get(bank)
  if (!arr) { arr = []; groups.set(bank, arr) }
  arr.push(branchName + '-' + code)
  total++
}

// 银行名按中文排序（只在构建期做一次，运行时省掉排序开销）
const collator = new Intl.Collator('zh-Hans-CN')
const names = Array.from(groups.keys()).sort(collator.compare)

// 分片：按数据量从大到小做贪心装箱，保证 16 个分片大小接近
const blocks = names.map(function(name) {
  const list = groups.get(name)
  const body = list.join('\n') + '\n'
  return { name, list, body, bytes: Buffer.byteLength(body) }
})
const shardBytes = new Array(SHARD_COUNT).fill(0)
const shardOf = new Map()
for (const b of blocks.slice().sort(function(a, b2) { return b2.bytes - a.bytes })) {
  let k = 0
  for (let i = 1; i < SHARD_COUNT; i++) if (shardBytes[i] < shardBytes[k]) k = i
  shardOf.set(b.name, k)
  shardBytes[k] += b.bytes
}

// 按银行名顺序写分片，并记录每家在分片内的字节偏移
fs.mkdirSync(OUT_DIR, { recursive: true })
const shardChunks = Array.from({ length: SHARD_COUNT }, function() { return [] })
const shardSizes = new Array(SHARD_COUNT).fill(0)
const index = []

for (const b of blocks) {
  const k = shardOf.get(b.name)
  index.push([b.name, k, shardSizes[k], b.bytes])
  shardChunks[k].push(b.body)
  shardSizes[k] += b.bytes
}

for (let k = 0; k < SHARD_COUNT; k++) {
  const file = path.join(OUT_DIR, 'p' + k + '.txt')
  fs.writeFileSync(file, shardChunks[k].join(''), 'utf8')
}

const payload = { v: 1, total, shards: SHARD_COUNT, banks: index }
fs.writeFileSync(OUT_INDEX, JSON.stringify(payload), 'utf8')

const indexKb = Math.round(fs.statSync(OUT_INDEX).size / 1024)
const shardKb = shardBytes.map(function(b) { return Math.round(b / 1024) })
console.log('[gen-bank-branches] 网点 ' + total + ' 条 / 银行 ' + names.length + ' 家'
  + '，跳过无效行 ' + skipped + '；索引 ' + indexKb + 'KB，分片 ' + SHARD_COUNT
  + ' 个（最大 ' + Math.max.apply(null, shardKb) + 'KB），耗时 ' + (Date.now() - t0) + 'ms')