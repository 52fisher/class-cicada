/** 健康状况选项 */
export const HEALTH_OPTIONS = ['健康', '一般', '残疾', '慢性病', '其他']

/** 性别选项 */
export const GENDER_OPTIONS = ['男', '女']

/** 与学生关系选项（完整列表） */
export const RELATION_OPTIONS = ['父子', '父女', '母子', '母女', '兄弟', '兄妹', '姐弟', '姐妹', '祖孙', '其他']

/** 民族选项 */
export const ETHNIC_OPTIONS = ['维吾尔族', '汉族', '哈萨克族', '回族', '蒙古族', '其他']

/** 困难等级选项 */
export const DIFFICULTY_LEVELS = ['特别困难', '困难', '一般困难', '不困难']

/** 保险购买选项 */
export const INSURANCE_OPTIONS = ['未购买', '中华保险', '平安保险', '人民保险', '人寿保险']

/** 年级选项 */
export const GRADE_OPTIONS = ['七年级', '八年级', '九年级']

/** 默认考试科目顺序 */
export const DEFAULT_SUBJECTS = ['语文', '数学', '英语', '道德与法治', '历史', '物理', '化学', '生物', '地理']

/** 年级科目隐藏规则 */
export const GRADE_SUBJECT_RULES: Record<string, string[]> = {
  '七年级': ['物理', '化学'],
  '八年级': ['化学'],
  '九年级': ['生物', '地理']
}

/** 家庭成员最大数量 */
export const FAMILY_MEMBER_MAX = 6

/** 统一存储前缀 */
export const STORAGE_PREFIX = 'csms_'

/** 各模块存储key（学生+家庭信息合并存于 students 单一key，无冗余；v4 为英文 key 数据模型） */
export const STORAGE_KEYS = {
  students: 'csms_students_v2',
  club: 'csms_club_v1',
  dorm: 'csms_dorm_v1',
  grade: 'csms_grade_v1',
  socialSecurity: 'csms_social_security_v1',
  hygiene: 'csms_hygiene_v1',
  report: 'csms_report_v1',
  attendance: 'csms_attendance_v1',
  award: 'csms_award_v1'
}

/** 自动保存毫秒间隔 */
export const AUTOSAVE_INTERVAL = 30000

/** 银行名索引（构建期由 scripts/gen-bank-branches.mjs 生成） */
export const BANK_INDEX_URL = '/data/bankBranches.index.json'

/** 银行分片目录前缀，实际文件为 p0.txt ~ p15.txt */
export const BANK_SHARD_URL = '/data/bankBranches/'

/** 根据学生性别返回可选的"与学生关系"列表 */
export function getRelationOptions(gender: string): string[] {
  if (gender === '男') return ['父子', '母子', '兄弟', '兄妹', '姐弟', '祖孙', '其他']
  if (gender === '女') return ['父女', '母女', '兄妹', '姐妹', '姐弟', '祖孙', '其他']
  return RELATION_OPTIONS
}
