/** 报表填报模块类型定义 */

/** 表头排序类型：number=数值；text=字典序；pinyin=中文拼音首字母音序（仅姓名表头使用） */
export type SortType = 'number' | 'text' | 'pinyin'

/** 自定义表头控件类型 */
export type CustomFieldType = 'text' | 'textarea' | 'number' | 'select' | 'boolean' | 'checkbox' | 'date'

/** 表头字段定义（保存于报表内的字段快照，key 全局唯一、可实时解析） */
export interface ReportField {
  /** 全局唯一 key：module:subkey（如 basic:姓名 / grade:{考试id}:总分 / custom:<id>） */
  key: string
  /** 表头显示文字 */
  label: string
  /** 来源模块（分组名；自定义表头为"自定义"） */
  module: string
  sortType: SortType
  /** 自定义表头配置（module === '自定义' 时有效） */
  custom?: {
    type: CustomFieldType
    /** select 类型的候选选项（其余类型忽略） */
    options?: string[]
  }
}

/** 名单来源：system=引用系统学生名单；custom=导入自定义名单（学生必须在系统内，顺序以导入为准） */
export type ReportListMode = 'system' | 'custom'

/** 报表 */
export interface Report {
  id: string
  /** 报表标题（显示于首行；为空则表头从第一行开始） */
  title: string
  createdAt: string
  updatedAt: string
  /** 表头顺序（第1个字段为第一列表头） */
  fields: ReportField[]
  /** 学生名单（身份证号码数组，顺序即展示顺序：system=系统顺序，custom=导入顺序） */
  studentIds: string[]
  listMode: ReportListMode
  /** 自定义表头维护的数据：学生身份证 -> (字段key -> 值)；仅存自定义列，其余列实时匹配 */
  customData?: Record<string, Record<string, string>>
}

/** 报表行（实时匹配结果，不落存储） */
export interface ReportRow {
  studentId: string
  name: string
  /** 该行学生是否仍在系统中（false=已被删除） */
  missing: boolean
  /** 该行姓名的重名候选（custom 导入按姓名匹配到多个学生时列出，供人工修正绑定） */
  dupCandidates: string[]
  /** fieldKey -> 值 */
  values: Record<string, string | number>
}

/** 旧版报表（中文 key，仅迁移用） */
export interface LegacyReport {
  id: string
  标题: string
  创建时间: string
  更新时间: string
  fields: ReportField[]
  studentIds: string[]
  listMode: ReportListMode
  customData?: Record<string, Record<string, string>>
}

/** 将旧版（中文 key）报表迁移为 v2 英文 key */
export function migrateReportV1toV2(r: LegacyReport | Report): Report {
  const legacy = r as unknown as { 标题?: string; 创建时间?: string; 更新时间?: string }
  const isLegacy = typeof legacy['标题'] === 'string'
  return {
    id: String(r.id),
    title: isLegacy ? String(legacy['标题'] || '') : (r as Report).title,
    createdAt: isLegacy ? String(legacy['创建时间'] || '') : (r as Report).createdAt,
    updatedAt: isLegacy ? String(legacy['更新时间'] || '') : (r as Report).updatedAt,
    fields: Array.isArray(r.fields) ? r.fields : [],
    studentIds: Array.isArray(r.studentIds) ? r.studentIds : [],
    listMode: r.listMode || 'system',
    customData: r.customData || undefined
  }
}

/** 报表存储结构 */
export interface ReportData {
  reports: Report[]
}
