import type { MonthStudentStat } from '../store/useAttendanceStore'
import type { AttendanceRecord, LeaveRecord } from '../types'

/** 导出某月汇总 Excel（每人一行：各状态次数 + 出勤率；末尾合计行；表头中文固定） */
export async function exportMonthSummaryExcel(
  schoolYear: string,
  月份: number,
  list: MonthStudentStat[],
  totals: { late: number; early: number; leaveAffair: number; leaveSick: number; absent: number; official: number; expected: number }
): Promise<void> {
  const XLSX = await import('xlsx')
  const header = ['序号', '姓名', '出勤', '迟到', '早退', '事假', '病假', '旷课', '公假', '应出勤天数', '出勤率']
  const rows: (string | number)[][] = [header]
  list.forEach(function(st, i) {
    rows.push([
      i + 1, st.name,
      st.attended, st.late, st.early, st.leaveAffair, st.leaveSick, st.absent, st.official,
      st.expected,
      (st.rate * 100).toFixed(1) + '%'
    ])
  })
  rows.push(['合计', '', '', totals.late, totals.early, totals.leaveAffair, totals.leaveSick, totals.absent, totals.official, totals.expected, ''])

  const ws = XLSX.utils.aoa_to_sheet(rows)
  // 列宽
  ws['!cols'] = header.map(function(h) {
    return { wch: h === '姓名' ? 18 : 9 }
  })
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '考勤汇总')
  const 年月 = schoolYear.replace('/', '-') + '-' + String(月份).padStart(2, '0')
  XLSX.writeFile(wb, '考勤汇总_' + 年月 + '.xlsx')
}

/** 导出某月逐日考勤明细（每天一张表头行：日期+异常学生名单；便于打印张贴核对） */
export async function exportMonthDetailExcel(
  schoolYear: string,
  月份: number,
  dates: string[],
  dayRecordsFn: (date: string) => AttendanceRecord[],
  leaves: LeaveRecord[]
): Promise<void> {
  const XLSX = await import('xlsx')
  const rows: (string | number)[][] = []
  rows.push(['考勤明细（' + schoolYear + ' ' + 月份 + '月）'])
  rows.push([])
  rows.push(['日期', '学生姓名', '状态', '备注', '当天是否在请假记录中'])
  for (const d of dates) {
    const recs = dayRecordsFn(d)
    const dateText = d.slice(5)
    if (recs.length === 0) {
      rows.push([dateText, '（全员出勤）', '', '', ''])
    } else {
      for (const r of recs) {
        const leave = leaves.find(function(l) {
          return l.idNumber === r.idNumber && l.startDate <= r.date && r.date <= l.endDate
        })
        rows.push([dateText, r.name, r.status, r.remark, leave ? leave.type + ':' + leave.reason : ''])
      }
    }
  }
  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = [{ wch: 12 }, { wch: 16 }, { wch: 8 }, { wch: 24 }, { wch: 28 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '考勤明细')
  XLSX.writeFile(wb, '考勤明细_' + schoolYear.replace('/', '-') + '-' + String(月份).padStart(2, '0') + '.xlsx')
}
