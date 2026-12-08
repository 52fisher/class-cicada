import type { Club, ClubSelection } from '../../../shared/types/common'
import { toLocalDateString } from '../../../shared/utils/formatHelper'

function genId(prefix: string): string {
  return prefix + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)
}

/** 批量导入社团 — Excel格式：社团名称|负责老师|容量上限|活动地点|备注 */
export async function importClubsExcel(file: File): Promise<Club[]> {
  const XLSX = await import('xlsx')
  return new Promise(function(resolve, reject) {
    file.arrayBuffer().then(function(buf) {
      try {
        const wb = XLSX.read(buf, { type: 'array' })
        const ws = wb.Sheets[wb.SheetNames[0]]
        const data: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
        if (data.length < 2) { resolve([]); return }

        const headers = (data[0] as string[]).map(function(h) { return String(h).trim() })
        const colMap: Record<string, number> = {}
        headers.forEach(function(h, i) { colMap[h] = i })

        const clubs: Club[] = []
        for (let i = 1; i < data.length; i++) {
          const row = data[i] as string[]
          if (!row || !row.length) continue
          const name = String(row[colMap['社团名称']] || '').trim()
          if (!name) continue
          clubs.push({
            id: genId('club'),
            name: name,
            teacher: String(row[colMap['负责老师']] || '').trim(),
            capacity: parseInt(String(row[colMap['容量上限']] || '0')) || 0,
            location: String(row[colMap['活动地点']] || '').trim(),
            remark: String(row[colMap.remark] || '').trim()
          })
        }
        resolve(clubs)
      } catch (e) {
        reject(e)
      }
    })
  })
}

/** 导出社团名单模板 */
export async function exportClubTemplate(): Promise<void> {
  const XLSX = await import('xlsx')
  const headers = ['社团名称', '负责老师', '容量上限', '活动地点', '备注']
  const ws = XLSX.utils.aoa_to_sheet([headers])
  ws['!cols'] = [{ wch: 16 }, { wch: 12 }, { wch: 10 }, { wch: 16 }, { wch: 16 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '社团名单')
  XLSX.writeFile(wb, '社团名单模板.xlsx')
}

/** 导出花名册（每个社团一个工作表；同名社团以老师区分工作表名，按具体社团ID归组） */
export async function exportRoster(clubs: Club[], selections: ClubSelection[]): Promise<void> {
  if (selections.length === 0) return
  const XLSX = await import('xlsx')

  const wb = XLSX.utils.book_new()

  // 解析某条选择对应的具体社团（优先ID，旧数据按名称回退）
  const resolveClub = function(s: ClubSelection): Club | undefined {
    if (s.clubId) return clubs.find(function(c) { return c.id === s.clubId })
    if (!s.clubName) return undefined
    return clubs.find(function(c) { return c.name === s.clubName })
  }

  const usedNames = new Set<string>()
  for (const club of clubs) {
    const list = selections.filter(function(s) { return resolveClub(s)?.id === club.id })
    const headers = ['序号', '学生姓名', '学籍号', '班级', '社团', '负责老师', '活动地点']
    const rows: (string | number)[][] = list.map(function(s, i) {
      return [i + 1, s.studentName, s.idNumber, s.classNo, club.name, club.teacher, club.location]
    })
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
    ws['!cols'] = [{ wch: 6 }, { wch: 12 }, { wch: 20 }, { wch: 10 }, { wch: 16 }, { wch: 10 }, { wch: 14 }]
    // 同名社团（不同老师）时工作表名追加老师，保证唯一
    let sheetName = club.name.substring(0, 28) || '社团'
    if (club.teacher) sheetName += '(' + club.teacher + ')'
    if (usedNames.has(sheetName)) sheetName = sheetName.substring(0, 20) + '_' + club.id.slice(-4)
    usedNames.add(sheetName)
    XLSX.utils.book_append_sheet(wb, ws, sheetName)
  }

  // 未选学生
  const unselected = selections.filter(function(s) { return !s.clubName })
  if (unselected.length > 0) {
    const headers = ['序号', '学生姓名', '学籍号', '班级']
    const rows = unselected.map(function(s, i) { return [i + 1, s.studentName, s.idNumber, s.classNo] })
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
    ws['!cols'] = [{ wch: 6 }, { wch: 12 }, { wch: 20 }, { wch: 10 }]
    XLSX.utils.book_append_sheet(wb, ws, '未选社团')
  }

  XLSX.writeFile(wb, '社团花名册_' + toLocalDateString() + '.xlsx')
}

/** 导出选社团汇总表 — 格式：序号 | 姓名 | 班级 | 社团名称 | 指导老师 | 活动地点（按具体社团解析，同名社团区分老师；地点可为空） */
export async function exportSelectionTable(selections: ClubSelection[], clubs: Club[]): Promise<void> {
  if (selections.length === 0) return
  const XLSX = await import('xlsx')
  const resolveClub = function(s: ClubSelection): Club | undefined {
    if (s.clubId) return clubs.find(function(c) { return c.id === s.clubId })
    if (!s.clubName) return undefined
    return clubs.find(function(c) { return c.name === s.clubName })
  }
  const headers = ['序号', '姓名', '班级', '社团名称', '指导老师', '活动地点']
  const rows: (string | number)[][] = selections.map(function(s) {
    const club = resolveClub(s)
    if (!club) return [s.seq, s.studentName, s.classNo, '未选', '', '']
    return [s.seq, s.studentName, s.classNo, club.name, club.teacher || '', club.location || '']
  })
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
  ws['!cols'] = [{ wch: 6 }, { wch: 12 }, { wch: 10 }, { wch: 16 }, { wch: 12 }, { wch: 14 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '选社团汇总')
  XLSX.writeFile(wb, '选社团汇总表_' + toLocalDateString() + '.xlsx')
}

/**
 * 导入选社团汇总表
 * 兼容表头：序号|姓名|班级|社团名称|指导老师（别名：学生姓名→姓名、选择社团→社团名称、负责老师→指导老师）
 * 匹配规则（社团名称可重复、多个老师带同名社团）：
 *  - 指导老师为空：按社团名称匹配（找到第一个有名额的该名称社团）
 *  - 指导老师非空：按 社团名称 + 指导老师 双重匹配（定位到对应老师负责的具体社团）
 * 按学籍号/姓名匹配学生，校验容量，返回可应用结果与跳过原因
 */
export async function importSelectionTable(
  file: File,
  clubs: Club[],
  current: ClubSelection[]
): Promise<{ ok: { index: number; clubId: string; clubName: string }[]; skipped: { name: string; reason: string }[] }> {
  const XLSX = await import('xlsx')
  return new Promise(function(resolve, reject) {
    file.arrayBuffer().then(function(buf) {
      try {
        const wb = XLSX.read(buf, { type: 'array' })
        const ws = wb.Sheets[wb.SheetNames[0]]
        const data: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
        if (data.length < 2) { resolve({ ok: [], skipped: [] }); return }

        // 定位表头行
        let headerRow = 0
        for (let i = 0; i < Math.min(data.length, 3); i++) {
          const row = data[i] as unknown[]
          if ((row || []).some(function(c) { return String(c).trim() === '姓名' }) && (row || []).some(function(c) { return String(c).trim() === '序号' || String(c).trim() === '班级' })) {
            headerRow = i
            break
          }
        }
        const headers = (data[headerRow] as unknown[]).map(function(h) { return String(h).trim() })
        const col = function(name: string): number { return headers.indexOf(name) }
        const nameCol = col('姓名') >= 0 ? col('姓名') : col('学生姓名')
        const idCol = col('学籍号')
        const clubCol = col('社团名称') >= 0 ? col('社团名称') : col('选择社团')
        const teacherCol = col('指导老师') >= 0 ? col('指导老师') : col('负责老师')
        if (nameCol < 0 || clubCol < 0) { resolve({ ok: [], skipped: [] }); return }

        // 学生匹配索引：优先学籍号，回退姓名
        const byId = new Map<string, number>()
        const byName = new Map<string, number>()
        current.forEach(function(s, i) {
          if (s.idNumber) byId.set(s.idNumber, i)
          if (s.studentName && !byName.has(s.studentName)) byName.set(s.studentName, i)
        })

        // 已占用名额（按具体社团ID计数，含导入中新增的分配）
        const assignedCount: Record<string, number> = {}
        const resolveId = function(s: ClubSelection): string {
          if (s.clubId) return s.clubId
          if (!s.clubName) return ''
          const c = clubs.find(function(x) { return x.name === s.clubName })
          return c ? c.id : ''
        }
        clubs.forEach(function(c) {
          assignedCount[c.id] = current.filter(function(s) { return resolveId(s) === c.id }).length
        })

        // 候选社团：名称+老师 双重匹配
        const findCandidates = function(clubName: string, teacherName: string): Club[] {
          if (teacherName) {
            return clubs.filter(function(c) { return c.name === clubName && c.teacher === teacherName })
          }
          return clubs.filter(function(c) { return c.name === clubName })
        }
        const takeCandidate = function(candidates: Club[]): Club | null {
          for (const c of candidates) {
            if (assignedCount[c.id] < c.capacity) {
              assignedCount[c.id]++
              return c
            }
          }
          return null
        }

        const ok: { index: number; clubId: string; clubName: string }[] = []
        const skipped: { name: string; reason: string }[] = []
        for (let r = headerRow + 1; r < data.length; r++) {
          const row = data[r] as unknown[]
          if (!row || !row.length) continue
          const name = String(row[nameCol] || '').trim()
          if (!name) continue
          const id = idCol >= 0 ? String(row[idCol] || '').trim() : ''
          const idx = (id && byId.has(id)) ? (byId.get(id) as number) : byName.get(name)
          if (idx === undefined) { skipped.push({ name: name, reason: '未在学生名单中找到' }); continue }

          let clubName = String(row[clubCol] || '').trim()
          if (!clubName || clubName === '未选') { ok.push({ index: idx, clubId: '', clubName: '' }); continue }
          const teacherName = teacherCol >= 0 ? String(row[teacherCol] || '').trim() : ''

          const candidates = findCandidates(clubName, teacherName)
          if (candidates.length === 0) {
            skipped.push({ name: name, reason: '社团"' + clubName + '"' + (teacherName ? '（' + teacherName + '）' : '') + '不存在' })
            continue
          }
          const target = takeCandidate(candidates)
          if (!target) {
            skipped.push({ name: name, reason: '社团"' + clubName + '"' + (teacherName ? '（' + teacherName + '）' : '') + '已满' })
            continue
          }
          ok.push({ index: idx, clubId: target.id, clubName: target.name })
        }
        resolve({ ok: ok, skipped: skipped })
      } catch (e) {
        reject(e)
      }
    })
  })
}
