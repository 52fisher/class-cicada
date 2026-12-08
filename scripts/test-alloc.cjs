// 卫生值日分配算法测试（Node 直接跑，验证真实代码 hygieneAlloc.ts）
const esbuild = require('esbuild')
const path = require('path')
const fs = require('fs')

const outfile = path.join(__dirname, '..', 'tmp-alloc.cjs')
esbuild.buildSync({
  entryPoints: [path.join(__dirname, '..', 'src/modules/hygiene/utils/hygieneAlloc.ts')],
  outfile,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  logLevel: 'silent'
})

const { computeAlloc, slotsOf, parseJobs, applyAreaJobs, ensureBothCategories } = require(outfile)

const outfileTpl = path.join(__dirname, '..', 'tmp-tpl.cjs')
esbuild.buildSync({
  entryPoints: [path.join(__dirname, '..', 'src/modules/hygiene/utils/hygieneTemplate.ts')],
  outfile: outfileTpl,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  logLevel: 'silent'
})
const { toChineseNum, parseTemplate, generateNames } = require(outfileTpl)

const outfileRound = path.join(__dirname, '..', 'tmp-round.cjs')
esbuild.buildSync({
  entryPoints: [path.join(__dirname, '..', 'src/modules/hygiene/utils/hygieneRound.ts')],
  outfile: outfileRound,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  logLevel: 'silent'
})
const round = require(outfileRound)

let pass = 0, fail = 0
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name) }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  → ' + detail : '')) }
}

// 通用造数
function mkMembers(specs) {
  return specs.map(function(s, i) {
    return { idNumber: 'ID' + i, name: s[0], gender: s[1], groupId: 'g1', post: '' }
  })
}
function mkAreas(specs) {
  return specs.map(function(s, i) {
    return { id: 'a' + i, name: s[0], category: s[1], requiredCount: s[2], jobs: s[3] || '' }
  })
}
const M = function(男数, 女数) {
  const arr = []
  for (let i = 0; i < 男数; i++) arr.push(['男' + i, '男'])
  for (let i = 0; i < 女数; i++) arr.push(['女' + i, '女'])
  return arr
}
const base = { groupId: 'g1', mode: 'gender', subMode: 'whole', offset: 0, round: 1 }

console.log('== 模式1：按性别分工（男组+女组两个小组同时值日） ==')
/** 双小组合并：男组、女组分别分配（noEnsure），合并后类别保底（crossFill=false 时不做合并保底） */
const mergeGender = function(男数, 女数, areas, mapping, offset, crossFill) {
  const slots = slotsOf(areas)
  const cf = crossFill === undefined ? true : crossFill
  let pairs = []
  if (男数 > 0) pairs = pairs.concat(computeAlloc({ ...base, mode: 'gender', gender: '男', genderMapping: mapping, members: mkMembers(M(男数, 0)), areas, noEnsure: true, offset: offset || 0, crossFill: cf }))
  if (女数 > 0) pairs = pairs.concat(computeAlloc({ ...base, mode: 'gender', gender: '女', genderMapping: mapping, members: mkMembers(M(0, 女数)), areas, noEnsure: true, offset: offset || 0, crossFill: cf }))
  if (cf === false) return pairs
  return ensureBothCategories(pairs, slots)
}

// 男组人数 = 室外槽位
{
  const r = mergeGender(4, 4, mkAreas([['操场','室外',4],['教室','室内',4]]), '男外女内')
  check('男组全室外(4)', r.filter(x => x.m.gender==='男' && x.slot && x.slot.category==='室外').length === 4)
  check('女组全室内(4)', r.filter(x => x.m.gender==='女' && x.slot && x.slot.category==='室内').length === 4)
}

// 男组人数 > 室外槽位：溢出到室内
{
  const r = mergeGender(6, 2, mkAreas([['操场','室外',4],['教室','室内',4]]), '男外女内')
  check('男多：室外槽填满(4)', r.filter(x => x.slot && x.slot.category==='室外').length === 4)
  check('男多：室内也有人(4)', r.filter(x => x.slot && x.slot.category==='室内').length === 4)
  check('男多：多余男生溢入室内(2)', r.filter(x => x.m.gender==='男' && x.slot && x.slot.category==='室内').length === 2)
}

// 男组人数 < 室外槽位：男组全室外，女组溢出补室外
{
  const r = mergeGender(2, 6, mkAreas([['操场','室外',4],['教室','室内',4]]), '男外女内')
  check('男少：男生全室外(2)', r.filter(x => x.m.gender==='男' && x.slot && x.slot.category==='室外').length === 2)
  check('男少：室外缺口由女生补(室外共4)', r.filter(x => x.slot && x.slot.category==='室外').length === 4)
  check('男少：室内也有人(4)', r.filter(x => x.slot && x.slot.category==='室内').length === 4)
}

// 男内女外（可配置方向）
{
  const r = mergeGender(4, 4, mkAreas([['操场','室外',4],['教室','室内',4]]), '男内女外')
  check('男内女外：男生全室内', r.filter(x => x.m.gender==='男' && x.slot && x.slot.category==='室内').length === 4)
  check('男内女外：女生全室外', r.filter(x => x.m.gender==='女' && x.slot && x.slot.category==='室外').length === 4)
}

console.log('== 模式1：人数不足自动互补（可选设置，默认关闭） ==')
// 互补关闭：男组只负责室外、女组只负责室内，人少岗位留空、人多本类消化，不跨组补位
{
  const r = mergeGender(2, 6, mkAreas([['操场','室外',4],['教室','室内',4]]), '男外女内', 0, false)
  check('互补关-男少：男生全室外(2)，室外缺口留空', r.filter(x => x.m.gender==='男' && x.slot && x.slot.category==='室外').length === 2)
  check('互补关-男少：女生不补室外', r.filter(x => x.m.gender==='女' && x.slot && x.slot.category==='室外').length === 0)
  check('互补关-女多：女生全在室内（本类消化）', r.filter(x => x.m.gender==='女' && x.slot && x.slot.category==='室内').length === 6)
}
{
  const r = mergeGender(4, 2, mkAreas([['操场','室外',4],['教室','室内',4]]), '男外女内', 0, false)
  check('互补关-男足：男生全室外(4)', r.filter(x => x.m.gender==='男' && x.slot && x.slot.category==='室外').length === 4)
  check('互补关-女少：女生全室内(2)，室内缺口留空', r.filter(x => x.m.gender==='女' && x.slot && x.slot.category==='室内').length === 2)
  check('互补关：男生不溢入室内', r.filter(x => x.m.gender==='男' && x.slot && x.slot.category==='室内').length === 0)
}
{
  const r = mergeGender(4, 0, mkAreas([['操场','室外',4],['教室','室内',4]]), '男外女内', 0, false)
  check('互补关-纯男组：全室外，室内无人（不保底）', r.filter(x => x.slot && x.slot.category==='室外').length === 4 && r.filter(x => x.slot && x.slot.category==='室内').length === 0)
}
// 互补开启（默认行为）：男少 → 女组溢出补室外
{
  const r = mergeGender(2, 6, mkAreas([['操场','室外',4],['教室','室内',4]]), '男外女内')
  check('互补开-男少：室外缺口由女生补(室外共4)', r.filter(x => x.slot && x.slot.category==='室外').length === 4)
  check('互补开-男少：室内也有人(4)', r.filter(x => x.slot && x.slot.category==='室内').length === 4)
}

console.log('== 模式2B：人数均分 ==')
{
  const r = computeAlloc({ ...base, mode: 'nongender', subMode: 'even', members: mkMembers(M(5, 5)), areas: mkAreas([['操场','室外',4],['教室','室内',6]]) })
  check('全员有区域', r.length === 10 && r.every(x => x.slot !== null))
  check('室外4人', r.filter(x => x.slot && x.slot.category==='室外').length === 4)
  check('室内6人', r.filter(x => x.slot && x.slot.category==='室内').length === 6)
}

console.log('== 模式2A：整块包干（整组负责全部区域，室内外每天都有） ==')
// 6人分8槽（室外4+室内4）：按序填充，室内外都覆盖
{
  const r = computeAlloc({ ...base, mode: 'nongender', subMode: 'whole', members: mkMembers(M(3, 3)), areas: mkAreas([['操场','室外',4],['教室','室内',4]]) })
  check('2A：全员有区域', r.every(x => x.slot !== null))
  check('2A：室外有人', r.some(x => x.slot && x.slot.category==='室外'))
  check('2A：室内有人', r.some(x => x.slot && x.slot.category==='室内'))
  check('2A：室外槽位优先填充(室外4人)', r.filter(x => x.slot && x.slot.category==='室外').length === 4)
}
// offset 轮换改变成员落点
{
  const a1 = computeAlloc({ ...base, mode: 'nongender', subMode: 'whole', members: mkMembers(M(3, 3)), areas: mkAreas([['操场','室外',4],['教室','室内',4]]) })
  const a2 = computeAlloc({ ...base, mode: 'nongender', subMode: 'whole', offset: 1, members: mkMembers(M(3, 3)), areas: mkAreas([['操场','室外',4],['教室','室内',4]]) })
  check('2A：offset 轮换改变落点', JSON.stringify(a1.map(x => x.m.name)) !== JSON.stringify(a2.map(x => x.m.name)))
}
// 缺员时保底：2人分8槽 → 室内外各至少1人
{
  const r = computeAlloc({ ...base, mode: 'nongender', subMode: 'whole', members: mkMembers(M(2, 0)), areas: mkAreas([['操场','室外',4],['教室','室内',4]]) })
  check('2A缺员：室外有人', r.some(x => x.slot && x.slot.category==='室外'))
  check('2A缺员：室内有人（保底）', r.some(x => x.slot && x.slot.category==='室内'))
}

console.log('== 类别保底：每天必须同时覆盖室内与室外 ==')
{
  // 双组模型：纯男组 + 室外槽位足够 → 合并保底移一人进室内
  const r = mergeGender(4, 0, mkAreas([['操场','室外',4],['教室','室内',4]]), '男外女内')
  check('纯男组：室内有人（保底）', r.some(x => x.slot && x.slot.category==='室内'))
  check('纯男组：室外有人', r.some(x => x.slot && x.slot.category==='室外'))
}
{
  // 双组模型：纯女组
  const r = mergeGender(0, 4, mkAreas([['操场','室外',4],['教室','室内',4]]), '男外女内')
  check('纯女组：室外有人（保底）', r.some(x => x.slot && x.slot.category==='室外'))
  check('纯女组：室内有人', r.some(x => x.slot && x.slot.category==='室内'))
}
{
  // 模式2B 随机均分：极端场景（成员恰好全部分到室外）→ 保底
  const areas = mkAreas([['操场','室外',4],['教室','室内',4]])
  const members = mkMembers(M(6, 0))
  const r = computeAlloc({ ...base, mode: 'nongender', subMode: 'even', members, areas })
  check('2B：室内外都有人', r.some(x => x.slot && x.slot.category==='室外') && r.some(x => x.slot && x.slot.category==='室内'))
}
{
  // ensureBothCategories 纯函数：全室外 → 移1人进室内
  const areas = mkAreas([['操场','室外',2],['教室','室内',2]])
  const slots = slotsOf(areas)
  const pairs = mkMembers(M(2, 0)).map(function(m) { return { m, slot: slots[0] } })
  const fixed = ensureBothCategories(pairs, slots)
  check('ensureBoth：全室外补室内', fixed.some(x => x.slot && x.slot.category==='室内'))
}
{
  // 只有室外区域时无需保底
  const r = computeAlloc({ ...base, mode: 'nongender', subMode: 'whole', members: mkMembers(M(2, 0)), areas: mkAreas([['操场','室外',5]]) })
  check('仅室外区域：全部室外', r.every(x => x.slot && x.slot.category==='室外'))
}

console.log('== 边界：超员 / 缺员 / 无区域 ==')
{
  // 模式2 整组包干：8人填7槽 → 全员有区域，溢出并入最后区域
  const r = computeAlloc({ ...base, mode: 'nongender', subMode: 'whole', members: mkMembers(M(5, 3)), areas: mkAreas([['操场','室外',5],['教室','室内',2]]) })
  check('超员：全员有区域', r.length === 8 && r.every(x => x.slot !== null))
  check('超员：室外5人', r.filter(x => x.slot && x.slot.category==='室外').length === 5)
  check('超员：室内外都有人', r.some(x => x.slot && x.slot.category==='室内'))
}
{
  const r = computeAlloc({ ...base, mode: 'nongender', subMode: 'whole', members: mkMembers(M(2, 0)), areas: mkAreas([['操场','室外',5]]) })
  check('缺员：只有2人分配', r.length === 2 && r.every(x => x.slot !== null))
}
{
  const r = computeAlloc({ ...base, mode: 'nongender', subMode: 'whole', members: mkMembers(M(2, 2)), areas: [] })
  check('无区域：全部未分配', r.length === 4 && r.every(x => x.slot === null))
}
{
  const r = computeAlloc({ ...base, mode: 'nongender', subMode: 'whole', members: [], areas: mkAreas([['操场','室外',2]]) })
  check('无成员：返回空', r.length === 0)
}

console.log('== 确定性 & 岗位轮换 ==')
{
  const args = { ...base, mode: 'nongender', subMode: 'whole', members: mkMembers(M(4, 4)), areas: mkAreas([['操场','室外',4],['教室','室内',4]]) }
  const r1 = computeAlloc(args)
  const r2 = computeAlloc(args)
  check('同参数结果可复现', JSON.stringify(r1) === JSON.stringify(r2))
  const r3 = computeAlloc({ ...args, offset: 1 })
  check('岗位轮换改变成员顺序', JSON.stringify(r1) !== JSON.stringify(r3))
}

console.log('== slotsOf 展平 ==')
{
  const slots = slotsOf(mkAreas([['操场','室外',2],['教室','室内',3]]))
  check('槽位展平 2+3=5', slots.length === 5)
}

console.log('== 小组批量模板 ==')
{
  check('数字转中文：1→一', toChineseNum(1) === '一')
  check('数字转中文：10→十', toChineseNum(10) === '十')
  check('数字转中文：11→十一', toChineseNum(11) === '十一')
  check('数字转中文：20→二十', toChineseNum(20) === '二十')
  check('数字转中文：21→二十一', toChineseNum(21) === '二十一')
  check('数字转中文：100→一百', toChineseNum(100) === '一百')
  check('数字转中文：101→一百零一', toChineseNum(101) === '一百零一')
  check('数字转中文：110→一百一十', toChineseNum(110) === '一百一十')
  check('数字转中文：111→一百一十一', toChineseNum(111) === '一百一十一')
  check('数字转中文：999→九百九十九', toChineseNum(999) === '九百九十九')
}
{
  const p1 = parseTemplate('第1组')
  const p2 = parseTemplate('第一组')
  const p3 = parseTemplate('组1')
  const p4 = parseTemplate('{n}组')
  const p5 = parseTemplate('卫生小组')
  check('解析"第1组"', p1 && p1.prefix === '第' && p1.suffix === '组' && p1.format === 'arab')
  check('解析"第一组"', p2 && p2.prefix === '第' && p2.suffix === '组' && p2.format === 'chinese')
  check('解析"组1"', p3 && p3.prefix === '组' && p3.suffix === '' && p3.format === 'arab')
  check('解析"{n}组"', p4 && p4.prefix === '' && p4.suffix === '组' && p4.format === 'arab')
  check('无序号返回null', p5 === null)
}
{
  const g1 = generateNames('第1组', 1, 3)
  const g2 = generateNames('第一组', 1, 3)
  const g3 = generateNames('第1组', 1, 3, 'chinese')
  const g4 = generateNames('第5组', 5, 2)
  const g5 = generateNames('第一组', 2, 2)
  const g6 = generateNames('卫生小组', 1, 3)
  check('第1组→1/2/3', JSON.stringify(g1) === JSON.stringify(['第1组','第2组','第3组']))
  check('第一组→一/二/三', JSON.stringify(g2) === JSON.stringify(['第一组','第二组','第三组']))
  check('强制中文格式', JSON.stringify(g3) === JSON.stringify(['第一组','第二组','第三组']))
  check('起始序号5', JSON.stringify(g4) === JSON.stringify(['第5组','第6组']))
  check('中文起始序号2', JSON.stringify(g5) === JSON.stringify(['第二组','第三组']))
  check('无序号返回null', g6 === null)
}

console.log('== 区域岗位分工 ==')
{
  const jobs = parseJobs('扫地、拖地，擦窗;倒垃圾 黑板')
  check('岗位文本拆分', JSON.stringify(jobs) === JSON.stringify(['扫地','拖地','擦窗','倒垃圾','黑板']))
  check('空文本返回空数组', JSON.stringify(parseJobs('')) === '[]')
  const r = computeAlloc({ ...base, mode: 'nongender', subMode: 'even', members: mkMembers(M(3, 0)), areas: mkAreas([['教室','室内',3,'扫地、拖地、擦窗']]) })
  const withJobs = applyAreaJobs(r)
  check('区域岗位按序填充', JSON.stringify(withJobs.map(x => x.job)) === JSON.stringify(['扫地','拖地','擦窗']))
}
{
  // 成员预设岗位优先（卫生委员）
  const members = [{ idNumber: 'ID0', name: '甲', gender: '男', groupId: 'g1', post: '卫生委员' },
                   { idNumber: 'ID1', name: '乙', gender: '男', groupId: 'g1', post: '' }]
  const r = computeAlloc({ ...base, mode: 'nongender', subMode: 'even', members, areas: mkAreas([['教室','室内',2,'扫地、拖地']]) })
  const withJobs = applyAreaJobs(r)
  const jobs = withJobs.map(x => x.job)
  check('预设岗位优先', jobs.includes('卫生委员'))
  check('无预设自动填充', jobs.some(x => x === '扫地' || x === '拖地'))
}
{
  // 区域无岗位分工：全部为空
  const r = computeAlloc({ ...base, mode: 'nongender', subMode: 'even', members: mkMembers(M(2, 0)), areas: mkAreas([['操场','室外',2]]) })
  const withJobs = applyAreaJobs(r)
  check('无岗位分工全空', withJobs.every(x => x.job === ''))
}

console.log('== 轮次序列（buildRound：值日不落日历，纯轮次推进） ==')
{
  const groups = [
    { id: 'g1', no: '1', name: '第一组', order: 1, gender: '', remark: '' },
    { id: 'g2', no: '2', name: '第二组', order: 2, gender: '', remark: '' },
    { id: 'g3', no: '3', name: '第三组', order: 3, gender: '', remark: '' }
  ]
  const mk = function(roundNo) {
    return round.buildRound(groups, roundNo, function(roundIndex, g1, g2) {
      const g = g1 || g2
      return [{ idNumber: 'X', name: g.id, gender: '男', post: '', areaId: '', areaName: '', category: '未分配', groupId: g.id }]
    })
  }
  const r1 = mk(1)
  const r2 = mk(2)
  const r3 = mk(4)
  check('第1轮：第一组', r1 !== null && r1.groupId === 'g1' && r1.roundNo === 1)
  check('第2轮：第二组', r2 !== null && r2.groupId === 'g2' && r2.roundNo === 2)
  check('第4轮：循环回第一组', r3 !== null && r3.groupId === 'g1' && r3.roundNo === 4)
  check('轮次不包含任何日期字段', r1.date === undefined && r1.weekday === undefined && r1.weekNo === undefined && r1.startDate === undefined)
  check('成员分配传入轮次序号', mk(2).assignments[0].name === 'g2')
  check('无小组返回 null', round.buildRound([], 1, function() { return [] }) === null)
  check('非法轮次返回 null', round.buildRound(groups, 0, function() { return [] }) === null)
}

console.log('== 模式1 双序列轮次（男组/女组分别轮换，每轮两小组同时值日） ==')
{
  const male = [
    { id: 'm1', no: '1', name: '男生一组', order: 1, gender: '男', remark: '' },
    { id: 'm2', no: '2', name: '男生二组', order: 2, gender: '男', remark: '' }
  ]
  const female = [
    { id: 'f1', no: '3', name: '女生一组', order: 3, gender: '女', remark: '' },
    { id: 'f2', no: '4', name: '女生二组', order: 4, gender: '女', remark: '' }
  ]
  const all = male.concat(female)
  const mk = function(roundNo) {
    return round.buildRound(all, roundNo, function(roundIndex, g1, g2) {
      return [{ idNumber: 'X', name: (g1 ? g1.id : '-') + '+' + (g2 ? g2.id : '-'), gender: '男', post: '', areaId: '', areaName: '', category: '未分配', groupId: (g1 || g2).id }]
    }, { male: male, female: female })
  }
  const r1 = mk(1)
  const r2 = mk(2)
  const r3 = mk(3)
  check('第1轮：男1+女1', r1 !== null && r1.groupId === 'm1' && r1.group2Id === 'f1')
  check('第2轮：男2+女2', r2 !== null && r2.groupId === 'm2' && r2.group2Id === 'f2')
  check('第3轮：男1+女1（循环）', r3 !== null && r3.groupId === 'm1' && r3.group2Id === 'f1')
  check('双序列每轮两组同时值日', r1.group2Id !== undefined && r2.group2Id !== undefined)
  check('成员分配含两组', r1.assignments[0].name === 'm1+f1')
}

console.log('\n结果: ' + pass + ' 通过, ' + fail + ' 失败')
fs.unlinkSync(outfile)
fs.unlinkSync(outfileTpl)
fs.unlinkSync(outfileRound)
process.exit(fail > 0 ? 1 : 0)
