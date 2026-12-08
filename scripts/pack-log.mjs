/**
 * 透明转发子进程输出：控制台照常实时显示，同时原样写入日志文件。
 *
 * 用法：node scripts/pack-log.mjs <日志文件> <命令> [参数...]
 * 例：  node scripts/pack-log.mjs release\logs\android.log npx cap sync android
 *
 * 背景：安卓步骤失败时输出只在控制台一闪而过，事后无从查起；这里把每一步的
 * 完整输出落到 release\logs\*.log，失败后可按日志定位。字节原样搬运，不做编码转换。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const [logFile, ...cmdParts] = process.argv.slice(2)
if (!logFile || cmdParts.length === 0) {
  console.error('[pack-log] usage: pack-log.mjs <logfile> <command> [args...]')
  process.exit(2)
}

fs.mkdirSync(path.dirname(logFile), { recursive: true })
const out = fs.createWriteStream(logFile, { flags: 'a' })
const stamp = new Date().toLocaleString('zh-CN', { hour12: false })
out.write(`\n===== ${stamp} :: ${cmdParts.join(' ')} =====\n`)

const child = spawn(cmdParts.join(' '), { shell: true, stdio: ['inherit', 'pipe', 'pipe'] })
child.stdout.on('data', (chunk) => {
  process.stdout.write(chunk)
  out.write(chunk)
})
child.stderr.on('data', (chunk) => {
  process.stderr.write(chunk)
  out.write(chunk)
})
child.on('error', (err) => {
  out.write(`[pack-log] spawn error: ${err.message}\n`)
})
child.on('close', (code) => {
  out.write(`===== exit ${code} =====\n`)
  out.end(() => process.exit(code === null ? 1 : code))
})