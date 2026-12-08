/**
 * 学科名称归一化（成绩导入/导出共用）
 *
 * 背景：在线阅卷系统、不同学校的成绩表对同一门课使用不同名称，
 * 如「道德与法治」常被写成「道法」「政治」「思想品德」等简称。
 * 导入时统一归一到系统内部标准名（与 DEFAULT_SUBJECTS 一致），保证成绩能写进对应科目。
 */

/** 标准名 -> 可识别的别名（含全称、简称、旧称；比较前会先清理空格/括号注记） */
export const SUBJECT_ALIASES: Record<string, string[]> = {
  '语文': ['语文', '语文（含作文）', '语基'],
  '数学': ['数学'],
  '英语': ['英语', '外语', '英语（含听力）', '英语（含听力口语）'],
  '道德与法治': ['道德与法治', '道法', '政治', '思想品德', '道德法治', '道德与法制', '政治与法治', '思品'],
  '历史': ['历史', '历史与社会'],
  '物理': ['物理'],
  '化学': ['化学'],
  '生物': ['生物', '生物学'],
  '地理': ['地理', '地理（含地图）']
}

/** 导出、模板使用的简写表头（仅展示层缩写，内部仍用标准名） */
export const SUBJECT_SHORT_LABEL: Record<string, string> = {
  '道德与法治': '道法'
}

/** 需求固定的 8 个学科列（导出成绩用，按给定顺序；考试未考的科留空） */
export const FIXED_EXPORT_SUBJECTS = ['语文', '数学', '英语', '道德与法治', '历史', '物理', '生物', '地理']

/** 模板表头学科列（导入模板用，含生物/地理） */
export const TEMPLATE_SUBJECTS = ['语文', '数学', '英语', '道德与法治', '历史', '物理', '生物', '地理']

/**
 * 清理课目名称：去所有空白字符、全角括号转半角、去掉末尾括号注记（如「（含听力）」「(100分)」）
 */
export function cleanSubjectLabel(raw: unknown): string {
  let s = String(raw == null ? '' : raw)
  s = s.replace(/[\s\u3000]+/g, '')
  s = s.replace(/（/g, '(').replace(/）/g, ')')
  s = s.replace(/\([^)]*\)$/g, '')
  return s
}

/**
 * 把外部课目名称归一化为系统标准名；无法识别返回 null
 * 支持「道德与法治」「道法」「政治」等别名，也兼容带括号注记的名称
 */
export function normalizeSubjectName(raw: unknown): string | null {
  const label = cleanSubjectLabel(raw)
  if (!label) return null
  for (const canonical of Object.keys(SUBJECT_ALIASES)) {
    const aliases = SUBJECT_ALIASES[canonical]
    if (aliases.indexOf(label) >= 0) return canonical
  }
  // 兜底：包含关系（如「道德与法治(A卷)」清理后仍带前缀，或「政治（开卷）」等）
  for (const canonical of Object.keys(SUBJECT_ALIASES)) {
    const aliases = SUBJECT_ALIASES[canonical]
    for (const a of aliases) {
      if (a.length >= 2 && label.indexOf(a) >= 0) return canonical
    }
  }
  return null
}

/** 导出用表头名称（道德与法治 -> 道法，其余原样） */
export function exportSubjectLabel(subject: string): string {
  return SUBJECT_SHORT_LABEL[subject] || subject
}
