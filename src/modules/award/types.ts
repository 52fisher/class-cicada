/**
 * 奖状管理模块 — 类型定义
 *
 * 设计要点：
 *  - 模板（AwardTemplate）：尺寸（mm）+ 底图（仅预览排版，打印自动剔除）+ 占位词布局（mm 绝对定位）。
 *  - 批次（AwardBatch）：一次打印任务 = 一套名单 + 绑定一个模板 + 批次级默认值 + 打印记录。
 *  - 占位词统一为 8 个规范 key；用户口头/表格里常见的别名（姓名、奖项、等次、发证单位……）
 *    由 FIELD_ALIASES 归一，见 resolveFieldKey。
 */

/** 规范占位词（字段 key） */
export type AwardFieldKey =
  | 'recipient'
  | 'honor'
  | 'rank'
  | 'comment'
  | 'encouragement'
  | 'issuer'
  | 'date'
  | 'className'

/** 占位词元信息（label 用于界面；aliases 用于识别不规范叫法） */
export interface AwardFieldMeta {
  key: AwardFieldKey
  label: string
  /** 常见别名（名称不规范时归一用） */
  aliases: string[]
  /** 补充说明（界面提示） */
  hint: string
  /** 是否多行文本（评语/鼓励语） */
  multiline: boolean
  /** 未填值时的占位提示（仅预览显示，打印为空） */
  placeholder: string
}

/** 8 个规范占位词 */
export const AWARD_FIELDS: AwardFieldMeta[] = [
  { key: 'recipient', label: '获奖人', aliases: ['姓名', '学生姓名', '获奖学生', '受奖人', '获得者'], hint: '自动取学生姓名，也可手填家长姓名', multiline: false, placeholder: '（获奖人）' },
  { key: 'honor', label: '荣誉称号', aliases: ['称号', '奖项名称', '荣誉', '奖状名称'], hint: '如 三好学生 / 优秀班干部 / 进步之星', multiline: false, placeholder: '（荣誉称号）' },
  { key: 'rank', label: '名次', aliases: ['等次', '奖项', '奖级', '等级', '名次/等次'], hint: '如 第一名 / 一等奖 / 年级前十', multiline: false, placeholder: '（名次）' },
  { key: 'comment', label: '评语', aliases: ['颁奖词', '评价', '事迹', '评语/颁奖词'], hint: '事迹与评价，支持换行', multiline: true, placeholder: '（评语）' },
  { key: 'encouragement', label: '鼓励语', aliases: ['寄语', '赠言', '勉励', '鼓励'], hint: '短句寄语，如 百尺竿头 更进一步', multiline: true, placeholder: '（鼓励语）' },
  { key: 'issuer', label: '颁发单位', aliases: ['发证单位', '授予单位', '学校', '单位', '颁奖单位'], hint: '如 XX中学', multiline: false, placeholder: '（颁发单位）' },
  { key: 'date', label: '落款日期', aliases: ['日期', '颁发日期', '发证日期', '落款'], hint: '如 2026年11月22日', multiline: false, placeholder: '（落款日期）' },
  { key: 'className', label: '班级', aliases: ['年级班级', '所在班级', '班别'], hint: '自动取学生的年级班级', multiline: false, placeholder: '（班级）' }
]

/** key → 元信息 */
export const FIELD_META: Record<AwardFieldKey, AwardFieldMeta> = AWARD_FIELDS.reduce(function(acc, m) {
  acc[m.key] = m
  return acc
}, {} as Record<AwardFieldKey, AwardFieldMeta>)

/** 别名 → 规范 key（去空格、去「{ }」后匹配；识别不到返回 null） */
export function resolveFieldKey(raw: string): AwardFieldKey | null {
  const t = String(raw || '')
    .replace(/[{}\[\]【】]/g, '')
    .replace(/\s+/g, '')
    .trim()
  if (!t) return null
  for (const m of AWARD_FIELDS) {
    if (m.label === t || m.aliases.indexOf(t) >= 0) return m.key
  }
  return null
}

/** 对外部占位词文本做归一（把 {姓名}/{奖项} 之类替换为规范写法，便于展示与核对） */
export function normalizePlaceholderText(text: string): string {
  return String(text || '').replace(/\{([^{}]*)\}/g, function(_all, inner) {
    const key = resolveFieldKey(String(inner))
    if (!key) return '{' + inner + '}'
    return '{' + FIELD_META[key].label + '}'
  })
}

/** 奖状尺寸预设（mm） */
export interface AwardSizePreset { label: string; widthMm: number; heightMm: number }
export const AWARD_SIZE_PRESETS: AwardSizePreset[] = [
  { label: 'A4 横版 297×210（最常见）', widthMm: 297, heightMm: 210 },
  { label: 'A4 竖版 210×297', widthMm: 210, heightMm: 297 },
  { label: 'A5 横版 210×148', widthMm: 210, heightMm: 148 },
  { label: 'A5 竖版 148×210', widthMm: 148, heightMm: 210 },
  { label: 'A3 横版 420×297', widthMm: 420, heightMm: 297 },
  { label: 'B5 横版 257×182', widthMm: 257, heightMm: 182 }
]

/** 字体分组：标准 / 书法艺术 */
export type AwardFontGroup = 'standard' | 'artistic'
export const AWARD_FONT_GROUPS: { key: AwardFontGroup; label: string }[] = [
  { key: 'standard', label: '标准字体' },
  { key: 'artistic', label: '书法 / 艺术字体' }
]

/**
 * 可选字体（value 直接用于 font-family，按顺序回退）
 *
 * 说明：书法类依赖本机安装（Windows 10/11 与 Office 通常自带华文系列 STXingkai 等）；
 * 未安装时浏览器按 value 里的后备字体回退（如 STXingkai 缺失 → KaiTi），不会变形或报错。
 */
export interface AwardFontOption {
  label: string
  value: string
  group: AwardFontGroup
  /** 风格说明，显示在下拉与速选按钮提示里 */
  note?: string
}

export const AWARD_FONTS: AwardFontOption[] = [
  // 标准
  { label: '宋体', value: 'SimSun,宋体,serif', group: 'standard', note: '正文通用' },
  { label: '黑体', value: 'SimHei,Microsoft YaHei,sans-serif', group: 'standard', note: '标题 / 强调' },
  { label: '楷体', value: 'KaiTi,STKaiti,serif', group: 'standard', note: '端庄传统' },
  { label: '仿宋', value: 'FangSong,仿宋,serif', group: 'standard', note: '公文风' },
  { label: '微软雅黑', value: 'Microsoft YaHei,PingFang SC,sans-serif', group: 'standard' },
  { label: '等线', value: 'DengXian,Microsoft YaHei,sans-serif', group: 'standard' },
  { label: '幼圆', value: 'YouYuan,Microsoft YaHei,sans-serif', group: 'standard' },
  // 书法 / 艺术
  { label: '华文行楷', value: 'STXingkai,KaiTi,serif', group: 'artistic', note: '行书，荣誉称号首选' },
  { label: '华文新魏', value: 'STXinwei,STKaiti,serif', group: 'artistic', note: '魏碑，适合标题' },
  { label: '华文隶书', value: 'STLiti,LiSu,serif', group: 'artistic', note: '隶书，古朴' },
  { label: '隶书', value: 'LiSu,STLiti,serif', group: 'artistic', note: '系统隶书' },
  { label: '华文楷体', value: 'STKaiti,KaiTi,serif', group: 'artistic', note: '毛笔楷书感' },
  { label: '方正舒体', value: 'FZShuTi,KaiTi,serif', group: 'artistic', note: '舒展飘逸' },
  { label: '方正姚体', value: 'FZYaoti,SimSun,serif', group: 'artistic', note: '瘦长秀气' },
  { label: '华文琥珀', value: 'STHupo,SimHei,sans-serif', group: 'artistic', note: '粗圆块面，装饰标题' },
  { label: '华文彩云', value: 'STCaiyun,SimHei,sans-serif', group: 'artistic', note: '空心字，适合大标题' }
]

/** 按字体名取选项（找不到返回 null） */
export function fontOptionOf(value: string): AwardFontOption | null {
  const v = String(value || '')
  for (const f of AWARD_FONTS) {
    if (f.value === v) return f
  }
  return null
}

/** 自定义字体名 → 合法 font-family（含空格且未加引号时补单引号，避免被拆成多个字体） */
export function toFontFamily(raw: string): string {
  const name = String(raw || '').trim().replace(/^["']|["']$/g, '')
  if (!name) return ''
  if (/\s/.test(name)) return "'" + name.replace(/'/g, '') + "'"
  return name
}

/** 判断颜色是否偏浅（偏浅的字体在编辑画布上要用深色描边才看得清） */
export function isLightColor(color: string): boolean {
  const hex = String(color || '').trim()
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex)
  if (!m) return false
  const v = m[1]
  const r = parseInt(v.slice(0, 2), 16)
  const g = parseInt(v.slice(2, 4), 16)
  const b = parseInt(v.slice(4, 6), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62
}

/** 模板元素：占位词（field）或固定文字（static，如「奖 状」标题） */
export interface AwardTemplateField {
  id: string
  kind: 'field' | 'static'
  /** kind=field 时的占位词 key */
  key?: AwardFieldKey
  /** kind=static 时的固定文字 */
  text?: string
  /** mm，相对奖状左上角 */
  x: number
  y: number
  w: number
  h: number
  /** 字号（pt，打印按 pt 精确换算） */
  fontSize: number
  bold: boolean
  italic: boolean
  align: 'left' | 'center' | 'right'
  color: string
  fontFamily: string
  /** 行高倍数（多行文本用） */
  lineHeight: number
  /** 字间距（pt，标题常用，如 8pt） */
  letterSpacing: number
  /** 首行缩进（字符数，按当前字号计；评语常用 2，其余 0） */
  indent?: number
  /** 预览时的辅助说明，不参与打印 */
  note?: string
}

/** 奖状模板 */
export interface AwardTemplate {
  id: string
  name: string
  widthMm: number
  heightMm: number
  /**
   * 底图 dataURL（运行时值；持久化时剥离到 IndexedDB，只留 backgroundKey）
   * 仅用于预览排版，打印自动剔除——打印时不会输出底图。
   */
  background: string
  /** 底图在 IndexedDB 中的 key（award_bg_&lt;templateId&gt;），持久化只存它 */
  backgroundKey?: string
  /** 底图预览透明度 0–1 */
  backgroundOpacity: number
  fields: AwardTemplateField[]
  createdAt: string
  updatedAt: string
}

/** 获奖人类型：学生 / 家长 / 其他 */
export type AwardRecipientType = 'student' | 'parent' | 'other'

/** 一张奖状（一条记录） */
export interface AwardItem {
  id: string
  /** 关联学生学籍号（空=未关联，手动填写） */
  studentId: string
  /** 获奖人姓名（可编辑；家长/其他也存这里，不含称谓） */
  recipient: string
  recipientType: AwardRecipientType
  /** 称谓（空=按类型自动：学生同学、家长家长；可指定先生/女士/老师） */
  recipientTitle?: string
  /** 占位词 key → 已填值（不含 recipient，recipient 单独存） */
  values: Record<string, string>
  /** 累计打印次数 */
  printedCount: number
  /** 最近一次打印时间 */
  lastPrintedAt: string
  remark: string
}

/** 获奖人称谓选项（value 为空表示按类型自动） */
export const AWARD_TITLES: { value: string; label: string }[] = [
  { value: '', label: '自动（学生同学 / 家长家长）' },
  { value: '同学', label: '同学' },
  { value: '先生', label: '先生' },
  { value: '女士', label: '女士' },
  { value: '家长', label: '家长' },
  { value: '老师', label: '老师' }
]

/** 按类型给出的默认称谓：学生「同学」、家长「家长」（不擅自判定性别）、其他不加 */
export function defaultTitleOf(type: AwardRecipientType): string {
  if (type === 'student') return '同学'
  if (type === 'parent') return '家长'
  return ''
}

/**
 * 奖状上获奖人的写法：姓名 + 称谓（如「张三同学」「李四女士」）。
 * 姓名为空返回空串（避免出现孤零零的「同学」）；姓名已带同一称谓时不重复。
 */
export function recipientLabel(item: AwardItem | null | undefined): string {
  if (!item) return ''
  const name = String(item.recipient || '').trim()
  if (!name) return ''
  const title = String(item.recipientTitle || '').trim() || defaultTitleOf(item.recipientType)
  if (!title) return name
  if (name.slice(-title.length) === title) return name
  return name + title
}

/** 打印/预览专用：姓名 + 称谓 + 冒号（如「张三同学：」）；无称谓时只返回姓名 */
export function recipientLabelPrint(item?: AwardItem | null): string {
  if (!item) return ''
  const name = String(item.recipient || '').trim()
  if (!name) return ''
  const label = recipientLabel(item)
  return label === name ? name : label + '：'
}

/** 字段首行缩进默认值（字符）：评语 2，其余 0 */
export function defaultIndentOf(key?: AwardFieldKey): number {
  return key === 'comment' ? 2 : 0
}

/** 打印范围模式（unprinted：仅打印还没有打印记录的） */
export type AwardPrintRangeMode = 'all' | 'page' | 'range' | 'unprinted'

/** 奖状批次（一次打印任务） */
export interface AwardBatch {
  id: string
  title: string
  templateId: string
  createdAt: string
  updatedAt: string
  /** 批次级默认值：批量生成时写入每张；一键填充时使用 */
  defaults: Record<string, string>
  items: AwardItem[]
  /** 上次打印设置（便于连续重打） */
  lastPrint?: {
    mode: AwardPrintRangeMode
    from: number
    to: number
    at: string
  }
}

/** 模块存储结构 */
export interface AwardData {
  templates: AwardTemplate[]
  batches: AwardBatch[]
}

/** 生成唯一 id */
export function genAwardId(prefix: string): string {
  return prefix + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7)
}
