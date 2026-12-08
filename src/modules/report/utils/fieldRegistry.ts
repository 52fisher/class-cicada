import type { Student, FamilyMember } from '../../../shared/types/student'
import type { Club, ClubSelection, DormBed, DormRoom, DormBuilding, SocialSecurityCard, Exam, ScoreRecord } from '../../../shared/types/common'
import type { HygieneGroup, HygieneMember } from '../../hygiene/store/useHygieneStore'
import { calcPerCapitaIncome } from '../../../shared/utils/formatHelper'
import { STUDENT_LABEL_TO_KEY } from '../../../shared/schema/studentSchema'
import { tagsToText } from '../../../shared/types/specialTag'
import type { SortType } from '../types'

/**
 * 报表字段注册表（核心）
 * 集中定义"系统所有可引用数据"的字段：静态字段（学生基础信息/困难认定/选社团/宿舍/社保卡/卫生值日）
 * + 动态实例字段（成绩管理：每场考试生成 科目/总分/排名 列）。
 * 报表保存的是字段快照（key/label/module/sortType），查看时按 key 实时从各模块 store 解析取值，
 * 因此模块数据更新后报表自动反映最新值（不落值快照、无冗余）。
 */

export type FieldModule = '学生基础信息' | '困难认定' | '选社团' | '宿舍管理' | '社保卡管理' | '卫生值日' | '成绩管理'

export interface FieldDef {
  key: string
  label: string
  module: FieldModule
  sortType: SortType
}

/** 单行解析上下文（buildRowContext 构建一次，逐行复用） */
export interface RowContext {
  student: Student
  /** 选社团：resolve 后的具体社团（同名社团按社团ID精确定位） */
  club: Club | null
  sel: ClubSelection | null
  dorm: DormBed | null
  /** 床位所属房间（楼层等） */
  room: DormRoom | null
  /** 房间所属楼栋（楼名等） */
  building: DormBuilding | null
  ss: SocialSecurityCard | null
  hyg: HygieneMember | null
  group: HygieneGroup | null
  /** 成绩：按考试id索引（含该考试下按学籍号索引的记录） */
  examById: Map<string, { recById: Map<string, ScoreRecord> }>
}

/** 学生基础信息字段（basic: 前缀） */
const BASIC_FIELDS: FieldDef[] = [
  { key: 'basic:序号', label: '序号', module: '学生基础信息', sortType: 'number' },
  { key: 'basic:姓名', label: '姓名', module: '学生基础信息', sortType: 'pinyin' },
  { key: 'basic:性别', label: '性别', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:民族', label: '民族', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:出生年月', label: '出生年月', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:身份证号码', label: '身份证号码', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:入学前户籍所在地', label: '入学前户籍所在地', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:家长手机号码', label: '家长手机号码', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:详细通讯地址', label: '详细通讯地址', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:学生寄宿状态', label: '学生寄宿状态', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:年级', label: '年级', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:班级', label: '班级', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:保险购买情况', label: '保险购买情况', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:社保购买情况', label: '社保购买情况', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:上一期困难等级认定', label: '上一期困难等级认定', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:获得资助项目', label: '获得资助项目', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:金额', label: '金额', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:父亲联系电话', label: '父亲联系电话', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:母亲联系电话', label: '母亲联系电话', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:学生户籍地', label: '学生户籍地', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:补助类型', label: '补助类型', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:备注', label: '备注', module: '学生基础信息', sortType: 'text' },
  { key: 'basic:特殊学生标签', label: '特殊学生标签', module: '学生基础信息', sortType: 'text' }
]

/** 困难认定/家庭信息字段（family: 前缀；家庭成员合并列 = 非空成员按顺序顿号连接） */
const FAMILY_FIELDS: FieldDef[] = [
  { key: 'family:人均年收入', label: '人均年收入', module: '困难认定', sortType: 'number' },
  { key: 'family:家庭成员数', label: '家庭成员数', module: '困难认定', sortType: 'number' },
  { key: 'family:家庭成员姓名', label: '家庭成员姓名', module: '困难认定', sortType: 'text' },
  { key: 'family:与学生关系', label: '与学生关系', module: '困难认定', sortType: 'text' },
  { key: 'family:工作单位', label: '工作单位', module: '困难认定', sortType: 'text' },
  { key: 'family:职业', label: '职业', module: '困难认定', sortType: 'text' },
  { key: 'family:年收入', label: '年收入', module: '困难认定', sortType: 'text' },
  { key: 'family:健康状况', label: '健康状况', module: '困难认定', sortType: 'text' }
]

/** 选社团字段（club: 前缀） */
const CLUB_FIELDS: FieldDef[] = [
  { key: 'club:是否已选', label: '是否已选社团', module: '选社团', sortType: 'text' },
  { key: 'club:选择社团', label: '社团名称', module: '选社团', sortType: 'text' },
  { key: 'club:负责老师', label: '负责老师', module: '选社团', sortType: 'text' },
  { key: 'club:活动地点', label: '活动地点', module: '选社团', sortType: 'text' }
]

/** 宿舍管理字段（dorm: 前缀） */
const DORM_FIELDS: FieldDef[] = [
  { key: 'dorm:是否住宿', label: '是否住宿', module: '宿舍管理', sortType: 'text' },
  { key: 'dorm:楼名', label: '楼名', module: '宿舍管理', sortType: 'text' },
  { key: 'dorm:楼层', label: '楼层', module: '宿舍管理', sortType: 'number' },
  { key: 'dorm:房间号', label: '房间号', module: '宿舍管理', sortType: 'text' },
  { key: 'dorm:床号', label: '床号', module: '宿舍管理', sortType: 'text' },
  { key: 'dorm:入住日期', label: '入住日期', module: '宿舍管理', sortType: 'text' }
]

/** 社保卡字段（ss: 前缀） */
const SS_FIELDS: FieldDef[] = [
  { key: 'ss:是否有社保卡', label: '是否有社保卡', module: '社保卡管理', sortType: 'text' },
  { key: 'ss:收款人账户', label: '收款人账户', module: '社保卡管理', sortType: 'text' },
  { key: 'ss:收款人银行', label: '收款人银行', module: '社保卡管理', sortType: 'text' },
  { key: 'ss:开户行名称', label: '开户行名称', module: '社保卡管理', sortType: 'text' },
  { key: 'ss:开户行行号', label: '开户行行号', module: '社保卡管理', sortType: 'text' },
  { key: 'ss:是否有照片', label: '是否有照片', module: '社保卡管理', sortType: 'text' },
  { key: 'ss:社保卡备注', label: '社保卡备注', module: '社保卡管理', sortType: 'text' }
]

/** 卫生值日字段（hyg: 前缀） */
const HYG_FIELDS: FieldDef[] = [
  { key: 'hyg:是否已分组', label: '是否已加入值日小组', module: '卫生值日', sortType: 'text' },
  { key: 'hyg:所属小组', label: '值日小组', module: '卫生值日', sortType: 'text' },
  { key: 'hyg:小组编号', label: '小组编号', module: '卫生值日', sortType: 'text' },
  { key: 'hyg:小组类型', label: '小组类型', module: '卫生值日', sortType: 'text' },
  { key: 'hyg:岗位', label: '值日岗位', module: '卫生值日', sortType: 'text' },
  { key: 'hyg:是否卫生委员', label: '是否卫生委员', module: '卫生值日', sortType: 'text' }
]

/** 静态字段（全部模块的固定表头） */
export const STATIC_FIELDS: FieldDef[] = BASIC_FIELDS.concat(FAMILY_FIELDS, CLUB_FIELDS, DORM_FIELDS, SS_FIELDS, HYG_FIELDS)

/** 按模块分组的静态字段（设计器左侧分组选择用） */
export function staticFieldsByModule(): { module: FieldModule; fields: FieldDef[] }[] {
  const groups: { module: FieldModule; fields: FieldDef[] }[] = []
  for (const f of STATIC_FIELDS) {
    let g = groups.find(function(x) { return x.module === f.module })
    if (!g) { g = { module: f.module, fields: [] }; groups.push(g) }
    g.fields.push(f)
  }
  return groups
}

/** 成绩管理动态字段（每场考试生成 科目成绩/总分/平均分/排名 列；考试删除后该列自动解析为空） */
export function buildGradeFields(exams: Exam[]): FieldDef[] {
  const list: FieldDef[] = []
  for (const ex of exams) {
    for (const sub of ex.subjects) {
      list.push({ key: 'grade:' + ex.id + ':' + sub, label: '《' + ex.examName + '》' + sub, module: '成绩管理', sortType: 'number' })
    }
    list.push({ key: 'grade:' + ex.id + ':总分', label: '《' + ex.examName + '》总分', module: '成绩管理', sortType: 'number' })
    list.push({ key: 'grade:' + ex.id + ':平均分', label: '《' + ex.examName + '》平均分', module: '成绩管理', sortType: 'number' })
    list.push({ key: 'grade:' + ex.id + ':班排名', label: '《' + ex.examName + '》班排名', module: '成绩管理', sortType: 'number' })
    list.push({ key: 'grade:' + ex.id + ':年级排名', label: '《' + ex.examName + '》年级排名', module: '成绩管理', sortType: 'number' })
  }
  return list
}

/** 全部可引用字段（静态 + 当前成绩考试动态字段），设计器可选列表 */
export function allFields(exams: Exam[]): FieldDef[] {
  return STATIC_FIELDS.concat(buildGradeFields(exams))
}

/** 合并成员某字段（非空成员按顺序顿号连接） */
function joinMemberField(members: FamilyMember[], field: keyof FamilyMember): string {
  return members.filter(function(m) { return String(m[field] || '').trim() }).map(function(m) { return String(m[field]).trim() }).join('、')
}

/** 成员列表（仅保留有姓名的成员） */
function namedMembers(student: Student): FamilyMember[] {
  return (student.familyMembers || []).filter(function(m) { return String(m.name || '').trim() })
}

/** 按 key 实时解析字段值（所有模块统一入口；key 前缀分发） */
export function resolveFieldValue(key: string, r: RowContext): string | number {
  const s = r.student
  if (key.startsWith('basic:')) {
    const label = key.slice(6)
    // 报表快照保存中文 label（导出表头用），解析时映射到英文数据 key
    const ek = STUDENT_LABEL_TO_KEY[label] || label
    // 特殊学生标签：编码数组 → 标准中文名顿号连接（统计口径统一走标签库）
    if (ek === 'specialTags') return tagsToText(s.specialTags)
    const v = (s as unknown as Record<string, unknown>)[ek]
    return (v === undefined || v === null) ? '' : (v as string | number)
  }
  if (key.startsWith('family:')) {
    const f = key.slice(7)
    if (f === '人均年收入') return calcPerCapitaIncome(s)
    const members = namedMembers(s)
    if (f === '家庭成员数') return members.length
    if (f === '家庭成员姓名') return joinMemberField(members, 'name')
    if (f === '与学生关系') return joinMemberField(members, 'relation')
    if (f === '工作单位') return joinMemberField(members, 'workUnit')
    if (f === '职业') return joinMemberField(members, 'occupation')
    if (f === '年收入') return joinMemberField(members, 'annualIncome')
    if (f === '健康状况') return joinMemberField(members, 'health')
    return ''
  }
  if (key.startsWith('club:')) {
    const f = key.slice(5)
    if (f === '是否已选') return r.sel && r.sel.clubName ? '是' : '否'
    if (f === '选择社团') return r.sel ? r.sel.clubName : ''
    if (f === '负责老师') return r.club ? r.club.teacher : ''
    if (f === '活动地点') return r.club ? r.club.location : ''
    return ''
  }
  if (key.startsWith('dorm:')) {
    const f = key.slice(5)
    if (!r.dorm) return f === '是否住宿' ? '否' : ''
    if (f === '是否住宿') return '是'
    if (f === '楼名') return r.building ? r.building.name : ''
    if (f === '楼层') return r.room ? r.room.floor : ''
    if (f === '房间号') return r.room ? r.room.roomNo : ''
    if (f === '床号') return r.dorm.bedNo
    if (f === '入住日期') return r.dorm.checkInDate
    return ''
  }
  if (key.startsWith('ss:')) {
    const f = key.slice(3)
    if (!r.ss) return f === '是否有社保卡' ? '否' : ''
    if (f === '是否有社保卡') return '是'
    if (f === '收款人账户') return r.ss.account
    if (f === '收款人银行') return r.ss.bank
    if (f === '开户行名称') return r.ss.bankBranch
    if (f === '开户行行号') return r.ss.bankCode
    if (f === '是否有照片') return r.ss.hasPhoto ? '是' : '否'
    if (f === '社保卡备注') return r.ss.remark
    return ''
  }
  if (key.startsWith('hyg:')) {
    const f = key.slice(4)
    if (!r.hyg) return f === '是否已分组' || f === '是否卫生委员' ? '否' : ''
    if (f === '是否已分组') return '是'
    if (f === '所属小组') return r.group ? (r.group.name || ('第' + r.group.no + '组')) : ''
    if (f === '小组编号') return r.group ? r.group.no : ''
    if (f === '小组类型') return r.group ? (r.group.gender === '男' ? '男生组' : r.group.gender === '女' ? '女生组' : '混合组') : ''
    if (f === '岗位') return r.hyg.post
    if (f === '是否卫生委员') return r.hyg.post === '卫生委员' ? '是' : '否'
    return ''
  }
  if (key.startsWith('grade:')) {
    const rest = key.slice(6)
    const sep = rest.indexOf(':')
    if (sep < 0) return ''
    const examId = rest.slice(0, sep)
    const field = rest.slice(sep + 1)
    const ex = r.examById.get(examId)
    if (!ex) return ''
    const rec = ex.recById.get(r.student.idNumber || '') || ex.recById.get(r.student.name || '')
    if (!rec) return ''
    if (field === '总分') return rec.total
    if (field === '平均分') return rec.avg
    if (field === '班排名') return rec.classRank
    if (field === '年级排名') return rec.gradeRank
    const v = rec.scores[field]
    return typeof v === 'number' && !isNaN(v) ? v : ''
  }
  return ''
}
