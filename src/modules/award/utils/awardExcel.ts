/** 奖状名单导出（Excel）：用于核对与线下流转，不参与打印 */
import type { AwardBatch } from '../types'
import { FIELD_META } from '../types'
import { textOfItem } from './awardRender'
import { toLocalDateString } from '../../../shared/utils/formatHelper'

const TYPE_LABEL: Record<string, string> = { student: '学生', parent: '家长', other: '其他' }

export async function exportAwardListExcel(batch: AwardBatch, templateName: string): Promise<void> {
  const XLSX = await import('xlsx')
  const headers = ['序号', '获奖人', '类型', '班级', '荣誉称号', '名次', '评语', '鼓励语', '颁发单位', '落款日期', '已打印次数', '最近打印时间', '备注']
  const rows: (string | number)[][] = [headers]
  batch.items.forEach(function(it, i) {
    rows.push([
      i + 1,
      it.recipient || '',
      TYPE_LABEL[it.recipientType] || '其他',
      textOfItem(it, 'className'),
      textOfItem(it, 'honor'),
      textOfItem(it, 'rank'),
      textOfItem(it, 'comment'),
      textOfItem(it, 'encouragement'),
      textOfItem(it, 'issuer'),
      textOfItem(it, 'date'),
      it.printedCount || 0,
      it.lastPrintedAt || '',
      it.remark || ''
    ])
  })
  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = [
    { wch: 6 }, { wch: 12 }, { wch: 6 }, { wch: 12 }, { wch: 16 }, { wch: 12 },
    { wch: 40 }, { wch: 24 }, { wch: 22 }, { wch: 16 }, { wch: 10 }, { wch: 18 }, { wch: 18 }
  ]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '奖状名单')
  const safe = (batch.title || '奖状').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)
  const tplSafe = (templateName || '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 30)
  const name = '奖状名单_' + safe + (tplSafe ? '_' + tplSafe : '') + '_' + toLocalDateString() + '.xlsx'

  // 用 Blob + a[download] 主动下载（与 PDF 导出一致的路径，避免 writeFile 在部分环境下不触发下载）
  const array = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
  const blob = new Blob([array], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(function() { URL.revokeObjectURL(url) }, 2000)
}

/** 表头文案（导出说明用） */
export function awardFieldLabels(): string[] {
  return ['获奖人'].concat(
    ['honor', 'rank', 'comment', 'encouragement', 'issuer', 'date', 'className'].map(function(k) {
      return FIELD_META[k as keyof typeof FIELD_META].label
    })
  )
}
