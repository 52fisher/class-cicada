import type { DormBuilding, DormRoom, DormBed, DormAssignment } from '../../../shared/types/common'
import type { DormData } from '../store/useDormStore'
import { toLocalDateString } from '../../../shared/utils/formatHelper'

/** 导出宿舍分配总表 */
export async function exportDormExcel(buildings: DormBuilding[], rooms: DormRoom[], beds: DormBed[]): Promise<void> {
  const XLSX = await import('xlsx')
  const headers = ['楼名', '楼层', '房间号', '床号', '学生姓名', '学籍号', '班级', '入住日期']

  const rows: (string | number)[][] = []
  for (const bed of beds) {
    const room = rooms.find(function(r) { return r.id === bed.roomId })
    if (!room) continue
    const building = buildings.find(function(b) { return b.id === room.buildingId })
    rows.push([
      building?.name || '',
      room.floor,
      room.roomNo,
      bed.bedNo,
      bed.studentName,
      bed.idNumber,
      bed.classNo,
      bed.checkInDate
    ])
  }

  const wsData = [headers, ...rows]
  const ws = XLSX.utils.aoa_to_sheet(wsData)
  ws['!cols'] = [
    { wch: 12 }, { wch: 6 }, { wch: 8 }, { wch: 6 },
    { wch: 12 }, { wch: 20 }, { wch: 10 }, { wch: 12 }
  ]

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '宿舍分配表')
  XLSX.writeFile(wb, '宿舍分配表_' + toLocalDateString() + '.xlsx')
}

/** 导出空表模板 */
export async function exportTemplate(): Promise<void> {
  const XLSX = await import('xlsx')
  const headers = ['楼名', '楼层', '房间号', '床号', '学生姓名', '学籍号', '班级', '入住日期']
  const ws = XLSX.utils.aoa_to_sheet([headers])
  ws['!cols'] = [
    { wch: 12 }, { wch: 6 }, { wch: 8 }, { wch: 6 },
    { wch: 12 }, { wch: 20 }, { wch: 10 }, { wch: 12 }
  ]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '宿舍导入模板')
  XLSX.writeFile(wb, '宿舍导入模板.xlsx')
}

/** 导入Excel — 自动构建楼栋/房间/床位结构 */
export async function importDormExcel(file: File): Promise<DormData> {
  const XLSX = await import('xlsx')
  return new Promise(function(resolve, reject) {
    file.arrayBuffer().then(function(buf) {
      try {
        const wb = XLSX.read(buf, { type: 'array' })
        const ws = wb.Sheets[wb.SheetNames[0]]
        const data: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
        if (data.length < 2) { resolve({ buildings: [], rooms: [], beds: [] }); return }

        const headers = (data[0] as string[]).map(function(h) { return String(h).trim() })
        const colMap: Record<string, number> = {}
        headers.forEach(function(h, i) { colMap[h] = i })

        const assignments: DormAssignment[] = []
        for (let i = 1; i < data.length; i++) {
          const row = data[i] as string[]
          if (!row || !row.length) continue
          const buildingName = String(row[colMap['楼名']] || '').trim()
          if (!buildingName) continue
          assignments.push({
            name: buildingName,
            floor: parseInt(String(row[colMap['楼层']] || '0')) || 0,
            roomNo: String(row[colMap['房间号']] || ''),
            bedNo: String(row[colMap['床号']] || ''),
            studentName: String(row[colMap.studentName] || ''),
            idNumber: String(row[colMap.idNumber] || ''),
            classNo: String(row[colMap.classNo] || ''),
            checkInDate: String(row[colMap['入住日期']] || '')
          })
        }

        // 从分配记录反向构建结构
        const buildingMap = new Map<string, DormBuilding>()
        const roomMap = new Map<string, DormRoom>()
        const bedList: DormBed[] = []

        function genId(prefix: string): string {
          return prefix + '_' + Math.random().toString(36).slice(2, 10)
        }

        for (const a of assignments) {
          if (!buildingMap.has(a.name)) {
            buildingMap.set(a.name, {
              id: genId('bld'),
              name: a.name,
              floorCount: 0,
              gender: '',
              remark: ''
            })
          }
          const building = buildingMap.get(a.name)!
          if (a.floor > building.floorCount) building.floorCount = a.floor

          const roomKey = a.name + '_' + a.floor + '_' + a.roomNo
          if (!roomMap.has(roomKey)) {
            roomMap.set(roomKey, {
              id: genId('room'),
              buildingId: building.id,
              floor: a.floor,
              roomNo: a.roomNo,
              bedCount: 0,
              remark: ''
            })
          }
          const room = roomMap.get(roomKey)!
          room.bedCount++

          bedList.push({
            id: genId('bed'),
            roomId: room.id,
            bedNo: a.bedNo,
            studentName: a.studentName,
            idNumber: a.idNumber,
            classNo: a.classNo,
            checkInDate: a.checkInDate
          })
        }

        resolve({
          buildings: Array.from(buildingMap.values()),
          rooms: Array.from(roomMap.values()),
          beds: bedList
        })
      } catch (e) {
        reject(e)
      }
    })
  })
}
