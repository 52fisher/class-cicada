/**
 * 生成银行卡 BIN → 银行名称数据模块
 *
 *   数据源：reference/bin.csv（BIN、银行代码、卡类型、卡号长度）
 *           reference/name.csv（银行代码 → 中文名称）
 *   产物：  src/shared/data/bankBin.ts
 *
 * 用法：node scripts/gen-bank-bin.mjs
 * 说明：数据更新后重跑一次即可，产物请勿手工修改。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const binCsv = path.join(root, 'reference', 'bin.csv')
const nameCsv = path.join(root, 'reference', 'name.csv')
const outFile = path.join(root, 'src', 'shared', 'data', 'bankBin.ts')

/** 极简 CSV 解析：本数据无引号、无逗号嵌套 */
function readCsv(file) {
  return fs.readFileSync(file, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map(function (l) { return l.trim() })
    .filter(Boolean)
    .map(function (l) { return l.split(',') })
}

const nameRows = readCsv(nameCsv)
const nameHeader = nameRows.shift()
const iCode = nameHeader.indexOf('bank')
const iName = nameHeader.indexOf('name')

/** 代码 → 中文名 */
const names = new Map()
for (const row of nameRows) {
  const code = (row[iCode] || '').trim()
  const name = (row[iName] || '').trim()
  if (code && name) names.set(code, name)
}

const binRows = readCsv(binCsv)
const binHeader = binRows.shift()
const iBin = binHeader.indexOf('bin')
const iBank = binHeader.indexOf('bank')
const iType = binHeader.indexOf('type')
const iLen = binHeader.indexOf('length')

/** BIN -> [{ bank, type, length }]，同一 BIN 可能对应多张卡（长度不同） */
const bins = new Map()
for (const row of binRows) {
  const bin = (row[iBin] || '').trim()
  const bank = (row[iBank] || '').trim()
  if (!bin || !bank || !/^\d+$/.test(bin)) continue
  if (!bins.has(bin)) bins.set(bin, [])
  bins.get(bin).push({
    bank,
    type: (row[iType] || '').trim(),
    length: Number(row[iLen]) || 0
  })
}

// 长 BIN 优先（621056801 应先于 621056 命中）
const binKeys = Array.from(bins.keys()).sort(function (a, b) {
  return b.length - a.length || a.localeCompare(b)
})
const table = binKeys.map(function (bin) {
  const list = bins.get(bin).map(function (x) { return x.bank + ':' + x.length })
  return bin + '|' + list.join(',')
}).join(';')

const nameEntries = Array.from(names.entries())
  .sort(function (a, b) { return a[0].localeCompare(b[0]) })
  .map(function (e) { return '  ' + JSON.stringify(e[0]) + ': ' + JSON.stringify(e[1]) })
  .join(',\n')

const banner = [
  '/**',
  ' * 银行卡 BIN → 银行名称（自动生成，请勿手改）',
  ' *',
  ' * 生成：node scripts/gen-bank-bin.mjs',
  ' * 数据：reference/bin.csv（' + binKeys.length + ' 个 BIN）、reference/name.csv（' + names.size + ' 家银行）',
  ' * 说明：一个 BIN 可能对应多张卡，因此值是「银行代码:卡号长度」的列表。',
  ' */'
].join('\n')

const content = banner + '\n\n' +
  '/** 银行代码 → 中文名称 */\n' +
  'export const BANK_NAME_BY_CODE: Record<string, string> = {\n' + nameEntries + '\n}\n\n' +
  '/** BIN 表：`BIN|银行代码:卡号长度,...` 以分号分隔，按 BIN 长度倒序 */\n' +
  'export const BANK_BIN_TABLE = ' + JSON.stringify(table) + '\n'

fs.mkdirSync(path.dirname(outFile), { recursive: true })
fs.writeFileSync(outFile, content, 'utf8')
console.log('[gen-bank-bin] ' + binKeys.length + ' BIN / ' + names.size + ' 银行 → ' + path.relative(root, outFile))