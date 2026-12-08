/** Toast消息类型 */
export type ToastType = 'success' | 'error' | 'info' | ''

/** 模态弹窗配置 */
export interface ModalConfig {
  title: string
  body: string
  footer: string
}

/** 模块标识 */
export type ModuleId = 'home' | 'basic-info' | 'difficulty' | 'club' | 'dorm' | 'grade' | 'social-security' | 'hygiene' | 'report' | 'attendance'

/** 银行网点 */
export interface BankBranch {
  name: string
  branchNumber: string
}

/** 社保卡信息 — 照片存IndexedDB，card只存hasPhoto标记（v2 英文 key；导出表头中文见 cardSchema） */
export interface SocialSecurityCard {
  seq: number
  studentName: string
  gender: string
  ethnicity: string
  idNumber: string
  gradeClass: string
  hasPhoto: boolean
  account: string
  bank: string
  bankBranch: string
  bankCode: string
  remark: string
}

/** 单条成绩记录（v2 英文 key） */
export interface ScoreRecord {
  seq: number
  studentName: string
  idNumber: string
  grade: string
  classNo: string
  /** 科目名 -> 分数（科目名为用户数据，保留中文） */
  scores: Record<string, number>
  total: number
  avg: number
  classRank: number
  gradeRank: number
}

/** 一次考试（v2 英文 key） */
export interface Exam {
  id: string
  examName: string
  grade: string
  examDate: string
  /** 本次考试启用的科目列表 */
  subjects: string[]
  records: ScoreRecord[]
}

/** 宿舍楼栋（v2 英文 key） */
export interface DormBuilding {
  id: string
  name: string
  floorCount: number
  gender: string // '男' | '女'
  remark: string
}

/** 宿舍房间（v2 英文 key） */
export interface DormRoom {
  id: string
  buildingId: string
  floor: number
  roomNo: string
  bedCount: number
  remark: string
}

/** 宿舍床位 — 含入住学生信息（v2 英文 key） */
export interface DormBed {
  id: string
  roomId: string
  bedNo: string
  studentName: string
  idNumber: string
  classNo: string
  checkInDate: string
}

/** 宿舍分配记录（用于导入导出；v2 英文 key） */
export interface DormAssignment {
  name: string
  floor: number
  roomNo: string
  bedNo: string
  studentName: string
  idNumber: string
  classNo: string
  checkInDate: string
}

/** 社团（v2 英文 key） */
export interface Club {
  id: string
  name: string
  teacher: string
  capacity: number
  location: string
  remark: string
}

/** 学生选社团记录 — 学生逐个选择社团（同名社团由不同老师负责时，clubId 用于精确定位；v2 英文 key） */
export interface ClubSelection {
  seq: number
  studentName: string
  idNumber: string
  grade: string
  classNo: string
  clubName: string // 空字符串表示未选
  /** 具体选择的社团ID（同名社团区分老师用）；旧数据可为空，回退按名称匹配 */
  clubId?: string
}

/** —— 以下为 v1 旧格式（中文 key），仅用于自动迁移，禁止在新代码中读写 —— */

export interface LegacySocialSecurityCard {
  seq: number
  studentName: string
  gender: string
  ethnicity: string
  idNumber: string
  gradeClass: string
  hasPhoto: boolean
  收款人账户: string
  收款人银行: string
  开户行name: string
  开户行行号: string
  remark: string
}

export interface LegacyScoreRecord {
  seq: number
  studentName: string
  idNumber: string
  grade: string
  classNo: string
  scores: Record<string, number>
  total: number
  avg: number
  classRank: number
  gradeRank: number
}

export interface LegacyExam {
  id: string
  examName: string
  grade: string
  examDate: string
  subjects: string[]
  records: ScoreRecord[]
}

export interface LegacyDormBuilding {
  id: string
  name: string
  floorCount: number
  gender: string
  remark: string
}

export interface LegacyDormRoom {
  id: string
  buildingId: string
  floor: number
  roomNo: string
  bedCount: number
  remark: string
}

export interface LegacyDormBed {
  id: string
  roomId: string
  bedNo: string
  studentName: string
  idNumber: string
  classNo: string
  checkInDate: string
}

export interface LegacyClub {
  id: string
  name: string
  teacher: string
  capacity: number
  location: string
  remark: string
}

export interface LegacyClubSelection {
  seq: number
  studentName: string
  idNumber: string
  grade: string
  classNo: string
  选择社团: string
  社团ID?: string
}
