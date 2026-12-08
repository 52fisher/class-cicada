/**
 * 特殊学生标签库（v2，2026-11-03）
 *
 * 依据学生资助/特殊群体认定口径：4 类固定标签（23 个）+ 家庭监护结构类关键词组合体系。
 * 设计目标：
 *  - 标签编码（code）稳定唯一：数据层 specialTags 只存编码，杜绝"同义不同名"；
 *  - 标准中文名称唯一：编辑页 / Excel 导入导出 / 报表填报一律经本文件映射，统计口径统一；
 *  - 家庭监护结构类（guardian）为「基础状态 + 抚养方 + 后续状态」三组短关键词自由拼接：
 *     学生选 1 个基础状态（必选）+ 0~1 个抚养方 + 0~1 个后续状态，展示时按
 *     「基础状态-抚养方-后续状态」顺序用短横线连接（如：离异-随父、丧偶-随母-再婚、孤儿）；
 *     相比旧 10 个固定长标签，关键词可拼出全部场景且无重复冗余；
 *     继子女身份由"再婚"自动派生，不单独设关键词；再婚不区分父/母方；
 *  - 旧版（v1）10 个监护长标签编码自动迁移为新关键词编码（storage 加载/导入统一接入 migrateGuardianTagCodes）；
 *    开发阶段不兼容旧 Excel 名称，导入仅识别当前标签/关键词名称；
 *  - 标签库只读：不开放自定义标签，避免重复录入与口径漂移；政策口径更新时仅需在此文件增删。
 */

/** 标签类别（5 类） */
export type SpecialTagCategory = 'economic' | 'guardian' | 'disability' | 'honor' | 'emergency'

/** 单个标签定义 */
export interface SpecialTagDef {
  /** 稳定编码（数据层存储值；严禁以中文作为存储值） */
  code: string
  /** 标准中文名称（展示 / 导出统一使用） */
  name: string
  /** 所属类别 */
  category: SpecialTagCategory
}

/** 标签类别定义（分组标题 + 徽标配色） */
export interface SpecialTagCategoryDef {
  code: SpecialTagCategory
  /** 类别中文名（分组标题） */
  name: string
  /** 徽标背景色（日/夜主题通用固定值，保证五类互不混淆、两态可读） */
  bg: string
  /** 徽标文字/边框色 */
  fg: string
}

/** 类别顺序与配色（顺序即编辑页分组展示顺序） */
export const SPECIAL_TAG_CATEGORIES: SpecialTagCategoryDef[] = [
  { code: 'economic', name: '家庭经济保障', bg: '#d7f5ea', fg: '#0b7a52' },
  { code: 'guardian', name: '家庭监护结构', bg: '#e8edff', fg: '#3b5bdb' },
  { code: 'disability', name: '身心特殊需求', bg: '#fef3cd', fg: '#9a6700' },
  { code: 'honor', name: '优抚与特殊贡献', bg: '#fee9e9', fg: '#b93b3b' },
  { code: 'emergency', name: '突发与临时困难', bg: '#f3e8ff', fg: '#7c3aed' }
]

/**
 * 家庭监护结构类关键词分组。
 * 组合规则：基础状态必选 1 个；抚养方、后续状态各可选 0~1 个。
 * 展示拼接顺序固定为 base → follow → after，关键词之间用「-」连接。
 */
export type GuardianKeywordGroup = 'base' | 'follow' | 'after'

/** 监护类关键词定义 */
export interface GuardianKeywordDef {
  /** 稳定编码（与固定标签编码同池，数据层存储值） */
  code: string
  /** 短关键词中文名（拼接展示用） */
  name: string
  /** 所属组合分组 */
  group: GuardianKeywordGroup
}

/** 监护类关键词分组顺序（即拼接顺序） */
export const GUARDIAN_GROUP_ORDER: GuardianKeywordGroup[] = ['base', 'follow', 'after']

/**
 * 家庭监护结构类短关键词库（11 个 = 基础状态 8 + 抚养方 2 + 后续状态 1）。
 * 覆盖旧版 10 个固定长标签的全部场景（"其他监护缺失"承接原"其他监护缺失情况"）。
 * 注：继子女身份由"再婚"自动派生，不单独设关键词；再婚不区分父/母方。
 */
export const GUARDIAN_KEYWORDS: GuardianKeywordDef[] = [
  // —— 基础状态（8，单选）——
  { code: 'divorce', name: '离异', group: 'base' },
  { code: 'widowed', name: '丧偶', group: 'base' },
  { code: 'leftBehind', name: '留守', group: 'base' },
  { code: 'unattended', name: '无人抚养', group: 'base' },
  { code: 'grandparentGuardian', name: '隔代监护', group: 'base' },
  { code: 'entrustedGuardian', name: '委托监护', group: 'base' },
  { code: 'orphan', name: '孤儿', group: 'base' },
  { code: 'otherGuardianMissing', name: '其他监护缺失', group: 'base' },
  // —— 抚养方（2，可选 0~1）——
  { code: 'withFather', name: '随父', group: 'follow' },
  { code: 'withMother', name: '随母', group: 'follow' },
  // —— 后续状态（1，可选 0~1）——
  { code: 'remarried', name: '再婚', group: 'after' }
]

/** 监护关键词按组取（保持库定义顺序） */
export function guardianKeywordsByGroup(group: GuardianKeywordGroup): GuardianKeywordDef[] {
  return GUARDIAN_KEYWORDS.filter(function(k) { return k.group === group })
}

/** 编码 → 监护关键词定义快速索引 */
export const GUARDIAN_KEYWORD_MAP: Record<string, GuardianKeywordDef> = Object.fromEntries(
  GUARDIAN_KEYWORDS.map(function(k) { return [k.code, k] })
)

/** 判断编码是否为监护类关键词（用于拼接/迁移/合并展示） */
export function isGuardianKeywordCode(code: string): boolean {
  return !!GUARDIAN_KEYWORD_MAP[code]
}

/** 当前选中编码中是否含某关键词编码 */
export function hasGuardianKeyword(codes: string[] | undefined, code: string): boolean {
  return Array.isArray(codes) && codes.includes(code)
}

/**
 * 监护关键词编码 → 拼接展示文本（按 base-follow-after 顺序用「-」连接）。
 * 例：['divorce','withFather'] → '离异-随父'；['widowed','withMother','remarried'] → '丧偶-随母-再婚'。
 * 例：['orphan'] → '孤儿'；无监护关键词 → ''。
 */
export function guardianTextFromCodes(codes: string[] | undefined): string {
  if (!Array.isArray(codes) || codes.length === 0) return ''
  const parts: string[] = []
  for (const g of GUARDIAN_GROUP_ORDER) {
    for (const k of GUARDIAN_KEYWORDS) {
      if (k.group === g && codes.includes(k.code)) parts.push(k.name)
    }
  }
  return parts.join('-')
}

/** 23 个固定标签（经济 8 / 身心 11 / 优抚 2 / 突发 2；监护类已改为关键词体系，不再在此列出） */
export const SPECIAL_TAG_DEFS: SpecialTagDef[] = [
  // —— 家庭经济保障类（8） ——
  { code: 'lowIncomeHousehold', name: '低保学生', category: 'economic' },
  { code: 'specialAssistanceStudent', name: '特困救助供养学生', category: 'economic' },
  { code: 'lowIncomeMarginal', name: '低保边缘学生', category: 'economic' },
  { code: 'expenditureDifficulty', name: '支出型困难家庭学生', category: 'economic' },
  { code: 'otherLowIncome', name: '其他低收入家庭学生', category: 'economic' },
  { code: 'povertyAlleviated', name: '脱贫家庭学生（原建档立卡）', category: 'economic' },
  { code: 'unstablePovertyAlleviated', name: '脱贫不稳定家庭学生', category: 'economic' },
  { code: 'easyRelapsePoverty', name: '边缘易致贫家庭学生', category: 'economic' },
  // —— 身心特殊需求类（11） ——
  { code: 'visualImpairment', name: '视力障碍学生', category: 'disability' },
  { code: 'hearingImpairment', name: '听力障碍学生', category: 'disability' },
  { code: 'speechImpairment', name: '言语障碍学生', category: 'disability' },
  { code: 'physicalDisability', name: '肢体障碍学生', category: 'disability' },
  { code: 'intellectualDisability', name: '智力障碍学生', category: 'disability' },
  { code: 'autism', name: '孤独症（自闭症）学生', category: 'disability' },
  { code: 'emotionalBehavioralDisorder', name: '情绪行为障碍学生', category: 'disability' },
  { code: 'learningDifficulty', name: '学习困难学生', category: 'disability' },
  { code: 'multipleDisability', name: '多重残疾学生', category: 'disability' },
  { code: 'disabledParentChild', name: '残疾人子女', category: 'disability' },
  { code: 'specialConstitution', name: '特异体质学生', category: 'disability' },
  // —— 优抚与特殊贡献类（2） ——
  { code: 'martyrChild', name: '烈士子女', category: 'honor' },
  { code: 'sacrificedSoldierChild', name: '因公牺牲军人子女', category: 'honor' },
  // —— 突发与临时困难类（2） ——
  { code: 'suddenSevereDifficulty', name: '突发严重困难家庭学生', category: 'emergency' },
  { code: 'majorFamilyChange', name: '家庭重大变故学生', category: 'emergency' }
]

/**
 * code → 标签定义快速索引（固定标签 + 监护关键词统一入池）。
 * 监护关键词视作 guardian 类标签（徽标配色走 guardian 蓝）。
 */
export const SPECIAL_TAG_MAP: Record<string, SpecialTagDef> = Object.fromEntries([
  ...SPECIAL_TAG_DEFS.map(function(d) { return [d.code, d] as const }),
  ...GUARDIAN_KEYWORDS.map(function(k) { return [k.code, { code: k.code, name: k.name, category: 'guardian' }] as const })
])

/**
 * 标准中文名 → code（Excel 导入按标签名反查编码）。
 * 注意：监护关键词名（离异/随父/孤儿…）为拼接单元，单独匹配仅用于关键词粒度反查；
 * 组合名（如"离异-随父"）由 resolveTagCodesByName 拆分后逐关键词匹配。
 */
export const SPECIAL_TAG_NAME_TO_CODE: Record<string, string> = Object.fromEntries(
  SPECIAL_TAG_DEFS.map(function(d) { return [d.name, d.code] }).concat(
    GUARDIAN_KEYWORDS.map(function(k) { return [k.name, k.code] })
  )
)

/** 按 code 查标签定义（固定标签或监护关键词；未知返回 undefined） */
export function tagDefByCode(code: string): SpecialTagDef | undefined {
  return SPECIAL_TAG_MAP[code]
}

/** 按 code 取标准中文名；未知编码原样返回（容错展示，永不抛错） */
export function tagNameByCode(code: string): string {
  const def = SPECIAL_TAG_MAP[code]
  return def ? def.name : code
}

/** 取某类别下的全部标签（保持定义顺序；guardian 返回 14 个关键词 def） */
export function tagsByCategory(cat: SpecialTagCategory): SpecialTagDef[] {
  if (cat === 'guardian') {
    return GUARDIAN_KEYWORDS.map(function(k) { return { code: k.code, name: k.name, category: 'guardian' as SpecialTagCategory } })
  }
  return SPECIAL_TAG_DEFS.filter(function(d) { return d.category === cat })
}

/** 按 code 取类别配色（徽标用）；未知编码返回灰色兜底 */
export function categoryColor(code: string): { bg: string; fg: string } {
  const def = SPECIAL_TAG_MAP[code]
  if (!def) return { bg: '#f1f2f4', fg: '#6b7280' }
  const cat = SPECIAL_TAG_CATEGORIES.find(function(c) { return c.code === def.category })
  return cat ? { bg: cat.bg, fg: cat.fg } : { bg: '#f1f2f4', fg: '#6b7280' }
}

/**
 * 旧版（v1）监护类 10 个长标签编码 → 新关键词编码组（数据自动迁移用）。
 * 旧编码在 1.6.0 曾作为合法标签直接落库；升级后统一展开为新关键词，保证统计口径无缝延续。
 */
export const LEGACY_GUARDIAN_CODE_MAP: Record<string, string[]> = {
  divorceFather: ['divorce', 'withFather'],
  divorceMother: ['divorce', 'withMother'],
  deFactoUnaccompanied: ['unattended'],
  orphan: ['orphan'],
  leftBehind: ['leftBehind'],
  fatherDeceased: ['widowed', 'withFather'],
  motherDeceased: ['widowed', 'withMother'],
  grandparentRaised: ['grandparentGuardian'],
  entrustedGuardianship: ['entrustedGuardian'],
  guardianshipDeficiency: ['otherGuardianMissing']
}

/**
 * 迁移旧监护编码：旧 10 编码展开为新关键词组，其余编码原样保留。
 * 与 normalizeTagCodes 串联使用（先迁移展开、后归一化去重排序）。
 */
export function migrateGuardianTagCodes(codes: unknown): string[] {
  if (!Array.isArray(codes)) return []
  const out: string[] = []
  for (const c of codes) {
    if (typeof c !== 'string') continue
    const mapped = LEGACY_GUARDIAN_CODE_MAP[c]
    if (mapped) { for (const m of mapped) out.push(m) }
    else out.push(c)
  }
  return out
}

/**
 * 归一化标签编码数组：仅保留合法编码（固定标签 + 监护关键词）、去重，
 * 监护关键词按 base-follow-after 顺序排序（保证拼接展示顺序稳定），非监护保持原始顺序。
 * 用于存储加载 / 保存 / 导入后的统一口径（未知编码一律剔除，防止脏数据污染统计）。
 */
export function normalizeTagCodes(codes: unknown): string[] {
  if (!Array.isArray(codes)) return []
  const seen = new Set<string>()
  const out: string[] = []
  const push = function(c: string) {
    if (typeof c === 'string' && SPECIAL_TAG_MAP[c] && !seen.has(c)) { seen.add(c); out.push(c) }
  }
  // 1) 先按拼接顺序收纳监护关键词（保证组合顺序稳定）
  for (const g of GUARDIAN_GROUP_ORDER) {
    for (const k of GUARDIAN_KEYWORDS) {
      if (k.group === g && codes.includes(k.code)) push(k.code)
    }
  }
  // 2) 再收纳其余固定标签（保持原始顺序）
  for (const c of codes) {
    if (typeof c !== 'string' || isGuardianKeywordCode(c)) continue
    push(c)
  }
  return out
}

/**
 * 展示单元：监护关键词合并为一个组合段（"-"连接），非监护标签各自为段。
 * 供列表徽标列 / 报表行值等按"展示单元"渲染，避免"离异""随父"拆成两个徽标。
 */
export function displayTagItems(codes: string[] | undefined): { text: string; badgeCode: string }[] {
  if (!Array.isArray(codes)) return []
  const guardian = codes.filter(isGuardianKeywordCode)
  const normal = codes.filter(function(c) { return !isGuardianKeywordCode(c) })
  const items: { text: string; badgeCode: string }[] = []
  const gt = guardianTextFromCodes(guardian)
  if (gt) items.push({ text: gt, badgeCode: 'divorce' /* guardian 类任意关键词编码：仅用于取配色 */ })
  for (const c of normal) items.push({ text: tagNameByCode(c), badgeCode: c })
  return items
}

/**
 * 标签编码列表 → 展示文本（Excel 导出 / 报表字段输出用）。
 * 监护关键词合并为一段（如"离异-随父"），与其它固定标签用顿号分隔。
 * 例：['divorce','withFather','lowIncomeHousehold'] → '离异-随父、低保学生'。
 */
export function tagsToText(codes: string[] | undefined): string {
  if (!Array.isArray(codes)) return ''
  const guardian = codes.filter(isGuardianKeywordCode)
  const normal = codes.filter(function(c) { return !isGuardianKeywordCode(c) })
  const parts: string[] = []
  const gt = guardianTextFromCodes(guardian)
  if (gt) parts.push(gt)
  for (const c of normal) parts.push(tagNameByCode(c))
  return parts.join('、')
}

/**
 * 展示文本（顿号/逗号/分号/空白分隔；监护组合段内用「-」连接）→ 编码列表（Excel 导入用）。
 * 解析规则（v2，开发阶段不兼容旧版长标签名）：
 *  1. 组合段按「-」（半角/全角）拆分为关键词，逐词在监护关键词库匹配；
 *  2. 固定标签名直接匹配。
 * 只识别库内名称：手工改过的未知名称一律丢弃，保证统计口径不漂移。
 */
export function resolveTagCodesByName(text: string): string[] {
  const parts = String(text || '').split(/[、,，;；\s]+/).map(function(s) { return s.trim() }).filter(Boolean)
  const seen = new Set<string>()
  const out: string[] = []
  const add = function(code: string) {
    if (SPECIAL_TAG_MAP[code] && !seen.has(code)) { seen.add(code); out.push(code) }
  }
  for (const p of parts) {
    // 1) 组合段：按「-」（半角/全角）拆分为关键词
    if (p.includes('-') || p.includes('－')) {
      const segs = p.split(/[-－]/).map(function(s) { return s.trim() }).filter(Boolean)
      let allMatched = true
      for (const seg of segs) {
        const code = SPECIAL_TAG_NAME_TO_CODE[seg]
        if (!code) { allMatched = false; break }
        add(code)
      }
      if (allMatched) continue
    }
    // 2) 固定标签名 / 单关键词
    const code = SPECIAL_TAG_NAME_TO_CODE[p]
    if (code) add(code)
  }
  return out
}
