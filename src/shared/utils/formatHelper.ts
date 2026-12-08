import type { Student, FamilyMember, FamilyInfo, StudentStatus } from '../types/student'

/** HTML转义 */
export function escapeHtml(s: string): string {
  if (!s) return ''
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** 本地日期 YYYY-MM-DD（避免 toISOString 的 UTC 偏移：北京时间凌晨本地日期会差一天） */
export function toLocalDateString(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return y + '-' + m + '-' + d
}

/** 本地日期时间 YYYY-MM-DD HH:mm:ss（替代 toISOString()：展示与保存统一使用本地时间） */
export function toLocalDateTimeString(date: Date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0')
  const mi = String(date.getMinutes()).padStart(2, '0')
  const s = String(date.getSeconds()).padStart(2, '0')
  return toLocalDateString(date) + ' ' + h + ':' + mi + ':' + s
}

/** 从身份证号提取出生日期（YYYY-MM-DD） */
export function extractBirthFromId(id: string): string {
  if (!id || id.length !== 18) return ''
  const year = id.substring(6, 10)
  const month = id.substring(10, 12)
  const day = id.substring(12, 14)
  return year + '-' + month + '-' + day
}

/** 从身份证号提取性别 */
export function extractGenderFromId(id: string): string {
  if (!id || id.length !== 18) return ''
  return parseInt(id.charAt(16)) % 2 === 1 ? '男' : '女'
}

/** 从身份证提取8位生日(YYYYMMDD) */
export function extractBirthdayCode(id: string): string {
  if (!id || id.length !== 18) return ''
  return id.substring(6, 14)
}

/** 判断学生填写完整状态（8个必填字段 + 至少1位家庭成员） */
export function getStudentStatus(student: Student): StudentStatus {
  const required: (keyof Student)[] = ['name', 'gender', 'ethnicity', 'birthDate', 'idNumber', 'formerResidence', 'guardianPhone', 'address']
  let filled = 0
  for (const field of required) {
    if (student[field] && String(student[field]).trim()) filled++
  }
  const hasMembers = student.familyMembers && student.familyMembers.some(function(m) { return m.name })
  if (filled === required.length && hasMembers) return 'complete'
  if (filled > 0 || hasMembers) return 'partial'
  return 'empty'
}

/** 计算家庭人均年收入 */
export function calcPerCapitaIncome(student: Student): number {
  if (!student.familyMembers || student.familyMembers.length === 0) return 0
  let total = 0
  let count = 1 // 含学生本人
  student.familyMembers.forEach(function(m: FamilyMember) {
    if (m.name) {
      count++
      const income = parseFloat(m.annualIncome || '0')
      if (!isNaN(income)) total += income
    }
  })
  return count > 0 ? Math.round(total / count) : 0
}

/** 根据学生姓名查找家庭信息 */
export function findFamilyInfo(studentName: string, familyInfoList: FamilyInfo[]): FamilyInfo | undefined {
  return familyInfoList.find(function(f) { return f.name === studentName })
}

/** 生成智能预测数据（困难认定编辑器使用） */
export function getPredictions(student: Student, familyInfoList: FamilyInfo[]): import('../types/student').PredictionResult | null {
  const fi = findFamilyInfo(student.name, familyInfoList)
  if (!fi) return null
  const preds: import('../types/student').PredictionResult['basic'] = []

  if (fi.ethnicity && fi.ethnicity !== student.ethnicity) preds.push({ field: 'ethnicity', value: fi.ethnicity, label: '民族' })
  if (fi.gender && fi.gender !== student.gender) preds.push({ field: 'gender', value: fi.gender, label: '性别' })
  if (fi.idNumber && fi.idNumber !== student.idNumber) preds.push({ field: 'idNumber', value: fi.idNumber, label: '身份证号码' })
  if (fi.householdAddress && fi.householdAddress !== student.formerResidence) preds.push({ field: 'formerResidence', value: fi.householdAddress, label: '入学前户籍所在地' })
  const phone = fi.fatherPhone || fi.motherPhone || ''
  if (phone && phone !== student.guardianPhone) preds.push({ field: 'guardianPhone', value: phone, label: '家长手机号码' })
  if (fi.currentAddress && fi.currentAddress !== student.address) preds.push({ field: 'address', value: fi.currentAddress, label: '详细通讯地址' })
  if (fi.difficultyLevel && fi.difficultyLevel !== student.lastDifficultyLevel) preds.push({ field: 'lastDifficultyLevel', value: fi.difficultyLevel, label: '困难等级' })

  const memberPreds: import('../types/student').PredictionResult['members'] = []
  // 父/母姓名、工作单位由"家庭成员"按与学生关系维护，家庭信息不再单独存储，故不生成父/母成员预测

  return { basic: preds, members: memberPreds, fi: fi }
}

/** Excel日期格式化：兼容Excel序列号 / Date / 字符串 */
export function formatDateCell(v: unknown): string {
  if (!v && v !== 0) return ''
  if (typeof v === 'number' && v > 30000 && v < 60000) {
    // Excel serial date
    const date = new Date((v - 25569) * 86400 * 1000)
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    return y + '-' + m + '-' + d
  }
  if (v instanceof Date && !isNaN(v.getTime())) {
    const y = v.getFullYear()
    const m = String(v.getMonth() + 1).padStart(2, '0')
    const d = String(v.getDate()).padStart(2, '0')
    return y + '-' + m + '-' + d
  }
  return String(v)
}
