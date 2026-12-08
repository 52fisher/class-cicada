import type { Exam, ScoreRecord } from '../../../shared/types/common'
import { FIXED_EXPORT_SUBJECTS, TEMPLATE_SUBJECTS, exportSubjectLabel } from './subjectAlias'

/** 从 18 位身份证取 8 位生日（第 7-14 位，如 20120101）；非 18 位返回空 */
export function idBirthPassword(idNumber: string): string {
  const id = String(idNumber || '').trim()
  return id.length === 18 ? id.substring(6, 14) : ''
}

/** 导出列固定 8 科：语文 数学 英语 道法 历史 物理 生物 地理（本次考试未考的科目留空） */
export function fixedSubjectColumns(): string[] {
  return FIXED_EXPORT_SUBJECTS
}

/**
 * 导出单次考试成绩（查分系统导入格式）
 * 表头：学号 | 姓名 | 语文 | 数学 | 英语 | 道法 | 历史 | 物理 | 生物 | 地理 | 总分 | 班级排名 | 密码
 * - 学号：按当前记录顺序重新编号 1..n（连续）
 * - 密码：学生身份证第 7-14 位生日，非 18 位留空
 */
export async function exportExamExcel(exam: Exam): Promise<void> {
  if (exam.records.length === 0) return
  const XLSX = await import('xlsx')

  const headers: string[] = ['学号', '姓名']
  for (const s of FIXED_EXPORT_SUBJECTS) headers.push(exportSubjectLabel(s))
  headers.push('总分', '班级排名', '密码')

  const rows: (string | number)[][] = exam.records.map(function(r: ScoreRecord, i: number) {
    const row: (string | number)[] = [i + 1, r.studentName]
    for (const s of FIXED_EXPORT_SUBJECTS) {
      // 只导出本场考试启用的科目；未考的科目留空
      const v = exam.subjects.indexOf(s) >= 0 ? r.scores[s] : undefined
      row.push(typeof v === 'number' && !isNaN(v) ? v : '')
    }
    row.push(r.total, r.classRank || '', idBirthPassword(r.idNumber))
    return row
  })

  const wsData = [headers, ...rows]
  const ws = XLSX.utils.aoa_to_sheet(wsData)
  ws['!cols'] = [
    { wch: 6 }, { wch: 12 },
    ...FIXED_EXPORT_SUBJECTS.map(function() { return { wch: 8 } }),
    { wch: 8 }, { wch: 10 }, { wch: 12 }
  ]

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, exam.examName || '成绩')
  const fileName = (exam.examName || '成绩') + '_' + exam.examDate + '.xlsx'
  XLSX.writeFile(wb, fileName)
}

/**
 * 导出成绩导入模板（空表带表头）
 * 表头：序号 | 姓名 | 学籍号 | 语文 | 数学 | 英语 | 道德与法治 | 历史 | 物理 | 生物 | 地理
 * 总分与班级排名由系统自动计算，不在模板中
 */
export async function exportTemplate(): Promise<void> {
  const XLSX = await import('xlsx')
  const headers = ['序号', '姓名', '学籍号', ...TEMPLATE_SUBJECTS]
  const ws = XLSX.utils.aoa_to_sheet([headers])
  ws['!cols'] = [
    { wch: 6 }, { wch: 12 }, { wch: 22 },
    ...TEMPLATE_SUBJECTS.map(function() { return { wch: 10 } })
  ]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '成绩导入模板')
  XLSX.writeFile(wb, '成绩导入模板.xlsx')
}
