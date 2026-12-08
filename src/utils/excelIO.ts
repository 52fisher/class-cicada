import type { Student } from '../shared/types/student'
import { FAMILY_MEMBER_MAX } from '../shared/types/constant'
import { calcPerCapitaIncome, formatDateCell, toLocalDateString, toLocalDateTimeString } from '../shared/utils/formatHelper'

/** 导出学生困难认定基础信息Excel */
export async function exportExcel(students: Student[]): Promise<void> {
  const XLSX = await import('xlsx')
  const headers: string[] = ['序号','姓名','性别','民族','出生年月','身份证号码','入学前户籍所在地','家长手机号码','详细通讯地址','学生寄宿状态','上一期困难等级认定','获得资助项目','金额']
  for (let i = 0; i < FAMILY_MEMBER_MAX; i++) { headers.push('家人' + i, '年龄', '与学生关系', '工作单位', '职业', '年收入', '健康状况') }
  headers.push('人均年收入')
  const aoa: unknown[][] = [headers]
  students.forEach(function(s) {
    const row = [s.seq, s.name, s.gender, s.ethnicity, s.birthDate, s.idNumber, s.formerResidence, s.guardianPhone, s.address, s.boardingStatus, s.lastDifficultyLevel, s.aidProject, s.amount]
    s.familyMembers.forEach(function(m) { row.push(m.name, m.age, m.relation, m.workUnit, m.occupation, m.annualIncome, m.health) })
    row.push(calcPerCapitaIncome(s))
    aoa.push(row)
  })
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1')
  XLSX.writeFile(wb, '学生困难认定基础信息表_编辑后.xlsx')
}

/** 保存数据为JSON文件（v3：只存一维 students 数组） */
export function saveJSON(students: Student[]): void {
  const data = { students, savedAt: toLocalDateTimeString() }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = '学生困难认定数据_' + toLocalDateString() + '.json'
  a.click()
}

/** 从JSON文件加载数据（v3 格式：students 为一维数组） */
export function loadJSON(file: File): Promise<{ students: Student[] }> {
  return new Promise(function(resolve, reject) {
    const reader = new FileReader()
    reader.onload = function(e) {
      try {
        const data = JSON.parse(e.target!.result as string)
        if (!Array.isArray(data.students)) { reject(new Error('文件格式错误')); return }
        resolve({ students: data.students as Student[] })
      } catch {
        reject(new Error('文件格式错误'))
      }
    }
    reader.readAsText(file)
  })
}
