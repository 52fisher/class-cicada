// 报表填报模块纯函数测试（Node 直接跑，验证真实代码 reportSort.ts / fieldRegistry.ts / reportImport.ts / reportExport.ts）
const esbuild = require('esbuild')
const path = require('path')

function build(entry, out) {
  esbuild.buildSync({
    entryPoints: [entry],
    outfile: out,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    logLevel: 'silent'
  })
}

const tmpSort = path.join(__dirname, '..', 'tmp-report-sort.cjs')
const tmpField = path.join(__dirname, '..', 'tmp-report-field.cjs')
const tmpImport = path.join(__dirname, '..', 'tmp-report-import.cjs')
const tmpExport = path.join(__dirname, '..', 'tmp-report-export.cjs')

build(path.join(__dirname, '..', 'src/modules/report/utils/reportSort.ts'), tmpSort)
build(path.join(__dirname, '..', 'src/modules/report/utils/fieldRegistry.ts'), tmpField)
build(path.join(__dirname, '..', 'src/modules/report/utils/reportImport.ts'), tmpImport)
build(path.join(__dirname, '..', 'src/modules/report/utils/reportExport.ts'), tmpExport)

const { compareCell, inferSortType, isEmptyCell } = require(tmpSort)
const { STATIC_FIELDS, buildGradeFields, resolveFieldValue, allFields, staticFieldsByModule } = require(tmpField)
const { matchNamesToStudents, parsePastedNames } = require(tmpImport)
const { reportToText, hasDuplicateKeys } = require(tmpExport)

let pass = 0
let fail = 0
function ok(name, cond) {
  if (cond) { pass++; console.log('  ✓ ' + name) }
  else { fail++; console.log('  ✗ ' + name) }
}

console.log('== 排序 compareCell ==')
ok('数值升序：1 < 9', compareCell(1, 9, 'number') < 0)
ok('数值：文本数字 "12" > "9"（parseFloat）', compareCell('12', '9', 'number') > 0)
ok('文本字典序：a < b', compareCell('a', 'b', 'text') < 0)
ok('文本中文：阿 < 买（拼音字典序）', compareCell('阿不都拉', '买买提', 'text') < 0)
ok('拼音音序：abdl < mmt', compareCell('阿不都拉', '买买提', 'pinyin') < 0)
ok('拼音音序同首字母按字典序兜底', compareCell('阿力木', '阿里木', 'pinyin') === compareCell('阿力木', '阿里木', 'text'))
ok('空值恒排后：空 vs 值 → 空在后', compareCell('', 'x', 'text') > 0)
ok('空值恒排后：值 vs 空 → 值在前', compareCell('x', '', 'text') < 0)
ok('降序由上层 dir 控制（比较函数本身仍升序语义）', compareCell('b', 'a', 'text') > 0)
ok('inferSortType：姓名=pinyin', inferSortType('basic:姓名') === 'pinyin')
ok('inferSortType：序号=number', inferSortType('basic:序号') === 'number')
ok('inferSortType：grade=number', inferSortType('grade:x:总分') === 'number')
ok('inferSortType：普通列=text', inferSortType('basic:民族') === 'text')
ok('isEmptyCell：空串/NaN/空格', isEmptyCell('') && isEmptyCell('  ') && isEmptyCell(NaN) && isEmptyCell(null) && isEmptyCell(undefined))

console.log('== 字段注册表 ==')
ok('静态字段非空且含姓名', STATIC_FIELDS.some(function(f) { return f.key === 'basic:姓名' }))
ok('静态字段含全部模块', ['学生基础信息', '困难认定', '选社团', '宿舍管理', '社保卡管理', '卫生值日'].every(function(m) { return STATIC_FIELDS.some(function(f) { return f.module === m }) }))
const gf = buildGradeFields([
  { id: 'e1', examName: '月考一', grade: '八年级', examDate: '', subjects: ['语文', '数学'], records: [] }
])
ok('动态成绩字段：每科+总分+平均分+排名', gf.length === 6 && gf.some(function(f) { return f.key === 'grade:e1:语文' }) && gf.some(function(f) { return f.key === 'grade:e1:总分' }) && gf.some(function(f) { return f.key === 'grade:e1:班排名' }))
ok('allFields = 静态 + 动态', allFields([{ id: 'e1', examName: 'x', grade: '', examDate: '', subjects: ['语文'], records: [] }]).length === STATIC_FIELDS.length + 5)
ok('分组字段数一致', staticFieldsByModule().reduce(function(s, g) { return s + g.fields.length }, 0) === STATIC_FIELDS.length)

console.log('== resolveFieldValue 各模块取值 ==')
const student = {
  seq: 1, name: '测试学生01', gender: '男', ethnicity: '维吾尔族', birthDate: '2012-05-04',
  idNumber: '650101201205040013', formerResidence: '测试地区', guardianPhone: '13000000000',
  address: '测试路1号', boardingStatus: '寄宿生', grade: '八年级', classNo: '7',
  insurance: '中华保险', socialSecurity: '', lastDifficultyLevel: '一般困难', aidProject: '生活补助', amount: '750',
  fatherPhone: '', motherPhone: '13000000000', householdRegion: '测试省测试市', subsidyType: '寄宿生', remark: '测试备注',
  familyMembers: [
    { name: '测试家长', age: '35', relation: '母子', workUnit: '测试单位', occupation: '自由职业', annualIncome: '30000', health: '健康' }
  ]
}
const ctx = {
  student,
  sel: null, club: null, dorm: null, room: null, building: null, ss: null, hyg: null, group: null,
  examById: new Map()
}
ok('basic 字段直取', resolveFieldValue('basic:姓名', ctx) === '测试学生01' && resolveFieldValue('basic:班级', ctx) === '7' && resolveFieldValue('basic:金额', ctx) === '750')
ok('family 人均年收入 = 30000/2 = 15000', resolveFieldValue('family:人均年收入', ctx) === 15000)
ok('family 家庭成员数 = 1', resolveFieldValue('family:家庭成员数', ctx) === 1)
ok('family 成员合并列', resolveFieldValue('family:家庭成员姓名', ctx) === '测试家长' && resolveFieldValue('family:工作单位', ctx) === '测试单位')
ok('club 未选 → 否/空', resolveFieldValue('club:是否已选', ctx) === '否' && resolveFieldValue('club:选择社团', ctx) === '')
ok('club 已选（按社团ID resolve 老师/地点）', resolveFieldValue('club:负责老师', Object.assign({}, ctx, {
  sel: { seq: 1, studentName: '测试学生01', idNumber: '650101201205040013', grade: '', classNo: '', clubName: '足球社', clubId: 'c1' },
  club: { id: 'c1', name: '足球社', teacher: '王老师', capacity: 20, location: '操场', remark: '' }
})) === '王老师' && resolveFieldValue('club:活动地点', Object.assign({}, ctx, {
  sel: { seq: 1, studentName: 'y', idNumber: 'x', grade: '', classNo: '', clubName: '足球社', clubId: 'c1' },
  club: { id: 'c1', name: '足球社', teacher: '王老师', capacity: 20, location: '操场', remark: '' }
})) === '操场')
ok('dorm 未入住 → 否/空', resolveFieldValue('dorm:是否住宿', ctx) === '否' && resolveFieldValue('dorm:楼名', ctx) === '')
ok('dorm 已入住 → 楼名/楼层', resolveFieldValue('dorm:楼名', Object.assign({}, ctx, {
  dorm: { id: 'b1', roomId: 'r1', bedNo: '3', studentName: 'x', idNumber: 'y', classNo: '7', checkInDate: '2026-09-01' },
  room: { id: 'r1', buildingId: 'd1', floor: 2, roomNo: '201', bedCount: 8, remark: '' },
  building: { id: 'd1', name: '2号宿舍楼', floorCount: 6, gender: '男', remark: '' }
})) === '2号宿舍楼' && resolveFieldValue('dorm:楼层', Object.assign({}, ctx, {
  dorm: { id: 'b1', roomId: 'r1', bedNo: '3', studentName: 'x', idNumber: 'y', classNo: '7', checkInDate: '2026-09-01' },
  room: { id: 'r1', buildingId: 'd1', floor: 2, roomNo: '201', bedCount: 8, remark: '' },
  building: { id: 'd1', name: '2号宿舍楼', floorCount: 6, gender: '男', remark: '' }
})) === 2 && resolveFieldValue('dorm:房间号', Object.assign({}, ctx, {
  dorm: { id: 'b1', roomId: 'r1', bedNo: '3', studentName: 'x', idNumber: 'y', classNo: '7', checkInDate: '2026-09-01' },
  room: { id: 'r1', buildingId: 'd1', floor: 2, roomNo: '201', bedCount: 8, remark: '' },
  building: { id: 'd1', name: '2号宿舍楼', floorCount: 6, gender: '男', remark: '' }
})) === '201')
ok('ss 无卡 → 否/空', resolveFieldValue('ss:是否有社保卡', ctx) === '否')
ok('ss 有卡 → 银行/照片', resolveFieldValue('ss:收款人银行', Object.assign({}, ctx, {
  ss: { seq: 1, studentName: 'x', gender: '男', ethnicity: '维吾尔族', idNumber: 'y', gradeClass: '八7', hasPhoto: true, account: '6217', bank: '农业银行', bankBranch: '测试支行', bankCode: '103', remark: '' }
})) === '农业银行' && resolveFieldValue('ss:是否有照片', Object.assign({}, ctx, {
  ss: { seq: 1, studentName: 'x', gender: '男', ethnicity: '维吾尔族', idNumber: 'y', gradeClass: '八7', hasPhoto: true, account: '', bank: '', bankBranch: '', bankCode: '', remark: '' }
})) === '是')
ok('hyg 未分组 → 否/空', resolveFieldValue('hyg:是否已分组', ctx) === '否' && resolveFieldValue('hyg:所属小组', ctx) === '')
ok('hyg 已分组 → 小组名称/类型', resolveFieldValue('hyg:所属小组', Object.assign({}, ctx, {
  hyg: { idNumber: 'y', name: 'x', gender: '男', groupId: 'g1', post: '组长' },
  group: { id: 'g1', no: '1', name: '第一组', order: 1, gender: '男', remark: '' }
})) === '第一组' && resolveFieldValue('hyg:小组类型', Object.assign({}, ctx, {
  hyg: { idNumber: 'y', name: 'x', gender: '男', groupId: 'g1', post: '组长' },
  group: { id: 'g1', no: '1', name: '第一组', order: 1, gender: '男', remark: '' }
})) === '男生组' && resolveFieldValue('hyg:是否卫生委员', Object.assign({}, ctx, {
  hyg: { idNumber: 'y', name: 'x', gender: '男', groupId: 'g1', post: '卫生委员' },
  group: { id: 'g1', no: '1', name: '第一组', order: 1, gender: '男', remark: '' }
})) === '是')
ok('grade 无记录 → 空', resolveFieldValue('grade:e1:总分', Object.assign({}, ctx, {
  examById: new Map([['e1', { recById: new Map() }]])
})) === '')
const examMap = new Map([['e1', { recById: new Map([['650101201205040013', { seq: 1, studentName: 'x', idNumber: '650101201205040013', grade: '', classNo: '', scores: { 语文: 98, 数学: 90 }, total: 188, avg: 94, classRank: 1, gradeRank: 2 }]]) }]])
const gradeCtx = Object.assign({}, ctx, { examById: examMap })
ok('grade 有记录 → 科目/排名', resolveFieldValue('grade:e1:语文', gradeCtx) === 98 && resolveFieldValue('grade:e1:班排名', gradeCtx) === 1 && resolveFieldValue('grade:e1:总分', gradeCtx) === 188 && resolveFieldValue('grade:e1:平均分', gradeCtx) === 94 && resolveFieldValue('grade:e1:数学', gradeCtx) === 90)

console.log('== matchNamesToStudents 名单匹配 ==')
const students = [
  { name: '阿不都拉', idNumber: 'A1' },
  { name: '买买提', idNumber: 'B1' },
  { name: '阿不都拉', idNumber: 'A2' }
]
const m1 = matchNamesToStudents(['买买提', '阿不都拉', '不存在的人'], students)
ok('匹配数/顺序/未匹配', m1.matched === 2 && m1.studentIds[0] === 'B1' && m1.studentIds[1] === 'A1' && m1.unmatched.length === 1 && m1.unmatched[0] === '不存在的人')
ok('重名记录', m1.dupNames.length === 1 && m1.dupNames[0].name === '阿不都拉' && m1.dupNames[0].ids.length === 2)
ok('空姓名跳过', matchNamesToStudents(['', '  '], students).matched === 0)

console.log('== parsePastedNames 粘贴名单切割 ==')
ok('按行切割+空行忽略', parsePastedNames('阿不都拉\n\n买买提\n').length === 2 && parsePastedNames('阿不都拉\n\n买买提\n')[1] === '买买提')
ok('序号前缀清洗', parsePastedNames('1. 阿不都拉\n2、买买提\n3)古丽')[0] === '阿不都拉' && parsePastedNames('1. 阿不都拉\n2、买买提\n3)古丽')[1] === '买买提' && parsePastedNames('1. 阿不都拉\n2、买买提\n3)古丽')[2] === '古丽')
ok('多余字段截取', parsePastedNames('阿不都拉 男')[0] === '阿不都拉' && parsePastedNames('买买提，八年级7班')[0] === '买买提')
ok('CRLF 兼容', parsePastedNames('阿不都拉\r\n买买提').length === 2)
ok('点号序号', parsePastedNames('1.阿不都拉')[0] === '阿不都拉')

console.log('== reportToText / hasDuplicateKeys ==')
const rpt = {
  id: 'r1', title: '测试报表', createdAt: '', updatedAt: '',
  fields: [{ key: 'basic:姓名', label: '姓名', module: '学生基础信息', sortType: 'pinyin' }, { key: 'club:选择社团', label: '社团名称', module: '选社团', sortType: 'text' }],
  studentIds: ['A1'], listMode: 'system'
}
const rows = [{ studentId: 'A1', name: '阿不都拉', missing: false, dupCandidates: [], values: { 'basic:姓名': '阿不都拉', 'club:选择社团': '足球社' } }]
const text = reportToText(rpt, rows)
ok('文本含标题行/表头/数据', text.split('\n').length === 3 && text.indexOf('测试报表') === 0 && text.indexOf('序号\t姓名') > 0 && text.indexOf('社团名称') > 0 && text.indexOf('1\t阿不都拉\t足球社') > 0)
ok('重复 key 检测', hasDuplicateKeys([{ key: 'a', label: 'x', module: 'm', sortType: 'text' }, { key: 'a', label: 'y', module: 'm', sortType: 'text' }]) === true && hasDuplicateKeys([{ key: 'a', label: 'x', module: 'm', sortType: 'text' }]) === false)

const fs = require('fs')
;[tmpSort, tmpField, tmpImport, tmpExport].forEach(function(f) { if (fs.existsSync(f)) fs.unlinkSync(f) })

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败')
process.exit(fail > 0 ? 1 : 0)
