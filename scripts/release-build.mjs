#!/usr/bin/env node
/**
 * 班知了 —— 一键打包脚本（EXE + Docker 镜像）
 *
 * 用法（在项目根目录执行）：
 *   node scripts/release-build.mjs                 全量打包（EXE 三件套 + Docker tar）
 *   node scripts/release-build.mjs --exe-only      只打包 EXE（便携版 + 安装版 + 绿色版 zip）
 *   node scripts/release-build.mjs --docker-only   只构建并导出 Docker 镜像 tar
 *   node scripts/release-build.mjs --check         只检查环境，不打包
 *
 * 说明：
 *   - 版本号自动读取 package.json，产物自动命名到 release\ 目录；
 *   - EXE 打包使用 build-tools\ 下的离线工具链（不联网）；
 *   - 打包前检测正在运行的旧版程序，若占用文件会提示先关闭；
 *   - Docker 构建失败时自动尝试修复 builder（desktop-linux）后重试一次；
 *   - 全程日志同时输出到控制台与 release\打包日志-<时间戳>.txt。
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const releaseDir = path.join(root, 'release')
const buildTools = path.join(root, 'build-tools')

const args = process.argv.slice(2)
const mode = args.includes('--exe-only') ? 'exe'
  : args.includes('--docker-only') ? 'docker'
  : args.includes('--check') ? 'check'
  : 'all'

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const version = pkg.version

const APP_NAME = '班知了'
const IMAGE_NAME = 'class-cicada:latest'

const exePortable = `${APP_NAME}-${version}-便携版.exe`
const exeInstaller = `${APP_NAME}-${version}-安装版.exe`
const exeZip = `${APP_NAME}-${version}-绿色版.zip`
const dockerTar = `${APP_NAME}-docker-${version}.tar`

/* ---------------- 日志（控制台 + 文件） ---------------- */
const logLines = []
function ts() {
  const d = new Date()
  const p = (n, w = 2) => String(n).padStart(w, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
function log(msg) {
  const line = `[${ts()}] ${msg}`
  console.log(line)
  logLines.push(line)
}
function fail(msg) {
  const line = `[${ts()}] [错误] ${msg}`
  console.error(line)
  logLines.push(line)
  process.exitCode = 1
}

/* ---------------- 命令执行 ---------------- */
// shell:true 时只传一条命令字符串：Node 24 起「shell + 参数数组」会触发
// DEP0190（参数不转义、拼进命令行有注入风险），这里自己按需要加引号。
function quoteArg(arg) {
  const s = String(arg)
  if (!/[\s"]/.test(s)) return s
  if (s.includes('"')) throw new Error(`参数含双引号，无法安全拼进命令行：${s}`)
  return `"${s}"`
}
function run(cmd, cmdArgs, opts = {}) {
  log(`$ ${cmd} ${cmdArgs.join(' ')}`)
  const commandLine = [cmd, ...cmdArgs].map(quoteArg).join(' ')
  const res = spawnSync(commandLine, {
    cwd: opts.cwd || root,
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, ...(opts.env || {}) },
  })
  if (res.status !== 0) {
    fail(`命令失败（退出码 ${res.status}）：${cmd} ${cmdArgs.join(' ')}`)
    return false
  }
  return true
}

function sizeMB(filePath) {
  try {
    return `${(fs.statSync(filePath).size / 1024 / 1024).toFixed(1)} MB`
  } catch {
    return '不存在'
  }
}

/* ---------------- 环境检查 ---------------- */
function checkEnv() {
  log(`版本：${APP_NAME} v${version}（package.json）`)
  log('1/5 检查 Node.js……')
  const node = spawnSync('node', ['--version'], { encoding: 'utf8' })
  if (node.status !== 0) { fail('未找到 Node.js，请先安装 Node.js 20+'); return false }
  log(`   Node.js ${node.stdout.trim()}`)

  log('2/5 检查依赖与 Electron 离线包……')
  if (!fs.existsSync(path.join(root, 'node_modules'))) { fail('未安装依赖，请先执行 npm install'); return false }
  if (!fs.existsSync(path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'))) { fail('缺少 Electron 离线发行包（node_modules/electron/dist）'); return false }
  log('   依赖与 Electron 就绪')

  log('3/5 检查离线打包工具链（build-tools）……')
  const nsis = fs.existsSync(path.join(buildTools, 'nsis'))
  const sevenZip = fs.existsSync(path.join(buildTools, '7zip', 'bin', '7za.exe'))
  const sign = fs.existsSync(path.join(buildTools, 'winCodeSign', 'windows-10', 'x64', 'signtool.exe'))
  if (!nsis) { fail('缺少离线 NSIS 工具链（build-tools/nsis），无法打 EXE'); return false }
  if (!sevenZip) { fail('缺少 7-Zip 工具（build-tools/7zip/bin/7za.exe），无法生成绿色版 zip'); return false }
  log(`   NSIS=${nsis ? 'OK' : 'MISSING'}  7zip=${sevenZip ? 'OK' : 'MISSING'}  signtool=${sign ? 'OK' : 'MISSING'}`)

  log('4/5 检查 Docker……')
  const docker = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8' })
  if (docker.status === 0 && docker.stdout.trim()) {
    log(`   Docker ${docker.stdout.trim()}`)
  } else {
    log('   未检测到可用的 Docker 引擎（本次将跳过 Docker 打包）')
  }

  log('5/5 检查正在运行的旧版程序……')
  const task = spawnSync('tasklist', [], { encoding: 'utf8' })
  const running = ((task.stdout || '') + (task.stderr || '')).split(/\r?\n/)
    .filter((l) => /班知了\.exe|electron\.exe/i.test(l))
  if (running.length > 0) {
    fail('检测到旧版程序正在运行，请先关闭再打包（否则文件被占用会失败）')
    log('   相关进程：' + running.join(' | '))
    return false
  }
  log('   无旧版程序运行')
  return true
}

/* ---------------- 清理旧产物目录 ---------------- */
function cleanWinUnpacked() {
  const target = path.join(releaseDir, 'win-unpacked')
  if (!fs.existsSync(target)) return true
  log('清理旧 win-unpacked 目录……')
  try {
    fs.rmSync(target, { recursive: true, force: true })
    return true
  } catch {
    fail('无法删除 release\\win-unpacked（可能被程序或杀毒软件占用），请关闭占用后重试')
    return false
  }
}

/* ---------------- EXE 打包 ---------------- */
function packExe() {
  log('开始 EXE 打包（npm run build + electron-builder --win，离线工具链）……')
  if (!run('npm', ['run', 'build'])) return false
  const env = {
    ELECTRON_BUILDER_NSIS_DIR: path.join(buildTools, 'nsis'),
    ELECTRON_BUILDER_NSIS_RESOURCES_DIR: path.join(buildTools, 'nsis-resources'),
    SIGNTOOL_PATH: path.join(buildTools, 'winCodeSign', 'windows-10', 'x64', 'signtool.exe'),
    ELECTRON_BUILDER_RCEDIT_PATH: path.join(buildTools, 'winCodeSign'),
    ELECTRON_BUILDER_WINDOWS_KITS_PATH: path.join(buildTools, 'winCodeSign'),
    ELECTRON_BUILDER_7ZIP_PATH: path.join(buildTools, '7zip', 'bin', '7za.exe'),
  }
  if (!run('npx', ['electron-builder', '--win'], { env })) return false
  return true
}

/* ---------------- 绿色版 zip ---------------- */
function packZip() {
  const winUnpacked = path.join(releaseDir, 'win-unpacked')
  if (!fs.existsSync(winUnpacked)) { fail('win-unpacked 不存在，无法生成绿色版 zip'); return false }
  const zipPath = path.join(releaseDir, exeZip)
  log(`生成绿色版 zip：${exeZip}`)
  const sevenZip = path.join(buildTools, '7zip', 'bin', '7za.exe')
  if (!run(sevenZip, ['a', '-tzip', '-mx=5', zipPath, path.join(winUnpacked, '*')])) return false
  return true
}

/* ---------------- Docker ---------------- */
function dockerAvailable() {
  const res = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8' })
  return res.status === 0 && Boolean(res.stdout.trim())
}

function dockerImageExists(tag) {
  const res = spawnSync('docker', ['image', 'inspect', tag], { encoding: 'utf8' })
  return res.status === 0
}

/**
 * 构建上下文体检：这些目录动辄几百 MB，一旦没被 .dockerignore 排除，
 * buildx 会先把它整个传给 daemon，慢且容易在中途被掐断
 * （典型报错 "error from sender: context canceled"）。
 */
const HEAVY_DIRS = ['node_modules', 'dist', 'release', 'build-out', 'build-tools', 'android', 'docs', 'test', 'reference']
function checkDockerContext() {
  let ignore = ''
  try { ignore = fs.readFileSync(path.join(root, '.dockerignore'), 'utf8') } catch { ignore = '' }
  const rules = ignore.split(/\r?\n/).map(function(s) { return s.trim() }).filter(function(s) { return s && !s.startsWith('#') })
  const leaked = HEAVY_DIRS.filter(function(dir) {
    if (!fs.existsSync(path.join(root, dir))) return false
    return !rules.some(function(r) { return r === dir || r === dir + '/*' || r === dir + '/' })
  })
  if (leaked.length === 0) return
  log(`[警告] 这些大目录没有被 .dockerignore 排除，会显著拖慢构建：${leaked.join('、')}`)
}

function dockerBuild() {
  checkDockerContext()
  log(`构建 Docker 镜像：${IMAGE_NAME}`)
  // --load：当前 builder 若是 docker-container 驱动，不加会把镜像留在构建缓存里，docker save 就找不到
  if (!run('docker', ['build', '--load', '-t', IMAGE_NAME, '.'])) {
    // 不再去 create 名为 desktop-linux 的 builder（Docker Desktop 里它是内置 context，
    // 创建必然报 "already exists as context builder"），失败就换 default builder 再试一次
    log('首次构建失败，改用 default builder 重试一次……')
    if (!run('docker', ['buildx', 'build', '--load', '--builder', 'default', '-t', IMAGE_NAME, '.'])) {
      if (dockerImageExists(IMAGE_NAME)) {
        log('[提示] 本次构建失败，但本地已存在同名镜像，继续导出上一次的镜像')
      } else {
        return false
      }
    }
  }
  if (!dockerImageExists(IMAGE_NAME)) {
    fail(`构建结束但本地没有镜像 ${IMAGE_NAME}，无法导出 tar`)
    return false
  }
  const tarPath = path.join(releaseDir, dockerTar)
  log(`导出镜像 tar：${dockerTar}`)
  return run('docker', ['save', '-o', tarPath, IMAGE_NAME])
}

/* ---------------- 主流程 ---------------- */
async function main() {
  log('='.repeat(64))
  log(`${APP_NAME} 一键打包 v${version}（模式：${mode}）`)
  log('='.repeat(64))

  if (mode === 'check') {
    checkEnv()
    return
  }

  const envOk = checkEnv()
  if (!envOk) return
  const needDocker = mode === 'all' || mode === 'docker'
  if (needDocker && !dockerAvailable()) {
    if (mode === 'docker') { fail('Docker 不可用，无法执行 --docker-only'); return }
    log('[提示] Docker 不可用，本次仅打包 EXE')
  }

  let built = []
  if (mode === 'exe' || mode === 'all') {
    if (!cleanWinUnpacked()) return
    if (!packExe()) return
    if (!packZip()) return
    built = [exePortable, exeInstaller, exeZip]
  }
  if (needDocker && dockerAvailable()) {
    if (!dockerBuild()) return
    built = built.concat([dockerTar])
  }

  log('')
  log('产物清单（release\\ 目录）：')
  for (const f of built) {
    const p = path.join(releaseDir, f)
    log(`  ${f.padEnd(48)} ${sizeMB(p)}`)
  }
  log('全部完成。')
}

try {
  await main()
} catch (err) {
  fail(err.message || String(err))
}

/* 落盘日志 */
try {
  if (logLines.length > 0) {
    const stamp = ts().replace(/[-:]/g, '').replace(' ', '-')
    const logFile = path.join(releaseDir, `打包日志-${stamp}.txt`)
    fs.writeFileSync(logFile, logLines.join('\r\n') + '\r\n', 'utf8')
    console.log(`[日志] ${logFile}`)
  }
} catch { /* 日志写入失败不影响结果 */ }

if (process.exitCode) {
  console.error('打包未完成，请根据上方错误信息处理。')
  process.exit(process.exitCode)
}
