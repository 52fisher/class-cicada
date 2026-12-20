#!/usr/bin/env node
/**
 * 确保 node_modules/electron/dist 里有可用的 Electron 运行时。
 *
 * 背景：electron 44 起去掉了 postinstall 钩子，二进制改为「首次 require/运行时」懒下载。
 * 因此 `npm ci` 之后 dist 目录并不存在，而 package.json 的 build.electronDist
 * 指向 ./node_modules/electron/dist，electron-builder 会直接报
 *   "The specified electronDist does not exist"
 * 本地打包（scripts/pack.cmd）与 GitHub Actions 都先跑一遍本脚本再打包。
 *
 * 用法：node scripts/ensure-electron.mjs
 * 国内网络默认走 npmmirror 镜像；CI 走官方源（GitHub 自家域名最快）。
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const electronDir = path.join(root, 'node_modules', 'electron')
const distDir = path.join(electronDir, 'dist')

const die = (msg) => {
  console.error(`✗ ${msg}`)
  process.exit(1)
}

if (!fs.existsSync(path.join(electronDir, 'package.json'))) {
  die('没找到 node_modules/electron，请先 npm install / npm ci')
}
const { version } = JSON.parse(fs.readFileSync(path.join(electronDir, 'package.json'), 'utf8'))

const platform = process.env.ELECTRON_INSTALL_PLATFORM || process.platform
const exeByPlatform = { win32: 'electron.exe', darwin: path.join('Electron.app', 'Contents', 'MacOS', 'Electron') }
const exe = exeByPlatform[platform] || 'electron'

function installed() {
  const exePath = path.join(distDir, exe)
  if (!fs.existsSync(exePath)) return false
  try {
    const distVersion = fs.readFileSync(path.join(distDir, 'version'), 'utf8').replace(/^v/, '').trim()
    return distVersion === version
  } catch {
    return false
  }
}

if (installed()) {
  console.log(`✓ Electron ${version} 运行时已就绪：${path.relative(root, distDir)}`)
  process.exit(0)
}

// 国内网络：默认改用 npmmirror 镜像；CI 上 GitHub 直连更快，保持官方源
const env = { ...process.env }
if (!env.ELECTRON_MIRROR && !env.CI) {
  env.ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
}

console.log(`· 下载 Electron ${version} 运行时（镜像：${env.ELECTRON_MIRROR || '官方源'}）…`)
const r = spawnSync(process.execPath, [path.join(electronDir, 'install.js')], {
  cwd: electronDir,
  stdio: 'inherit',
  env,
})

if (r.status !== 0) {
  die(
    `Electron 运行时下载失败（install.js 退出码 ${r.status}）。可手动下载 electron-v${version}-${platform}-${process.arch}.zip 放到缓存目录，或设置 ELECTRON_MIRROR 后重试。`
  )
}
if (!installed()) die(`下载结束但 ${distDir} 仍不可用，请删除 node_modules/electron 后重新安装`)

console.log(`✓ Electron ${version} 运行时已就绪：${path.relative(root, distDir)}`)
