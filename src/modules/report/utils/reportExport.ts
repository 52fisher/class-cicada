import type { Report, ReportRow, ReportField } from '../types'
import { toLocalDateString } from '../../../shared/utils/formatHelper'

/** 表头是否已含"姓名"字段（含则不再输出固定姓名列，避免重复） */
function hasNameField(fields: ReportField[]): boolean {
  return fields.some(function(f) { return f.key === 'basic:姓名' })
}

/** 导出报表 Excel：首行=报表标题（若设置），次行=表头，之后=学生数据行 */
export async function exportReportExcel(report: Report, rows: ReportRow[]): Promise<void> {
  const XLSX = await import('xlsx')
  const aoa: unknown[][] = []
  const skipName = hasNameField(report.fields)

  if (report.title) {
    aoa.push([report.title])
  }

  const headers: string[] = ['序号']
  if (!skipName) headers.push('姓名')
  for (const f of report.fields) headers.push(f.label)
  aoa.push(headers)

  rows.forEach(function(row, i) {
    const line: unknown[] = [i + 1]
    if (!skipName) line.push(row.name)
    for (const f of report.fields) {
      line.push(row.values[f.key] ?? '')
    }
    aoa.push(line)
  })

  const ws = XLSX.utils.aoa_to_sheet(aoa)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '报表')
  const fileName = (report.title || '班级报表') + '_' + toLocalDateString() + '.xlsx'
  XLSX.writeFile(wb, fileName)
}

/** 复制报表文本（方便粘贴打印）：标题行 + 表头 + 数据，列用制表符分隔 */
export function reportToText(report: Report, rows: ReportRow[]): string {
  const skipName = hasNameField(report.fields)
  const lines: string[] = []
  if (report.title) lines.push(report.title)
  lines.push(['序号'].concat(skipName ? [] : ['姓名']).concat(report.fields.map(function(f) { return f.label })).join('\t'))
  rows.forEach(function(row, i) {
    lines.push([String(i + 1)].concat(skipName ? [] : [row.name]).concat(report.fields.map(function(f) { return String(row.values[f.key] ?? '') })).join('\t'))
  })
  return lines.join('\n')
}

/** 检查字段列表是否含重复 key（设计器保存前校验） */
export function hasDuplicateKeys(fields: ReportField[]): boolean {
  const seen = new Set<string>()
  for (const f of fields) {
    if (seen.has(f.key)) return true
    seen.add(f.key)
  }
  return false
}
