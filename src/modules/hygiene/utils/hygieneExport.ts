import type { HygieneDuty, HygieneGroup, HygieneArea, HygieneSettings, HygieneMember } from '../store/useHygieneStore'
import { toLocalDateString } from '../../../shared/utils/formatHelper'

function escapeHtml(s: string): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** 一轮值日小组标签（模式1 = 男生组 + 女生组；模式2 = 单组） */
function dutyGroupLabel(duty: { groupName: string; groupNo: string; group2Name?: string; group2No?: string }): string {
  const g1 = duty.groupName || ('第' + duty.groupNo + '组')
  const g2 = duty.group2Name || (duty.group2No ? '第' + duty.group2No + '组' : '')
  return g2 ? g1 + ' + ' + g2 : g1
}

/** 一轮值日表 → aoa 数据（含标题与表头；无日期/星期/周次） */
function dutyToAoa(duty: HygieneDuty): (string | number)[][] {
  const gl = dutyGroupLabel(duty)
  const rows: (string | number)[][] = [
    ['班级卫生值日表（第' + duty.roundNo + '轮）', '', '', '', '', '', '', ''],
    ['轮次', '值日小组', '序号', '姓名', '性别', '岗位', '区域分类', '卫生区域'],
  ]
  if (duty.assignments.length === 0) {
    rows.push([duty.roundNo, gl, '', '', '', '', '', ''])
    return rows
  }
  duty.assignments.forEach(function(as, i) {
    rows.push([
      duty.roundNo,
      gl,
      i + 1,
      as.name,
      as.gender,
      as.post || '',
      as.category,
      as.areaName
    ])
  })
  return rows
}

/** 导出单轮值日表为 Excel */
export async function exportDutyExcel(duty: HygieneDuty): Promise<void> {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet(dutyToAoa(duty))
  ws['!cols'] = [
    { wch: 8 }, { wch: 16 }, { wch: 6 },
    { wch: 14 }, { wch: 8 }, { wch: 12 }, { wch: 8 }, { wch: 14 }
  ]
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 7 } }
  ]
  XLSX.utils.book_append_sheet(wb, ws, '第' + duty.roundNo + '轮')
  XLSX.writeFile(wb, '卫生值日表_第' + duty.roundNo + '轮_' + toLocalDateString() + '.xlsx')
}

/** 导出全部轮次排班表为 Excel（每轮一个 sheet） */
export async function exportAllDutiesExcel(duties: HygieneDuty[]): Promise<void> {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  for (const duty of duties) {
    const ws = XLSX.utils.aoa_to_sheet(dutyToAoa(duty))
    ws['!cols'] = [
      { wch: 8 }, { wch: 16 }, { wch: 6 },
      { wch: 14 }, { wch: 8 }, { wch: 12 }, { wch: 8 }, { wch: 14 }
    ]
    ws['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 7 } }
    ]
    XLSX.utils.book_append_sheet(wb, ws, ('第' + duty.roundNo + '轮').slice(0, 31))
  }
  XLSX.writeFile(wb, '卫生值日轮次排班_' + toLocalDateString() + '.xlsx')
}

/** 一轮值日表 → 纯文本（可复制粘贴） */
export function dutyToText(duty: HygieneDuty): string {
  const lines: string[] = []
  const gl = dutyGroupLabel(duty)
  lines.push('班级卫生值日表（第' + duty.roundNo + '轮）')
  lines.push('值日小组：' + gl)
  lines.push('序号\t姓名\t性别\t岗位\t区域分类\t卫生区域')
  if (duty.assignments.length === 0) {
    lines.push('（无成员分配）')
  } else {
    duty.assignments.forEach(function(as, i) {
      lines.push(String(i + 1) + '\t' + as.name + '\t' + as.gender + '\t' + (as.post || '') + '\t' + as.category + '\t' + as.areaName)
    })
  }
  return lines.join('\n')
}

const TABLE_STYLE = [
  'table{width:100%;border-collapse:collapse;font-size:13px;}',
  'th,td{border:1px solid #000;padding:4px 4px;text-align:center;}',
  'th{background:#f0f0f0;font-weight:bold;}'
].join('')

/** 一轮值日表 → 可打印 HTML（A4，适合张贴：一行小组，成员明细合并显示） */
export function dutyToPrintHTML(duty: HygieneDuty, title?: string): string {
  const head = title || '班级卫生值日表'
  const gl = dutyGroupLabel(duty)
  const details = duty.assignments.map(function(as, i) {
    return escapeHtml(as.name) + (as.post ? '(' + escapeHtml(as.post) + ')' : '') + '→' + escapeHtml(as.areaName)
  }).join('、')
  const rows = '<tr>' +
    '<td>第' + duty.roundNo + '轮</td>' +
    '<td>' + escapeHtml(gl) + '</td>' +
    '<td style="text-align:left;">' + (details || '（无成员分配）') + '</td>' +
    '</tr>'
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + escapeHtml(head) + '</title>' +
    '<style>' +
    '@page{size:A4 landscape;margin:1.2cm;}' +
    'body{font-family:"Arial","宋体",SimSun,serif;margin:0;padding:0;color:#000;}' +
    'h1{text-align:center;font-size:22px;margin:8px 0 4px;}' +
    '.meta{text-align:center;font-size:14px;margin-bottom:14px;}' +
    TABLE_STYLE +
    '</style></head><body>' +
    '<h1>' + escapeHtml(head) + '</h1>' +
    '<div class="meta">第' + duty.roundNo + '轮&nbsp;&nbsp;&nbsp;&nbsp;本轮一个（组）值日小组，区域责任到人</div>' +
    '<table><thead><tr><th style="width:12%">轮次</th><th style="width:18%">值日小组</th><th>成员分工（姓名(岗位)→区域）</th></tr></thead>' +
    '<tbody>' + rows + '</tbody></table>' +
    '<script>window.onload=function(){window.print()}</scr' + 'ipt></body></html>'
}

/** 一轮值日表 → 明细打印 HTML（逐人一行，便于核对） */
export function dutyToDetailPrintHTML(duty: HygieneDuty, title?: string): string {
  const head = title || '班级卫生值日明细表'
  const gl = dutyGroupLabel(duty)
  let rows: string
  if (duty.assignments.length === 0) {
    rows = '<tr><td>第' + duty.roundNo + '轮</td><td>' + escapeHtml(gl) + '</td><td></td><td></td><td></td><td></td><td></td></tr>'
  } else {
    rows = duty.assignments.map(function(as, i) {
      return '<tr>' +
        '<td>第' + duty.roundNo + '轮</td>' +
        '<td>' + escapeHtml(gl) + '</td>' +
        '<td>' + (i + 1) + '</td>' +
        '<td>' + escapeHtml(as.name) + '</td>' +
        '<td>' + escapeHtml(as.gender) + '</td>' +
        '<td>' + escapeHtml(as.post || '') + '</td>' +
        '<td>' + escapeHtml(as.category) + '</td>' +
        '<td>' + escapeHtml(as.areaName) + '</td>' +
        '</tr>'
    }).join('')
  }
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + escapeHtml(head) + '</title>' +
    '<style>' +
    '@page{size:A4 portrait;margin:1cm;}' +
    'body{font-family:"Arial","宋体",SimSun,serif;margin:0;padding:0;color:#000;}' +
    'h1{text-align:center;font-size:20px;margin:8px 0 4px;}' +
    '.meta{text-align:center;font-size:13px;margin-bottom:10px;}' +
    TABLE_STYLE +
    '</style></head><body>' +
    '<h1>' + escapeHtml(head) + '</h1>' +
    '<div class="meta">第' + duty.roundNo + '轮</div>' +
    '<table><thead><tr><th style="width:9%">轮次</th><th style="width:14%">值日小组</th><th style="width:5%">序号</th><th>姓名</th><th style="width:7%">性别</th><th>岗位</th><th style="width:10%">区域分类</th><th>卫生区域</th></tr></thead>' +
    '<tbody>' + rows + '</tbody></table>' +
    '<script>window.onload=function(){window.print()}</scr' + 'ipt></body></html>'
}

function openPrint(html: string): void {
  const win = window.open('', '_blank')
  if (!win) return
  win.document.write(html)
  win.document.close()
}

/** 打印单轮（总览表） */
export function printDuty(duty: HygieneDuty, title?: string): void {
  openPrint(dutyToPrintHTML(duty, title))
}

/** 打印单轮（逐人明细） */
export function printDutyDetail(duty: HygieneDuty, title?: string): void {
  openPrint(dutyToDetailPrintHTML(duty, title))
}

/** 全部轮次排班 → 打印 HTML（每轮一节） */
export function printAllDuties(duties: HygieneDuty[], title?: string): void {
  const head = title || '班级卫生值日轮次排班表'
  const sections = duties.map(function(duty) {
    return '<div style="page-break-after:always;">' +
      dutyToPrintHTML(duty, '第' + duty.roundNo + '轮').replace(/<script[\s\S]*?<\/script>/i, '') +
      '</div>'
  }).join('')
  openPrint(
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + escapeHtml(head) + '</title>' +
    '<style>@page{size:A4 landscape;margin:1.2cm;}body{font-family:"Arial","宋体",SimSun,serif;color:#000;}' +
    'h1{text-align:center;font-size:22px;margin:8px 0 14px;}' +
    TABLE_STYLE + '</style></head><body>' +
    '<h1>' + escapeHtml(head) + '</h1>' + sections +
    '<script>window.onload=function(){window.print()}</scr' + 'ipt></body></html>'
  )
}

// =====================================================================
// 值日小组名单（从"分组与区域"数据直接导出：组别+成员+岗位，与是否生成值日轮次无关）
// =====================================================================

export interface GroupRosterRow {
  name: string
  post: string
}

export interface GroupRosterGroup {
  /** 组别显示名（如 第一组、第一组（男生组）） */
  label: string
  /** 对应小组 id */
  groupId: string
  rows: GroupRosterRow[]
}

export interface GroupRosterBlock {
  /** 块标题（如 班级室内值日分工名单 / 班级卫生值日分工名单） */
  title: string
  /** 区域分类：室外/室内/空（通用），用于排序与打印色块 */
  category: string
  groups: GroupRosterGroup[]
}

/** 组别显示名：小组名优先，其次"第N组"；按性别分工的组附性别标签 */
function groupDisplayName(g: HygieneGroup | undefined, fallbackNo: string, fallbackName: string): string {
  if (g) {
    const base = g.name || ('第' + g.no + '组')
    return g.gender ? base + '（' + g.gender + '生组）' : base
  }
  return fallbackName || ('第' + fallbackNo + '组')
}

/**
 * 构建值日小组名单分块数据（纯分组数据，不依赖值日轮次）：
 * - 只导出"已分组"的成员（未分组卫生委员监督岗不参与分工，不出现）；
 * - 模式1（按性别分工）：男组/女组按 genderMapping 归属室外/室内块（标题"班级室外/室内值日分工名单"），
 *   无性别（混合）小组归入通用块"班级卫生值日分工名单"；
 * - 模式2（不按性别分工）：全部小组归入通用块"班级卫生值日分工名单"。
 * 块内小组按小组配置顺序（order），成员按加入顺序。
 */
export function buildGroupRosterFromGroups(
  groups: HygieneGroup[],
  members: HygieneMember[],
  settings: HygieneSettings
): GroupRosterBlock[] {
  const blocks: GroupRosterBlock[] = []
  const blockOf = function(category: string): GroupRosterBlock {
    let b = blocks.find(function(x) { return x.category === category })
    if (!b) {
      const title = category === '室外' ? '班级室外值日分工名单' : category === '室内' ? '班级室内值日分工名单' : '班级卫生值日分工名单'
      b = { title: title, category: category, groups: [] }
      blocks.push(b)
    }
    return b
  }
  groups.forEach(function(g) {
    const rows = members
      .filter(function(m) { return m.groupId === g.id })
      .map(function(m) { return { name: m.name, post: m.post || '' } })
    if (rows.length === 0) return
    let cat = ''
    if (settings.mode === 'gender' && g.gender) {
      const maleOut = settings.genderMapping !== '男内女外'
      cat = (g.gender === '男') === maleOut ? '室外' : '室内'
    }
    blockOf(cat).groups.push({ label: groupDisplayName(g, g.no, g.name), groupId: g.id, rows: rows })
  })
  const catOrder = settings.mode === 'gender' && settings.genderMapping === '男内女外' ? ['室内', '室外', ''] : ['室外', '室内', '']
  return blocks.sort(function(a, b) {
    return catOrder.indexOf(a.category) - catOrder.indexOf(b.category)
  })
}

interface AoaResult {
  aoa: (string | number)[][]
  merges: { s: { r: number; c: number }; e: { r: number; c: number } }[]
}

const ROSTER_HEAD = ['组别', '姓名', '分工']

/** 值日小组名单 → Excel aoa + 合并区间（块标题合并、组别纵向合并居中） */
export function groupRosterToAoa(
  groups: HygieneGroup[],
  members: HygieneMember[],
  settings: HygieneSettings
): AoaResult {
  const blocks = buildGroupRosterFromGroups(groups, members, settings)
  const aoa: (string | number)[][] = []
  const merges: AoaResult['merges'] = []
  let r = 0

  blocks.forEach(function(block) {
    aoa.push([block.title, '', ''])
    merges.push({ s: { r: r, c: 0 }, e: { r: r, c: 2 } })
    r++
    aoa.push(ROSTER_HEAD.slice())
    r++
    block.groups.forEach(function(grp) {
      const start = r
      grp.rows.forEach(function(row) {
        aoa.push(['', row.name, row.post])
        r++
      })
      aoa[start][0] = grp.label
      if (r - start > 1) {
        merges.push({ s: { r: start, c: 0 }, e: { r: r - 1, c: 0 } })
      }
    })
  })
  return { aoa: aoa, merges: merges }
}

/** 导出值日小组名单为 Excel（按小组分组，组别合并居中；无需生成值日轮次） */
export async function exportGroupRosterExcel(
  groups: HygieneGroup[],
  members: HygieneMember[],
  settings: HygieneSettings
): Promise<void> {
  const XLSX = await import('xlsx')
  const { aoa, merges } = groupRosterToAoa(groups, members, settings)
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [{ wch: 22 }, { wch: 12 }, { wch: 16 }]
  ws['!merges'] = merges
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '值日分工名单')
  XLSX.writeFile(wb, '卫生值日分工名单_' + toLocalDateString() + '.xlsx')
}

/** 值日小组名单 → 可打印 HTML（A4，室外/室内色块区分，组别 rowspan 合并，可直接打印张贴） */
export function groupRosterPrintHTML(
  groups: HygieneGroup[],
  members: HygieneMember[],
  settings: HygieneSettings,
  title?: string
): string {
  const blocks = buildGroupRosterFromGroups(groups, members, settings)
  const single = blocks.length === 1
  const head = title || (single ? blocks[0].title : '班级卫生值日分工名单')
  const bodyRows: string[] = []
  blocks.forEach(function(block) {
    const isOutdoor = block.category === '室外'
    bodyRows.push(
      '<tr class="area ' + (isOutdoor ? 'outdoor' : 'indoor') + '">' +
      '<th colspan="3">' + escapeHtml(block.title) + '</th></tr>'
    )
    bodyRows.push('<tr class="thead"><th>组别</th><th>姓名</th><th>分工</th></tr>')
    block.groups.forEach(function(grp) {
      const rows = grp.rows.map(function(row) {
        return '<tr>' +
          (row === grp.rows[0] ? '<td rowspan="' + grp.rows.length + '">' + escapeHtml(grp.label) + '</td>' : '') +
          '<td>' + escapeHtml(row.name) + '</td>' +
          '<td>' + escapeHtml(row.post || '—') + '</td>' +
          '</tr>'
      }).join('')
      bodyRows.push(rows)
    })
  })
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + escapeHtml(head) + '</title>' +
    '<style>' +
    '@page{size:A4 portrait;margin:1cm;}' +
    'body{font-family:"Arial","宋体",SimSun,serif;margin:0;padding:0;color:#000;}' +
    'h1{text-align:center;font-size:20px;margin:6px 0 2px;}' +
    '.meta{text-align:center;font-size:13px;margin-bottom:10px;}' +
    'table{width:100%;border-collapse:collapse;font-size:13px;}' +
    'th,td{border:1px solid #000;padding:5px 6px;text-align:center;}' +
    'th{font-weight:bold;}' +
    '.area{font-size:14px;}' +
    '.area.outdoor th{background:#e8f5e9;color:#1b5e20;}' +
    '.area.indoor th{background:#e3f2fd;color:#0d47a1;}' +
    '.thead th{background:#f0f0f0;}' +
    '</style></head><body>' +
    '<h1>' + escapeHtml(head) + '</h1>' +
    (single ? '<div class="meta">组内成员分工到人，按小组张贴执行</div>' : '<div class="meta">按室内/室外分块，组内成员分工到人</div>') +
    '<table>' + bodyRows.join('') + '</table>' +
    '<script>window.onload=function(){window.print()}</scr' + 'ipt></body></html>'
}

/** 打印值日小组名单（无需生成值日轮次） */
export function printGroupRoster(
  groups: HygieneGroup[],
  members: HygieneMember[],
  settings: HygieneSettings,
  title?: string
): void {
  openPrint(groupRosterPrintHTML(groups, members, settings, title))
}
