// 容器端到端版本链路验证（PUT 写入/409 拒绝/快照/photos 版本头）
// 用法：node scripts/test-container.cjs <port>
const http = require('http')

const PORT = Number(process.argv[2] || 18092)

function req(method, path, body) {
  return new Promise(function(resolve) {
    const data = body ? JSON.stringify(body) : null
    const r = http.request({ host: '127.0.0.1', port: PORT, path: path, method: method, headers: data ? { 'Content-Type': 'application/json' } : {} }, function(res) {
      let raw = ''
      res.on('data', function(c) { raw += c })
      res.on('end', function() { resolve({ status: res.statusCode, body: raw ? JSON.parse(raw) : null }) })
    })
    r.on('error', function(e) { resolve({ status: 0, error: e.message }) })
    if (data) r.write(data)
    r.end()
  })
}

let pass = 0, fail = 0
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name) }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  → ' + detail : '')) }
}

;(async function() {
  console.log('== 容器 /api/state 版本链路 ==')
  let r = await req('PUT', '/api/state', { schemaVersion: 4, students: { data: [{ name: '阿不都拉' }], savedAt: '2026-10-24 10:00:00' } })
  check('PUT v4 写入成功', r.status === 200 && r.body.ok === true && r.body.schemaVersion === 4)
  r = await req('GET', '/api/state')
  check('GET 返回数据 + 版本头', r.status === 200 && r.body.schemaVersion === 4 && r.body.serverVersion === '1.1.0' && r.body.students.data[0].name === '阿不都拉')
  r = await req('PUT', '/api/state', { schemaVersion: 99, club: { data: {}, savedAt: '2026-10-24 10:00:00' } })
  check('PUT v99 被 409 拒绝', r.status === 409 && r.body.current === 4 && r.body.incoming === 99)
  r = await req('GET', '/api/state')
  check('拒绝后数据未被污染', r.status === 200 && r.body.students && r.body.students.data[0].name === '阿不都拉' && !r.body.club)

  console.log('== 容器 /api/photos 版本链路 ==')
  r = await req('PUT', '/api/photos', { schemaVersion: 4, savedAt: '2026-10-24 10:00:00', map: { k: 'v' } })
  check('PUT photos v4 成功', r.status === 200)
  r = await req('PUT', '/api/photos', { schemaVersion: 99, savedAt: '2026-10-24 10:00:00', map: {} })
  check('PUT photos v99 被拒', r.status === 409)
  r = await req('GET', '/api/photos')
  check('GET photos 版本头 + 数据保留', r.status === 200 && r.body.schemaVersion === 4 && r.body.map && r.body.map.k === 'v')

  console.log('\n结果: ' + pass + ' 通过, ' + fail + ' 失败')
  process.exit(fail > 0 ? 1 : 0)
})().catch(function(e) { console.error(e); process.exit(1) })
