/**
 * 从 src/shared/utils/appVersion.ts 的 CHANGELOG 生成本次发布的 Release 说明（Markdown）。
 *
 * 用法：
 *   node scripts/release-notes.mjs                # 取 package.json 的版本
 *   node scripts/release-notes.mjs 1.10.0         # 指定版本
 *   node scripts/release-notes.mjs --out notes.md  # 写入文件（GitHub Actions 用）
 *
 * 只做只读解析，不修改任何文件；找不到对应版本时以非 0 退出，避免发一个空说明的 Release。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PKG = path.join(ROOT, 'package.json')
const SRC = path.join(ROOT, 'src', 'shared', 'utils', 'appVersion.ts')

const argv = process.argv.slice(2)
let outFile = ''
const positional = []
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--out' || argv[i] === '-o') {
    outFile = argv[++i] || ''
  } else {
    positional.push(argv[i])
  }
}

const pkg = JSON.parse(fs.readFileSync(PKG, 'utf8'))
const version = (positional[0] || pkg.version || '').replace(/^v/, '')
if (!version) {
  console.error('[release-notes] 没有版本号')
  process.exit(1)
}

const text = fs.readFileSync(SRC, 'utf8')
const entryRe = /version:\s*'([^']+)'\s*,\s*date:\s*'([^']+)'\s*,\s*notes:\s*\[([\s\S]*?)\]/g

let hit = null
let m
while ((m = entryRe.exec(text))) {
  if (m[1] === version) {
    hit = { version: m[1], date: m[2], body: m[3] }
    break
  }
}
if (!hit) {
  console.error('[release-notes] CHANGELOG 里找不到版本 ' + version)
  process.exit(1)
}

const notes = []
const strRe = /'((?:[^'\\]|\\.)*)'/g
let s
while ((s = strRe.exec(hit.body))) {
  const raw = s[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\')
  if (raw.trim()) notes.push(raw.trim())
}
if (notes.length === 0) {
  console.error('[release-notes] 版本 ' + version + ' 的 notes 为空')
  process.exit(1)
}

const lines = []
lines.push('## 班知了 v' + version + '（' + hit.date + '）')
lines.push('')
lines.push('> 数据只存在你自己的电脑上；升级前请先在「导入备份/导出备份」里导出一份 zip，换机或回滚都用得上。')
lines.push('')
for (const n of notes) lines.push('- ' + n)
lines.push('')
lines.push('### 下载哪个')
lines.push('')
lines.push('> GitHub 的 Release 资产名只保留英文数字，所以这里用 `ClassCicada-` 前缀；中文名只出现在你本机打包出来的文件上。')
lines.push('')
lines.push('| 文件 | 适用 |')
lines.push('| --- | --- |')
lines.push('| `ClassCicada-' + version + '-portable.exe` | Windows 10/11 便携版，双击即用，不安装、不写注册表 |')
lines.push('| `ClassCicada-' + version + '-setup.exe` | Windows 安装版，带开始菜单 / 桌面快捷方式 / 卸载 |')
lines.push('| `ClassCicada-' + version + '-android.apk` | Android 7.0+（未配置签名时文件名带 `-android-debug.apk`，属正常，可直接安装测试） |')
lines.push('| `ClassCicada-' + version + '-kylin-linux-x64.zip` | 银河麒麟 / 统信等 Linux x86_64，解压后双击 `启动.sh`，无需装 Node |')
lines.push('| `ClassCicada-' + version + '-web.zip` | 纯静态站点，解压丢给 Nginx / IIS / NAS 即可 |')
lines.push('')
lines.push('### 升级说明')
lines.push('')
lines.push('- 桌面版：直接下载新版覆盖旧 exe 即可，数据在用户目录，不受影响。')
lines.push('- 安卓版：覆盖安装即可（签名一致时才会保留数据；换签名需先导出备份再卸载重装）。')
lines.push('- 麒麟版：解压覆盖旧目录，`data/` 目录不要删。')
lines.push('- 数据结构版本为 v' + readSchemaVersion() + '，旧数据可直接打开；更高版本的数据会被拒绝加载，避免误处理。')

const out = lines.join('\n') + '\n'
if (outFile) {
  fs.writeFileSync(path.resolve(process.cwd(), outFile), out, 'utf8')
  console.log('[release-notes] 已写入 ' + outFile + '（v' + version + '，' + notes.length + ' 条）')
} else {
  process.stdout.write(out)
}

/** 读取 DATA_SCHEMA_VERSION（只用于说明文字，读不到就退回 4） */
function readSchemaVersion() {
  try {
    const t = fs.readFileSync(path.join(ROOT, 'src', 'shared', 'types', 'constant.ts'), 'utf8')
    const mm = t.match(/DATA_SCHEMA_VERSION\s*=\s*(\d+)/)
    if (mm) return mm[1]
  } catch { /* ignore */ }
  return '4'
}
