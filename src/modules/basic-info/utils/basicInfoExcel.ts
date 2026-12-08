import type { Student, FamilyMember } from '../../../shared/types/student'
import { FAMILY_MEMBER_MAX } from '../../../shared/types/constant'
import { formatDateCell, toLocalDateString } from '../../../shared/utils/formatHelper'
import { normalizeMember } from '../../../shared/utils/storage'
import { tagsToText, resolveTagCodesByName } from '../../../shared/types/specialTag'

/**
 * 统一"学生基础信息表"模板/导入工具（v3）
 * 列结构 = 学生基本信息(18列) + 家庭成员(6组×7列) + 家庭基本信息(7列，允许留空)
 * v3 起家庭信息直接并入学生记录（一条记录一份数据）：父/母姓名、工作单位由"家庭成员"按与学生关系
 * （父子/父女/母子/母女）维护，家庭基本信息只保留 父亲/母亲联系电话、学生户籍地、补助类型、备注，
 * "现居住地址/困难等级"与学生的"详细通讯地址/上一期困难等级认定"合并为同一字段。
 * v1.6.0 起新增"特殊学生标签"列（标准中文名顿号分隔），导入按标签库反查编码，统计口径统一。
 */

const STUDENT_HEADERS = [
  '序号', '姓名', '性别', '民族', '出生年月', '身份证号码', '入学前户籍所在地',
  '家长手机号码', '详细通讯地址', '学生寄宿状态', '年级', '班级', '保险购买情况',
  '社保购买情况', '上一期困难等级认定', '获得资助项目', '金额', '特殊学生标签'
]

const MEMBER_FIELDS = ['姓名', '年龄', '与学生关系', '工作单位', '职业', '年收入', '健康状况']

/** 家庭成员英文字段（与 MEMBER_FIELDS 中文表头一一对应，导出按此顺序逐列写入） */
const MEMBER_KEYS: (keyof FamilyMember)[] = ['name', 'age', 'relation', 'workUnit', 'occupation', 'annualIncome', 'health']

const FAMILY_HEADERS = [
  '父亲联系电话', '母亲联系电话', '学生户籍地', '现居住地址', '困难等级', '补助类型', '备注'
]

/** 完整表头（含成员分组与家庭基本信息） */
function buildAllHeaders(): string[] {
  const headers = STUDENT_HEADERS.slice()
  for (let i = 0; i < FAMILY_MEMBER_MAX; i++) {
    for (const f of MEMBER_FIELDS) {
      headers.push('家人' + (i + 1) + f)
    }
  }
  headers.push.apply(headers, FAMILY_HEADERS)
  return headers
}

/** 下载基础信息表填写模板（家庭信息允许留空） */
export async function exportBasicInfoTemplate(): Promise<void> {
  const XLSX = await import('xlsx')
  const headers = buildAllHeaders()
  const ws = XLSX.utils.aoa_to_sheet([headers, []])
  ws['!cols'] = [
    { wch: 6 }, { wch: 14 }, { wch: 5 }, { wch: 8 }, { wch: 12 }, { wch: 20 },
    { wch: 30 }, { wch: 13 }, { wch: 30 }, { wch: 10 }, { wch: 8 }, { wch: 8 },
    { wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 24 }, { wch: 8 }, { wch: 34 },
    { wch: 14 }, { wch: 6 }, { wch: 10 }, { wch: 12 }, { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 8 }
  ]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '学生基础信息表')
  XLSX.writeFile(wb, '学生基础信息表_填写模板.xlsx')
}

/**
 * 导出完整"基础信息表"（列结构与填写模板一致：学生17列 + 家人6×7列 + 家庭信息7列）
 * 家庭信息直接取自学生记录（v3 已合并），与导入形成闭环：导出→修改→导入不会丢失任何家庭信息
 */
export async function exportBasicInfoExcel(students: Student[]): Promise<void> {
  const XLSX = await import('xlsx')
  const headers = buildAllHeaders()

  const rows: (string | number)[][] = students.map(function(s) {
    const row: (string | number)[] = [
      s.seq, s.name, s.gender, s.ethnicity, s.birthDate, s.idNumber, s.formerResidence,
      s.guardianPhone, s.address, s.boardingStatus, s.grade || '', s.classNo || '',
      s.insurance || '', s.socialSecurity || '', s.lastDifficultyLevel || '',
      s.aidProject || '', s.amount || '',
      tagsToText(s.specialTags)
    ]
    for (let gi = 0; gi < FAMILY_MEMBER_MAX; gi++) {
      // 导出前统一归一化：兼容 v4 英文 key 与存量 v3 中文 key 成员；全空成员输出空列
      const m = normalizeMember(s.familyMembers?.[gi])
      for (const k of MEMBER_KEYS) {
        row.push(m ? String(m[k] || '') : '')
      }
    }
    row.push(
      s.fatherPhone || '', s.motherPhone || '',
      s.householdRegion || '', s.address || '', s.lastDifficultyLevel || '', s.subsidyType || '',
      s.remark || ''
    )
    return row
  })

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
  ws['!cols'] = [
    { wch: 6 }, { wch: 14 }, { wch: 5 }, { wch: 8 }, { wch: 12 }, { wch: 20 },
    { wch: 30 }, { wch: 13 }, { wch: 30 }, { wch: 10 }, { wch: 8 }, { wch: 8 },
    { wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 24 }, { wch: 8 }, { wch: 34 },
    { wch: 14 }, { wch: 6 }, { wch: 10 }, { wch: 12 }, { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 8 },
    { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 30 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 20 }
  ]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '学生基础信息表')
  XLSX.writeFile(wb, '学生基础信息表_' + toLocalDateString() + '.xlsx')
}

/** 查找表头行（含"姓名"且含"身份证号码"或"性别"的行） */
function findHeaderRow(rows: unknown[][]): number {
  for (let i = 0; i < Math.min(rows.length, 5); i++) {
    const row = rows[i]
    const hasName = row.some(function(c) { return String(c).trim() === '姓名' })
    const hasIdOrGender = row.some(function(c) { return String(c).trim() === '身份证号码' || String(c).trim() === '性别' })
    if (hasName && hasIdOrGender) return i
  }
  return 0
}

/**
 * 导入学生基础信息表（新版模板：家人N姓名 + 家庭基本信息列 + 特殊学生标签列）
 * v3：返回一维 Student[]，家庭信息列（联系电话/户籍地/现居住地址/困难等级/补助类型/备注）直接并入学生记录
 * v1.6.0：返回增加 hasSpecialTagColumn——导入表是否含"特殊学生标签"列（供调用方决定是否保护现有标签）
 */
export async function importBasicInfoExcel(file: File): Promise<{ students: Student[]; hasSpecialTagColumn: boolean }> {
  const XLSX = await import('xlsx')
  return new Promise(function(resolve, reject) {
    const reader = new FileReader()
    reader.onload = function(e) {
      try {
        const data = new Uint8Array(e.target!.result as ArrayBuffer)
        const wb = XLSX.read(data, { type: 'array', cellDates: true })
        const ws = wb.Sheets[wb.SheetNames[0]]
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' }) as unknown[][]
        if (rows.length < 2) { reject(new Error('文件内容为空')); return }

        const headerRow = findHeaderRow(rows)
        const headers = (rows[headerRow] as unknown[]).map(function(h) { return String(h).trim() })
        const colMap: Record<string, number> = {}
        headers.forEach(function(h, i) { if (h) colMap[h] = i })

        // 是否含"特殊学生标签"列（旧版模板无此列；调用方可据此保护现有标签不被误清）
        const hasSpecialTagColumn = '特殊学生标签' in colMap

        // 家庭成员分组起点列：新格式表头"家人N姓名"即每组首列
        const memberStarts: number[] = []
        headers.forEach(function(h, i) { if (/^家人\d+姓名$/.test(h)) memberStarts.push(i) })

        const students: Student[] = []

        for (let r = headerRow + 1; r < rows.length; r++) {
          const row = rows[r] as unknown[]
          const get = function(name: string): string {
            const idx = colMap[name]
            if (idx === undefined) return ''
            return String(row[idx] !== undefined && row[idx] !== null ? row[idx] : '').trim()
          }
          const name = get('姓名')
          if (!name) continue

          const idNo = get('身份证号码')
          const birth = formatDateCell(get('出生年月'))
          const seq = parseInt(get('序号')) || (students.length + 1)

          // 学生主体（v4 英文 key；导入按表头中文 label 匹配）
          const student: Student = {
            seq, name, gender: get('性别'), ethnicity: get('民族'),
            birthDate: birth, idNumber: idNo,
            formerResidence: get('入学前户籍所在地'), guardianPhone: get('家长手机号码'),
            address: get('详细通讯地址'), boardingStatus: get('学生寄宿状态'),
            lastDifficultyLevel: get('上一期困难等级认定'), aidProject: get('获得资助项目'),
            amount: get('金额'), familyMembers: [],
            grade: get('年级'), classNo: get('班级'),
            insurance: get('保险购买情况'), socialSecurity: get('社保购买情况'),
            // 特殊学生标签：标准中文名 → 编码（未知名称剔除；表无标签列时为 []，由调用方决定是否保护现有标签）
            specialTags: hasSpecialTagColumn ? resolveTagCodesByName(get('特殊学生标签')) : []
          }

          // 家庭成员分组（按列顺序读取，最多FAMILY_MEMBER_MAX组；全空组不入库）
          for (let gi = 0; gi < memberStarts.length && gi < FAMILY_MEMBER_MAX; gi++) {
            const base = memberStarts[gi]
            const member: FamilyMember = {
              name: String(row[base] || ''),
              age: String(row[base + 1] || ''),
              relation: String(row[base + 2] || ''),
              workUnit: String(row[base + 3] || ''),
              occupation: String(row[base + 4] || ''),
              annualIncome: String(row[base + 5] || ''),
              health: String(row[base + 6] || '')
            }
            const isBlank = !member.name.trim() && !member.age.trim() && !member.relation.trim() &&
              !member.workUnit.trim() && !member.occupation.trim() && !member.annualIncome.trim() && !member.health.trim()
            if (!isBlank) student.familyMembers.push(member)
          }

          // 家庭信息并入学生记录（v3）：现居住地址/困难等级 与学生字段合并（学生字段优先，空则填充）
          student.fatherPhone = get('父亲联系电话')
          student.motherPhone = get('母亲联系电话')
          student.householdRegion = get('学生户籍地')
          student.subsidyType = get('补助类型')
          if (!student.address && get('现居住地址')) student.address = get('现居住地址')
          if (!student.lastDifficultyLevel && get('困难等级')) student.lastDifficultyLevel = get('困难等级')
          const note = get('备注')
          if (note) student.remark = note

          students.push(student)
        }

        if (students.length === 0) { reject(new Error('未解析到有效学生数据，请检查表头是否与模板一致')); return }
        resolve({ students, hasSpecialTagColumn })
      } catch(err) {
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    }
    reader.readAsArrayBuffer(file)
  })
}
