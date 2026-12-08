import type { Student } from '../../../shared/types/student'

/** 自定义名单导入结果 */
export interface StudentListImportResult {
  /** 匹配到的学生身份证号码（按导入顺序） */
  studentIds: string[]
  matched: number
  /** 系统内不存在的姓名 */
  unmatched: string[]
  /** 系统内存在重名的姓名及其候选身份证 */
  dupNames: { name: string; ids: string[] }[]
}

/** 按姓名匹配学生（唯一则绑定；重名取第一个并记录候选供人工修正） */
export function matchNamesToStudents(names: string[], students: Student[]): StudentListImportResult {
  const nameToIds = new Map<string, string[]>()
  students.forEach(function(s) {
    const n = s.name || ''
    if (!n) return
    if (!nameToIds.has(n)) nameToIds.set(n, [])
    nameToIds.get(n)!.push(s.idNumber || '')
  })
  const studentIds: string[] = []
  const unmatched: string[] = []
  const dupNames: { name: string; ids: string[] }[] = []
  let matched = 0
  for (const raw of names) {
    const n = String(raw || '').trim()
    if (!n) continue
    const ids = nameToIds.get(n)
    if (!ids || ids.length === 0) { unmatched.push(n); continue }
    studentIds.push(ids[0])
    matched++
    if (ids.length > 1) dupNames.push({ name: n, ids })
  }
  return { studentIds, matched, unmatched, dupNames }
}

/** 将粘贴文本按行切割为姓名列表（空行忽略；支持"1. 阿不都拉"、"阿不都拉 男"等前缀/后缀脏数据清洗） */
export function parsePastedNames(text: string): string[] {
  return text.split(/\r?\n/).map(function(line) {
    // 去除常见前缀：序号点/顿号/逗号/括号、制表符、首尾空白；姓名通常为2-4个汉字（含·），保留纯姓名部分
    const cleaned = line.replace(/^\s*[\d一二三四五六七八九十]+[\.、．,，)）:：]\s*/, '').trim()
    if (!cleaned) return ''
    // 若行内还有多余字段（如"阿不都拉 男"、"阿不都拉\t八年级7班"），只取第一个词
    return cleaned.split(/[\s,，、;；]+/)[0].trim()
  }).filter(function(n) { return n })
}
