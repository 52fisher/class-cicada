import { BANK_BIN_TABLE, BANK_NAME_BY_CODE } from '../data/bankBin'

/**
 * 银行卡 BIN（发卡行识别码）查询：
 * 输入卡号 → 命中最长 BIN 前缀 → 银行中文名称。
 *
 * 数据来自 reference/bin.csv + reference/name.csv（生成脚本 scripts/gen-bank-bin.mjs），
 * 1700 个 BIN 一次性建索引，查询为纯前缀匹配，不涉及网络与大数据遍历。
 */

interface BinInfo {
  bank: string
  /** 该 BIN 对应的卡号长度（0 表示数据未给出） */
  length: number
}

let index: Map<string, BinInfo[]> | null = null

function getIndex(): Map<string, BinInfo[]> {
  if (index) return index
  const map = new Map<string, BinInfo[]>()
  const chunks = BANK_BIN_TABLE.split(';')
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]
    const bar = chunk.indexOf('|')
    if (bar <= 0) continue
    const list: BinInfo[] = []
    const items = chunk.slice(bar + 1).split(',')
    for (let j = 0; j < items.length; j++) {
      const colon = items[j].lastIndexOf(':')
      if (colon <= 0) continue
      list.push({
        bank: items[j].slice(0, colon),
        length: Number(items[j].slice(colon + 1)) || 0
      })
    }
    if (list.length > 0) map.set(chunk.slice(0, bar), list)
  }
  index = map
  return map
}

/**
 * 根据卡号识别银行名称。
 * - 卡号先剔除空格/分隔符，至少 6 位才识别（避免半截数字误判）
 * - 从最长前缀向下匹配，同一 BIN 有多张卡时优先取「卡号长度一致」的那条
 * - 识别不出返回空串，由调用方保留手工选择
 */
export function detectBankByCardNo(cardNo: string): string {
  const digits = String(cardNo || '').replace(/\D/g, '')
  if (digits.length < 6) return ''
  const map = getIndex()
  const maxLen = Math.min(10, digits.length)
  for (let len = maxLen; len >= 3; len--) {
    const list = map.get(digits.slice(0, len))
    if (!list) continue
    let hit: BinInfo | undefined
    for (let i = 0; i < list.length; i++) {
      if (list[i].length === digits.length) { hit = list[i]; break }
    }
    // 6 位以上前缀足以定位发卡行，长度对不上也认
    if (!hit && len >= 6) hit = list[0]
    if (!hit) continue
    const name = BANK_NAME_BY_CODE[hit.bank]
    if (name) return name
  }
  return ''
}