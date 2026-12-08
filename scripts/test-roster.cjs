// 值日小组名单导出逻辑测试（Node 直接跑，验证真实代码 hygieneExport.ts 的 buildGroupRosterFromGroups / groupRosterToAoa）
// 2026-10-24：名单从"分组与区域"数据直接导出（组别+成员+岗位），与是否生成值日轮次无关
const esbuild = require('esbuild')
const path = require('path')
const fs = require('fs')

const outfile = path.join(__dirname, '..', 'tmp-roster.cjs')
esbuild.buildSync({
  entryPoints: [path.join(__dirname, '..', 'src/modules/hygiene/utils/hygieneExport.ts')],
  outfile,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  logLevel: 'silent'
})

const { buildGroupRosterFromGroups, groupRosterToAoa } = require(outfile)

let pass = 0, fail = 0
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name) }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  → ' + detail : '')) }
}

const groups = [
  { id: 'g1', no: '1', name: '第一组', order: 1, gender: '男', remark: '' },
  { id: 'g2', no: '2', name: '第二组', order: 2, gender: '女', remark: '' },
  { id: 'g3', no: '3', name: '第三组', order: 3, gender: '', remark: '' }
]
const members = [
  { idNumber: '1', name: '小明', gender: '男', groupId: 'g1', post: '扫地' },
  { idNumber: '2', name: '小王', gender: '男', groupId: 'g1', post: '拖地' },
  { idNumber: '3', name: '小红', gender: '女', groupId: 'g2', post: '擦窗' },
  { idNumber: '4', name: '小丽', gender: '女', groupId: 'g2', post: '' },
  { idNumber: '5', name: '小刚', gender: '男', groupId: 'g3', post: '组长' },
  { idNumber: '6', name: '小强', gender: '男', groupId: '', post: '卫生委员' }
]
const settingsGender = { mode: 'gender', subMode: 'even', postRotation: true, genderMapping: '男外女内', autoComplement: false }
const settingsNongender = { mode: 'nongender', subMode: 'even', postRotation: true, genderMapping: '男外女内', autoComplement: false }

console.log('== 模式1：按性别分工（男组室外 + 女组室内，分块展示） ==')
{
  const blocks = buildGroupRosterFromGroups(groups, members, settingsGender)
  check('分块数量 = 3（室外+室内+通用；未分组卫生委员不出现）', blocks.length === 3)
  check('室外块在前（男外女内），标题=班级室外值日分工名单', blocks[0].category === '室外' && blocks[0].title === '班级室外值日分工名单')
  check('室内块在后，标题=班级室内值日分工名单', blocks[1].category === '室内' && blocks[1].title === '班级室内值日分工名单')
  check('无性别混合组归通用块（班级卫生值日分工名单）', blocks[2].title === '班级卫生值日分工名单' && blocks[2].groups[0].rows[0].name === '小刚')
  const outdoor = blocks[0]
  check('室外块 1 个小组（第一组 男生组）', outdoor.groups.length === 1 && outdoor.groups[0].label === '第一组（男生组）')
  check('室外组 2 名成员', outdoor.groups[0].rows.length === 2)
  check('室外成员岗位正确', outdoor.groups[0].rows[0].name === '小明' && outdoor.groups[0].rows[0].post === '扫地')
  const indoor = blocks[1]
  check('室内块 1 个小组（第二组 女生组）', indoor.groups.length === 1 && indoor.groups[0].label === '第二组（女生组）')
  check('室内组 2 名成员（含无岗位成员）', indoor.groups[0].rows.length === 2 && indoor.groups[0].rows[1].post === '')
  check('未分组卫生委员不在名单中', !blocks.some(function(b) { return b.groups.some(function(g) { return g.rows.some(function(x) { return x.name === '小强' }) }) }))
}

console.log('== aoa 与合并区间（无日期列，无轮次标题） ==')
{
  const { aoa, merges } = groupRosterToAoa(groups, members, settingsGender)
  check('首行标题 = 班级室外值日分工名单', aoa[0][0] === '班级室外值日分工名单')
  check('室外块表头（3列：组别/姓名/分工）', JSON.stringify(aoa[1]) === JSON.stringify(['组别','姓名','分工']))
  check('室内块标题', aoa[4][0] === '班级室内值日分工名单')
  check('组别列首行填组名', aoa[2][0] === '第一组（男生组）' && aoa[6][0] === '第二组（女生组）')
  check('数据行姓名/岗位', aoa[2][1] === '小明' && aoa[2][2] === '扫地')
  check('每行均为 3 列', aoa.every(function(row) { return row.length === 3 }))
  check('室外块标题合并 A1:C1', merges.some(m => m.s.r === 0 && m.s.c === 0 && m.e.r === 0 && m.e.c === 2))
  check('室外组别合并（2行：r2-3）', merges.some(m => m.s.r === 2 && m.s.c === 0 && m.e.r === 3 && m.e.c === 0))
  check('室内组别合并（2行：r6-7）', merges.some(m => m.s.r === 6 && m.s.c === 0 && m.e.r === 7 && m.e.c === 0))
}

console.log('== 模式2：不按性别分工（单块通用标题） ==')
{
  const blocks = buildGroupRosterFromGroups(groups, members, settingsNongender)
  check('分块数量 = 1', blocks.length === 1)
  check('标题=班级卫生值日分工名单', blocks[0].title === '班级卫生值日分工名单')
  check('3 个小组全部聚合', blocks[0].groups.length === 3)
  check('混合组（无性别）正常列出', blocks[0].groups.some(function(g) { return g.label === '第三组' && g.rows[0].name === '小刚' }))
}

console.log('== 男内女外方向：男组块=室内在前 ==')
{
  const s = { ...settingsGender, genderMapping: '男内女外' }
  const blocks = buildGroupRosterFromGroups(groups, members, s)
  check('室内块在前且男组在内', blocks[0].category === '室内' && blocks[0].groups[0].label === '第一组（男生组）')
  check('室外块在后且女组在外', blocks[1].category === '室外' && blocks[1].groups[0].label === '第二组（女生组）')
}

console.log('== 边界：无分组 / 无成员 ==')
{
  const empty = buildGroupRosterFromGroups(groups, [], settingsGender)
  check('无成员返回空块列表', empty.length === 0)
  const noGroups = buildGroupRosterFromGroups([], members, settingsGender)
  check('无小组返回空块列表', noGroups.length === 0)
}

console.log('\n结果: ' + pass + ' 通过, ' + fail + ' 失败')
fs.unlinkSync(outfile)
process.exit(fail > 0 ? 1 : 0)
