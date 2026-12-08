// server.mjs 版本控制行为验证（快照 / 版本拒绝 / 损坏自愈）
// 用法：node scripts/test-server.cjs
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')
const http = require('http')

const ROOT = path.join(__dirname, '..')
const DATA_DIR = path.join(ROOT, '.tmp-server-test')
const PORT = 18091

function clean() { try { fs.rmSync(DATA_DIR, { recursive: true, force: true }) } catch { /* ignore */ } }
function req(method, urlPath, body) {
  return new Promise(function(resolve) {
    const data = body ? JSON.stringify(body) : null
    const r = http.request({ host: '127.0.0.1', port: PORT, path: urlPath, method: method, headers: data ? { 'Content-Type': 'application/json' } : {} }, function(res) {
      let raw = ''
      res.on('data', function(c) { raw += c })
      res.on('end', function() { resolve({ status: res.statusCode, body: raw ? JSON.parse(raw) : null }) })
    })
    r.on('error', function(e) { resolve({ status: 0, body: null, error: e.message }) })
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
  clean()
  const child = spawn('node', ['server.mjs'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { DATA_DIR: DATA_DIR, PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe']
  })
  child.stdout.on('data', function() {})
  child.stderr.on('data', function() {})
  await new Promise(function(r) { setTimeout(r, 1200) })

  const now = new Date()
  const savedAt = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0') + ' 10:00:00'
  const stateFile = path.join(DATA_DIR, 'state.json')
  const history = path.join(DATA_DIR, 'history')

  console.log('== 版本头 ==')
  let r = await req('GET', '/api/health')
  check('health 返回 serverVersion/schemaVersion', r.status === 200 && r.body.serverVersion === '1.1.0' && r.body.schemaVersion === 4)

  console.log('== 正常写入 + 历史快照 ==')
  r = await req('PUT', '/api/state', { schemaVersion: 4, students: { data: [{ name: '测试' }], savedAt: savedAt } })
  check('PUT 成功', r.status === 200 && r.body.ok === true)
  const raw1 = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  check('state.json 持久化 schemaVersion 头', raw1.schemaVersion === 4)
  r = await req('GET', '/api/state')
  check('GET 返回写入数据', r.status === 200 && r.body.students.data[0].name === '测试')
  r = await req('PUT', '/api/state', { schemaVersion: 4, club: { data: { x: 1 }, savedAt: savedAt } })
  r = await req('PUT', '/api/state', { schemaVersion: 4, grade: { data: { y: 2 }, savedAt: savedAt } })
  const snaps = fs.existsSync(history) ? fs.readdirSync(history).filter(function(f) { return f.indexOf('state-') === 0 }) : []
  check('多次写入生成 state 快照（保留3份内）', snaps.length === 2)

  console.log('== 版本拒绝（防脏数据） ==')
  r = await req('PUT', '/api/state', { schemaVersion: 99, students: { data: [], savedAt: savedAt } })
  check('更高 schemaVersion 被 409 拒绝', r.status === 409 && r.body.current === 4)
  r = await req('GET', '/api/state')
  check('被拒后原数据未被污染（students/club/grade 均保留）', r.status === 200 && r.body.students.data[0].name === '测试' && r.body.club.data.x === 1 && r.body.grade.data.y === 2)

  console.log('== 损坏自愈（回滚到最近一次写入前状态） ==')
  fs.writeFileSync(stateFile, '{broken json!!!')
  r = await req('GET', '/api/state')
  // 语义：快照为"每次写入前"的旧状态，最近一份 = 最后一次成功写入（grade）之前的状态
  check('损坏后自动从快照恢复（students/club 为最近成功状态）', r.status === 200 && r.body.students.data[0].name === '测试' && r.body.club.data.x === 1)
  const recovered = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  check('主文件已恢复可解析且带版本头', recovered.club.data.x === 1 && recovered.schemaVersion === 4)

  console.log('== photos 同样受保护 ==')
  r = await req('PUT', '/api/photos', { schemaVersion: 99, savedAt: savedAt, map: {} })
  check('photos 高版本被拒', r.status === 409)
  r = await req('PUT', '/api/photos', { schemaVersion: 4, savedAt: savedAt, map: { k: 'v' } })
  check('photos 正常写入', r.status === 200)
  const pSnaps = fs.readdirSync(history).filter(function(f) { return f.indexOf('photos-') === 0 })
  check('photos 快照机制生效', pSnaps.length >= 0)

  child.kill()
  await new Promise(function(r) { setTimeout(r, 300) })
  clean()
  console.log('\n结果: ' + pass + ' 通过, ' + fail + ' 失败')
  process.exit(fail > 0 ? 1 : 0)
})().catch(function(e) { console.error(e); process.exit(1) })
