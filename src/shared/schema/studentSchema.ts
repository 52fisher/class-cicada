/**
 * 学生数据字段 Schema —— 数据层使用规范英文 key，展示/导出层使用中文 label。
 * 导出 Excel 时表头取 label；导入时按 label 反查 key。新增字段在此注册即可。
 */

export interface FieldDef {
  /** 数据层英文属性名 */
  key: string
  /** 展示/导出用中文关键字（Excel 表头） */
  label: string
  /** 字段分组 */
  group: 'basic' | 'family' | 'difficulty' | 'insurance'
  /** 值类型 */
  type?: 'text' | 'number' | 'date' | 'select' | 'array'
  /** select 的可选项（如性别/寄宿状态） */
  options?: string[]
}

/** 学生主记录字段（不含家庭成员，家庭成员见 FAMILY_MEMBER_FIELD_DEFS） */
export const STUDENT_FIELD_DEFS: FieldDef[] = [
  { key: 'seq', label: '序号', group: 'basic', type: 'number' },
  { key: 'name', label: '姓名', group: 'basic', type: 'text' },
  { key: 'gender', label: '性别', group: 'basic', type: 'select', options: ['男', '女'] },
  { key: 'ethnicity', label: '民族', group: 'basic', type: 'text' },
  { key: 'birthDate', label: '出生年月', group: 'basic', type: 'date' },
  { key: 'idNumber', label: '身份证号码', group: 'basic', type: 'text' },
  { key: 'formerResidence', label: '入学前户籍所在地', group: 'basic', type: 'text' },
  { key: 'guardianPhone', label: '家长手机号码', group: 'basic', type: 'text' },
  { key: 'address', label: '详细通讯地址', group: 'basic', type: 'text' },
  { key: 'boardingStatus', label: '学生寄宿状态', group: 'basic', type: 'select', options: ['寄宿生', '走读生'] },
  { key: 'grade', label: '年级', group: 'basic', type: 'text' },
  { key: 'classNo', label: '班级', group: 'basic', type: 'text' },
  { key: 'fatherPhone', label: '父亲联系电话', group: 'family', type: 'text' },
  { key: 'motherPhone', label: '母亲联系电话', group: 'family', type: 'text' },
  { key: 'householdRegion', label: '学生户籍地', group: 'family', type: 'text' },
  { key: 'subsidyType', label: '补助类型', group: 'family', type: 'text' },
  { key: 'remark', label: '备注', group: 'family', type: 'text' },
  { key: 'lastDifficultyLevel', label: '上一期困难等级认定', group: 'difficulty', type: 'select', options: ['特别困难', '困难', '一般困难', '不困难'] },
  { key: 'aidProject', label: '获得资助项目', group: 'difficulty', type: 'text' },
  { key: 'amount', label: '金额', group: 'difficulty', type: 'text' },
  { key: 'insurance', label: '保险购买情况', group: 'insurance', type: 'text' },
  { key: 'socialSecurity', label: '社保购买情况', group: 'insurance', type: 'text' },
  { key: 'specialTags', label: '特殊学生标签', group: 'basic', type: 'array' }
]

/** 家庭成员字段 */
export const FAMILY_MEMBER_FIELD_DEFS: FieldDef[] = [
  { key: 'name', label: '姓名', group: 'family', type: 'text' },
  { key: 'age', label: '年龄', group: 'family', type: 'text' },
  { key: 'relation', label: '与学生关系', group: 'family', type: 'select', options: ['父子', '父女', '母子', '母女', '兄弟姐妹', '祖孙', '其他'] },
  { key: 'workUnit', label: '工作单位', group: 'family', type: 'text' },
  { key: 'occupation', label: '职业', group: 'family', type: 'text' },
  { key: 'annualIncome', label: '年收入', group: 'family', type: 'text' },
  { key: 'health', label: '健康状况', group: 'family', type: 'select', options: ['健康', '患病', '残疾', '其他'] }
]

/** key → FieldDef 快速索引 */
export const STUDENT_FIELD_MAP: Record<string, FieldDef> = Object.fromEntries(
  STUDENT_FIELD_DEFS.map(function(f) { return [f.key, f] })
)

/** label → key（Excel 导入时按表头匹配） */
export const STUDENT_LABEL_TO_KEY: Record<string, string> = Object.fromEntries(
  STUDENT_FIELD_DEFS.map(function(f) { return [f.label, f.key] })
)

/** 家庭成员 label → key */
export const FAMILY_MEMBER_LABEL_TO_KEY: Record<string, string> = Object.fromEntries(
  FAMILY_MEMBER_FIELD_DEFS.map(function(f) { return [f.label, f.key] })
)

/** 按分组取字段 */
export function fieldsByGroup(group: FieldDef['group']): FieldDef[] {
  return STUDENT_FIELD_DEFS.filter(function(f) { return f.group === group })
}
