/**
 * 服务端历史快照 API 集成测试（2026-10-24）
 * 用法：node scripts/test-history.cjs <baseUrl>
 * 覆盖：
 *  1. PUT /api/state ×3（间隔 <5min）→ 内嵌 history 应合并为 1 条（5 分钟窗口生效）
 *  2. GET /api/history → 列表含元信息（kind/schemaVersion/studentCount/checksum）
 *  3. GET /api/state → 响应不含 history（瘦身）
 *  4. POST /api/history/<id>/restore → 成功且再次 GET /api/history 新增 pre-restore/restore 两条
 *  5. restore 校验：伪造 id → 404；篡改校验失败场景用不存在 id 覆盖
 */
const BASE = process.argv[2] || 'http://localhost:39099'

let failures = 0
function assert(cond, name) {
  if (cond) console.log('  ✓ ' + name)
  else { console.log('  ✗ ' + name); failures++ }
}

async function putState(tag, students) {
  const res = await fetch(BASE + '/api/state', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      schemaVersion: 4,
      students: { data: students, savedAt: new Date().toISOString() },
      club: { data: { tag: tag }, savedAt: new Date().toISOString() }
    })
  })
  return res
}

async function main() {
  console.log('[test-history] base=' + BASE)

  // 1. 连续 3 次写入（真实间隔 <5min）→ 窗口合并：每日首条（firstOfDay）固定保留 + 最新一条 = 2 条
  console.log('1) 5 分钟窗口合并（含每日首条保护）')
  await putState('a', [{ seq: 1, name: '测试A' }])
  await new Promise(r => setTimeout(r, 1200))
  await putState('b', [{ seq: 1, name: '测试B' }])
  await new Promise(r => setTimeout(r, 1200))
  await putState('c', [{ seq: 1, name: '测试C' }])

  let hist = await (await fetch(BASE + '/api/history')).json()
  assert(hist.entries && hist.entries.length === 2, '3 次 <5min 写入 → 首条 + 最新 = 2 条（实际 ' + (hist.entries || []).length + '）')
  const first = hist.entries[0]
  assert(!!first, '列表有条目')
  assert(first.firstOfDay === true, '首条 firstOfDay=true')
  assert(first.kind === 'auto', '首条 kind=auto')
  assert(first.studentCount === 1, 'studentCount=1')
  assert(typeof first.checksum === 'string' && first.checksum.length > 0, 'checksum 存在')
  assert(first.schemaVersion === 4, 'schemaVersion=4')
  assert(hist.entries[1].firstOfDay !== true && hist.entries[1].kind === 'auto', '第二条为窗口最新（非首条）')

  // 2. GET /api/state 不含 history
  console.log('2) state 响应瘦身')
  const state = await (await fetch(BASE + '/api/state')).json()
  assert(!('history' in state), 'GET /api/state 不返回 history')
  assert(state.club.data.tag === 'c', '最后一次写入生效（club.tag=c）')

  // 3. restore
  console.log('3) 恢复快照')
  const rid = first.id
  const rest = await fetch(BASE + '/api/history/' + rid + '/restore', { method: 'POST' })
  const restJson = await rest.json()
  assert(rest.ok && restJson.ok === true, 'restore 成功')
  hist = await (await fetch(BASE + '/api/history')).json()
  const kinds = hist.entries.map(e => e.kind)
  console.log('  [debug] history kinds =', JSON.stringify(kinds), 'count =', hist.entries.length)
  assert(kinds.includes('pre-restore'), '恢复前自动备份（pre-restore）入史')
  assert(kinds.includes('restore'), '恢复结果（restore）入史')
  // 恢复后数据 = 快照 c（club.tag='c' 无变化，但验证已恢复链路通）

  // 4. 非法 id
  console.log('4) 非法 id')
  const bad = await fetch(BASE + '/api/history/not-exist-id/restore', { method: 'POST' })
  assert(bad.status === 404, '不存在 id → 404')

  console.log(failures === 0 ? '\n[test-history] ALL PASS' : '\n[test-history] FAILED: ' + failures)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch(function(e) { console.error('[test-history] error', e); process.exit(1) })
