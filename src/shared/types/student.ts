/**
 * 学生数据模型（v4：规范英文 key）
 * 展示/导出中文表头统一由 shared/schema/studentSchema.ts 的 label 提供。
 * 存储层自动把 v3（中文 key）迁移到 v4，旧格式无需手动处理。
 */

/** 家庭成员对象（v4 英文 key） */
export interface FamilyMember {
  name: string
  age: string
  /** 与学生关系（父子/父女/母子/母女…） */
  relation: string
  workUnit: string
  occupation: string
  annualIncome: string
  health: string
}

/** 学生基础信息 — 核心共享数据模型（v4：英文 key，家庭信息并入，一条记录一份数据，无冗余） */
export interface Student {
  /** 序号 */
  seq: number
  /** 姓名 */
  name: string
  /** 性别 */
  gender: string
  /** 民族 */
  ethnicity: string
  /** 出生年月 */
  birthDate: string
  /** 身份证号码（全系统关联键：学籍号） */
  idNumber: string
  /** 入学前户籍所在地 */
  formerResidence: string
  /** 家长手机号码 */
  guardianPhone: string
  /** 详细通讯地址 */
  address: string
  /** 学生寄宿状态 */
  boardingStatus: string
  /** 上一期困难等级认定 */
  lastDifficultyLevel: string
  /** 获得资助项目 */
  aidProject: string
  /** 金额 */
  amount: string
  /** 家庭成员（仅保存非空成员） */
  familyMembers: FamilyMember[]
  /** 特殊学生标签（只存标签编码，见 shared/types/specialTag.ts；多标签叠加、去重） */
  specialTags?: string[]
  /** 保险购买情况 */
  insurance?: string
  /** 社保购买情况 */
  socialSecurity?: string
  /** 年级 */
  grade: string
  /** 班级 */
  classNo: string
  /** 父亲联系电话 */
  fatherPhone?: string
  /** 母亲联系电话 */
  motherPhone?: string
  /** 学生户籍地 */
  householdRegion?: string
  /** 补助类型 */
  subsidyType?: string
  /** 家庭备注：父亲去世 / 父母离异 等特殊情况 */
  remark?: string
}

/**
 * 家庭信息派生视图（不独立存储）：由学生记录派生，
 * 供困难认定编辑器预测等逻辑读取；字段语义与导出表一致。
 */
export interface FamilyInfo {
  name: string
  idNumber: string
  birthDate: string
  ethnicity: string
  gender: string
  householdAddress: string
  fatherPhone: string
  motherPhone: string
  householdRegion: string
  currentAddress: string
  difficultyLevel: string
  subsidyType: string
  remark?: string
}

/** —— 以下为 v3 旧格式（中文 key），仅用于 localStorage/备份自动迁移，禁止在新代码中读写 —— */

export interface LegacyFamilyMember {
  name: string
  age: string
  relation: string
  workUnit: string
  occupation: string
  annualIncome: string
  health: string
}

export interface LegacyStudent {
  seq: number
  name: string
  gender: string
  ethnicity: string
  birthDate: string
  idNumber: string
  formerResidence: string
  guardianPhone: string
  address: string
  boardingStatus: string
  lastDifficultyLevel: string
  aidProject: string
  amount: string
  家庭成员: LegacyFamilyMember[]
  保险购买情况?: string
  社保购买情况?: string
  grade: string
  classNo: string
  父亲联系电话?: string
  母亲联系电话?: string
  学生户籍地?: string
  补助类型?: string
  备注?: string
}

/** 学生填写状态 */
export type StudentStatus = 'complete' | 'partial' | 'empty'

/** 基本信息预测项 */
export interface BasicPrediction {
  field: keyof Student
  value: string
  label: string
}

/** 家庭成员预测项 */
export interface MemberPrediction {
  memberIdx: number
  fields: Partial<FamilyMember>
}

/** 预测结果 */
export interface PredictionResult {
  basic: BasicPrediction[]
  members: MemberPrediction[]
  fi: FamilyInfo
}

/** 内置数据结构（v4：一维学生数组，家庭信息已并入） */
export interface EmbeddedData {
  students: Student[]
}
