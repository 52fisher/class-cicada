import type { MonthStudentStat } from '../store/useAttendanceStore'
import type { DayDetailRow } from '../store/useAttendanceStore'

type Totals = { attended: number; late: number; early: number; leaveAffair: number; leaveSick: number; absent: number; official: number; expected: number; abnormal: number; leaveSpan: number }

/** 明细导出的一行（含姓名） */
export type DetailExportRow = DayDetailRow & { name: string }

/** 导出某月汇总 Excel（每人一行：各状态次数 + 出勤率；末尾合计行；表头中文固定） */
export async function exportMonthSummaryExcel(
  schoolYear: string,
  月份: number,
  list: MonthStudentStat[],
  totals: Totals
): Promise<void> {
  const XLSX = await import('xlsx')
  // 前 11 列与原表头保持一致（学校既有模板不变），新增口径追加在后面
  const header = ['序号', '姓名', '出勤', '迟到', '早退', '事假', '病假', '旷课', '公假', '应出勤天数', '出勤率', '异常次数', '请假天数(含周末)']
  const rows: (string | number)[][] = [header]
  list.forEach(function(st, i) {
    rows.push([
      i + 1, st.name,
      st.attended, st.late, st.early, st.leaveAffair, st.leaveSick, st.absent, st.official,
      st.expected,
      (st.rate * 100).toFixed(1) + '%',
      st.abnormal,
      st.leaveSpan
    ])
  })
  rows.push(['合计', '', totals.attended, totals.late, totals.early, totals.leaveAffair, totals.leaveSick, totals.absent, totals.official, totals.expected, '', totals.abnormal, totals.leaveSpan])

  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = header.map(function(h) {
    return { wch: h === '姓名' ? 18 : h === '请假天数(含周末)' ? 16 : 9 }
  })
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '考勤汇总')
  const 年月 = schoolYear.replace('/', '-') + '-' + String(月份).padStart(2, '0')
  XLSX.writeFile(wb, '考勤汇总_' + 年月 + '.xlsx')
}

/**
 * 导出某月逐日考勤明细。
 * 每一天都按“有效状态”输出（请假中自动推导的事假/病假也会列出），并标注来源是手动还是请假。
 */
export async function exportMonthDetailExcel(
  schoolYear: string,
  月份: number,
  days: { date: string; rows: DetailExportRow[]; registered: boolean }[]
): Promise<void> {
  const XLSX = await import('xlsx')
  const rows: (string | number)[][] = []
  rows.push(['考勤明细（' + schoolYear + ' ' + 月份 + '月）'])
  rows.push([])
  rows.push(['日期', '学生姓名', '状态', '来源', '备注', '请假说明'])
  for (const d of days) {
    const dateText = d.date.slice(5)
    if (d.rows.length === 0) {
      rows.push([dateText, d.registered ? '（全员出勤）' : '（未登记）', '', '', '', ''])
      continue
    }
    for (const r of d.rows) {
      rows.push([
        dateText,
        r.name,
        r.status,
        r.source === 'leave' ? '请假自动' : '手动标记',
        r.remark,
        r.leaveType ? r.leaveType + ':' + r.leaveReason : ''
      ])
    }
  }
  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = [{ wch: 12 }, { wch: 16 }, { wch: 8 }, { wch: 12 }, { wch: 24 }, { wch: 28 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '考勤明细')
  XLSX.writeFile(wb, '考勤明细_' + schoolYear.replace('/', '-') + '-' + String(月份).padStart(2, '0') + '.xlsx')
}

/** 导出请假台账（每条请假一行，含状态/天数/剩余天数） */
export async function exportLeaveLedger(
  schoolYear: string,
  月份: number,
  rowsIn: { name: string; type: string; startDate: string; endDate: string; lastDay: string; days: number; phase: string; remain: number; reason: string; remark: string; returned: string }[]
): Promise<void> {
  const XLSX = await import('xlsx')
  const header = ['序号', '姓名', '类型', '开始日期', '计划结束', '实际结束', '请假天数', '当前状态', '剩余天数', '请假原因', '备注', '实际返校']
  const rows: (string | number)[][] = [header]
  rowsIn.forEach(function(r, i) {
    rows.push([i + 1, r.name, r.type, r.startDate, r.endDate, r.lastDay, r.days, r.phase, r.remain, r.reason, r.remark, r.returned])
  })
  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = [{ wch: 6 }, { wch: 14 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 28 }, { wch: 24 }, { wch: 12 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '请假台账')
  XLSX.writeFile(wb, '请假台账_' + schoolYear.replace('/', '-') + '-' + String(月份).padStart(2, '0') + '.xlsx')
}
