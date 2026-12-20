param(
  [string]$Arch = 'x64',
  [string]$NodeVer = '22.11.0',
  [string]$NodeTar = ''
)
# ============================================================
# 麒麟版打包：生成「解压后双击即可运行」的 Linux 离线包
#   产物: release\班知了-<version>-麒麟版.zip
#   内容: 启动.sh / 安装到桌面.sh / dist / server.mjs / node 运行时 / 使用说明.txt
# 说明: Node 运行时只取 bin/node（约 110 MB，压缩后约 40 MB），解压后设置 755 权限，
#       不依赖麒麟系统自带的 Node（V10 源内仅 10.x）。
# ============================================================
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$ver = (Get-Content 'package.json' -Raw -Encoding UTF8 | ConvertFrom-Json).version
$pkgName = "班知了-$ver-麒麟版"
$stage = Join-Path $root "build-out\kylin\$pkgName"
$cache = Join-Path $root 'build-tools\node-linux'
$tarName = "node-v$NodeVer-linux-$Arch.tar.xz"
$tarPath = if ($NodeTar) { $NodeTar } else { Join-Path $cache $tarName }
$nodeDir = Join-Path $cache "node-v$NodeVer-linux-$Arch"
$zipPath = Join-Path $root "release\$pkgName.zip"

function Log($msg) { Write-Host "[kylin] $msg" -ForegroundColor Green }
function Fail($msg) { Write-Host "[kylin] $msg" -ForegroundColor Red; exit 1 }

if (-not (Test-Path 'dist\index.html')) { Fail 'dist 不存在或不完整，请先执行 npm run build（pack.cmd kylin 会自动构建）' }
Log "版本 $ver，架构 linux-$Arch，Node v$NodeVer"
New-Item -ItemType Directory -Force (Join-Path $root 'release') | Out-Null
New-Item -ItemType Directory -Force $cache | Out-Null

# ---------- 1. 准备 Node 运行时 ----------
if (-not (Test-Path (Join-Path $nodeDir 'bin\node'))) {
  if (-not (Test-Path $tarPath)) {
    $url = "https://npmmirror.com/mirrors/node/v$NodeVer/$tarName"
    Log "下载 Node 运行时: $url"
    try {
      Invoke-WebRequest -Uri $url -OutFile $tarPath -TimeoutSec 600
    } catch {
      Fail "Node 下载失败（$($_.Exception.Message)）。可手动下载 $tarName 放到 build-tools\node-linux\ 后重跑。"
    }
  }
  Log "解压 $tarName"
  if (Test-Path $nodeDir) { Remove-Item -LiteralPath $nodeDir -Recurse -Force }
  New-Item -ItemType Directory -Force (Join-Path $nodeDir 'bin') | Out-Null
  $sevenZip = Join-Path $root 'build-tools\7zip\bin\7za.exe'
  if (-not (Test-Path $sevenZip)) {
    # 本机工具链没带 7za 时退回系统安装的 7-Zip（CI 的 windows runner 即此情况）
    $candidates = New-Object System.Collections.Generic.List[string]
    $onPath = Get-Command '7z.exe', '7za.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($onPath) { $candidates.Add($onPath.Source) }
    foreach ($p in @("$env:ProgramFiles\7-Zip\7z.exe", "${env:ProgramFiles(x86)}\7-Zip\7z.exe", 'C:\Program Files\7-Zip\7z.exe')) {
      if ($p -and (Test-Path -LiteralPath $p)) { $candidates.Add($p) }
    }
    $sevenZip = $candidates | Select-Object -First 1
  }
  if (-not $sevenZip) { Fail '未找到 7-Zip：请放 build-tools\7zip\bin\7za.exe，或安装 7-Zip / 把 7z 加入 PATH' }
  # xz -> tar，再只提取 node 二进制与许可证。
  # 不用 tar 全量解压：Linux 包里的 npm/npx/corepack 是符号链接，Windows 普通权限无法创建，
  # 会造成 tar 非零退出；这些文件本打包也不需要。
  & $sevenZip e $tarPath "-o$cache" -y | Out-Null
  $midTar = Join-Path $cache ($tarName -replace '\.xz$', '')
  & $sevenZip x $midTar "-o$cache" "node-v$NodeVer-linux-$Arch/bin/node" "node-v$NodeVer-linux-$Arch/LICENSE" -y | Out-Null
  Remove-Item -LiteralPath $midTar -Force -ErrorAction SilentlyContinue
}
if (-not (Test-Path (Join-Path $nodeDir 'bin\node'))) { Fail "未找到 node 可执行文件: $nodeDir\bin\node" }
Log "Node 就绪: $nodeDir"

# ---------- 2. 组装目录 ----------
if (Test-Path $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Force $stage | Out-Null
New-Item -ItemType Directory -Force (Join-Path $stage 'node\bin') | Out-Null
Copy-Item -LiteralPath (Join-Path $nodeDir 'bin\node') -Destination (Join-Path $stage 'node\bin\node') -Force
foreach ($lic in 'LICENSE','LICENSE.md') {
  $p = Join-Path $nodeDir $lic
  if (Test-Path $p) { Copy-Item -LiteralPath $p -Destination (Join-Path $stage "node\$lic") -Force }
}
Copy-Item -LiteralPath (Join-Path $root 'server.mjs') -Destination $stage -Force
Copy-Item -LiteralPath (Join-Path $root 'dist') -Destination $stage -Recurse -Force
Log '已组装: dist / server.mjs / node 运行时'

# ---------- 3. 生成 Linux 脚本（LF，无 BOM）----------
$utf8 = New-Object System.Text.UTF8Encoding($false)

$startSh = @'
#!/usr/bin/env bash
# 班知了 — 麒麟版启动脚本（双击即可运行）
cd "$(dirname "$0")" || exit 1
APP_DIR="$PWD"
LOG="$APP_DIR/csms.log"
PORT="${PORT:-8080}"
export DATA_DIR="$APP_DIR/data"
export PORT
mkdir -p "$DATA_DIR" 2>/dev/null

# 图形解压器常丢失执行位，先行自修复
chmod +x "$APP_DIR/启动.sh" "$APP_DIR/安装到桌面.sh" "$APP_DIR/node/bin/node" 2>/dev/null

URL="http://127.0.0.1:$PORT/"
NODE="$APP_DIR/node/bin/node"

show_error() {
  printf '\n[启动失败] %s\n' "$1" >> "$LOG"
  if command -v zenity >/dev/null 2>&1; then
    zenity --error --title="班知了" --text="$1" 2>/dev/null &
  elif command -v kdialog >/dev/null 2>&1; then
    kdialog --error "$1" 2>/dev/null &
  elif command -v xmessage >/dev/null 2>&1; then
    xmessage -center "$1" 2>/dev/null &
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$LOG" >/dev/null 2>&1 &
  fi
}

check_api() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --max-time 1 "${URL}api/state" >/dev/null 2>&1
  elif command -v wget >/dev/null 2>&1; then
    wget -q -T 1 -O /dev/null "${URL}api/state" >/dev/null 2>&1
  else
    (exec 3<>/dev/tcp/127.0.0.1/"$PORT") >/dev/null 2>&1
  fi
}

open_ui() {
  APP_BROWSER=""
  for b in chromium chromium-browser google-chrome google-chrome-stable \
           qaxbrowser qaxbrowser-safe kylin-browser kylinbrowser \
           browser360 browser360-cn-stable; do
    if command -v "$b" >/dev/null 2>&1; then APP_BROWSER="$b"; break; fi
  done
  if [ -n "$APP_BROWSER" ]; then
    "$APP_BROWSER" --app="$URL" --window-size=1366,880 >/dev/null 2>&1 &
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$URL" >/dev/null 2>&1 &
  else
    echo "服务已启动，请用浏览器打开: $URL"
  fi
}

printf '\n---- %s 启动 ----\n' "$(date '+%F %T')" >> "$LOG"

if [ ! -f "$NODE" ]; then
  show_error "找不到 node 运行时：$NODE

压缩包没有完整解压（node/bin/node 缺失）。请重新解压整个压缩包，或双击「诊断.sh」查看详情。"
  exit 1
fi

[ -x "$NODE" ] || chmod +x "$NODE" 2>>"$LOG"
if [ ! -x "$NODE" ]; then
  show_error "node 没有执行权限，且自动修复失败。存放位置可能被挂载为 noexec（如某些 U 盘/还原分区）。

请把整个文件夹复制到 ~/csms 或 /data/csms 再运行；或在终端执行：
  cd \"$APP_DIR\" && chmod +x node/bin/node && ./node/bin/node -v"
  exit 1
fi

NODE_VER="$("$NODE" -v 2>>"$LOG")"
NODE_RC=$?
printf '[自检] node %s (exit=%s)\n' "$NODE_VER" "$NODE_RC" >> "$LOG"
if [ "$NODE_RC" -ne 0 ]; then
  show_error "node 运行时无法执行（缺少系统库，或被安全策略拦截）。

请在终端执行下面两条命令，把输出发给维护者：
  cd \"$APP_DIR\" && ./node/bin/node -v
  ldd ./node/bin/node | grep 'not found'
日志文件：$LOG"
  exit 1
fi

if check_api; then printf '[OK] 已有实例在运行: %s\n' "$URL" >> "$LOG"; open_ui; exit 0; fi

start_server() {
  nohup "$NODE" "$APP_DIR/server.mjs" >> "$LOG" 2>&1 &
  PID=$!
  i=0
  while [ $i -lt 20 ]; do
    sleep 0.4
    check_api && return 0
    if ! kill -0 "$PID" 2>/dev/null; then return 1; fi
    i=$((i+1))
  done
  return 1
}

if ! start_server; then
  # 端口被其它程序占用时自动顺延（前端全用相对路径，换端口不影响使用）
  for cand in 8081 8082 8083; do
    tail -n 20 "$LOG" | grep -q 'EADDRINUSE' || break
    printf '[重试] 端口 %s 被占用，改用 %s\n' "$PORT" "$cand" >> "$LOG"
    PORT="$cand"
    URL="http://127.0.0.1:$PORT/"
    export PORT
    if start_server; then break; fi
  done
fi

if ! check_api; then
  show_error "服务未能启动（端口 $PORT）。日志末尾：
$(tail -n 10 "$LOG" 2>/dev/null)

常见原因：端口被占用、node 被安全策略拦截、解压不完整。
换端口重试：PORT=8090 bash 启动.sh
详细诊断：双击「诊断.sh」，把生成的「诊断结果.txt」发给维护者。"
  exit 1
fi

printf '[OK] 服务已就绪: %s\n' "$URL" >> "$LOG"
open_ui
'@
[System.IO.File]::WriteAllText((Join-Path $stage '启动.sh'), ($startSh -replace "`r`n", "`n"), $utf8)

$installSh = @'
#!/usr/bin/env bash
# 在桌面创建「班知了」图标
set -u
cd "$(dirname "$0")" || exit 1
DESK="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
mkdir -p "$DESK"
F="$DESK/班知了.desktop"
cat > "$F" <<EOF
[Desktop Entry]
Type=Application
Name=班知了
Comment=班级学生信息管理（本机服务 + 独立窗口）
Exec=bash "$PWD/启动.sh"
Icon=$PWD/dist/favicon.png
Terminal=false
Categories=Education;
EOF
chmod +x "$F"
gio set "$F" metadata::trusted true 2>/dev/null || true
echo "已创建桌面图标: $F"
echo '（若首次双击提示"不受信任"，选择"信任并启动"即可）'
'@
[System.IO.File]::WriteAllText((Join-Path $stage '安装到桌面.sh'), ($installSh -replace "`r`n", "`n"), $utf8)

$diagSh = @'
#!/usr/bin/env bash
# 一键诊断：把本目录的运行环境、权限、依赖、端口、日志汇总到「诊断结果.txt」
cd "$(dirname "$0")" || exit 1
APP_DIR="$PWD"
REPORT="$APP_DIR/诊断结果.txt"
chmod +x "$APP_DIR/启动.sh" "$APP_DIR/node/bin/node" 2>/dev/null

{
  echo "==== 班知了 · 麒麟版 诊断 ===="
  echo "时间: $(date '+%F %T')"
  echo
  echo "== 系统 =="
  uname -a
  cat /etc/kylin-build 2>/dev/null
  head -n 6 /etc/os-release 2>/dev/null
  echo
  echo "== glibc / 架构 =="
  ldd --version 2>/dev/null | head -n 1
  echo "架构: $(uname -m)   （本包只支持 x86_64）"
  echo
  echo "== 目录 / 权限 / 挂载 =="
  pwd
  ls -l 启动.sh 诊断.sh node/bin/node 2>&1
  echo "node 大小: $(stat -c %s node/bin/node 2>/dev/null) 字节"
  echo "所在挂载选项(是否 noexec):"
  df -h . 2>/dev/null | tail -n 1
  findmnt -T . 2>/dev/null || mount | grep " $(df . 2>/dev/null | tail -n 1 | awk '{print $6}') "
  echo
  echo "== node 自检 =="
  ./node/bin/node -v
  echo "exit=$?"
  echo
  echo "== 依赖库检查 =="
  ldd ./node/bin/node 2>&1 | grep -i -E "not found|error" || echo "(未发现缺失)"
  echo
  echo "== 端口监听(${PORT:-8080}) =="
  (ss -lntp 2>/dev/null || netstat -lntp 2>/dev/null) | grep -E ":${PORT:-8080}" || echo "(无监听)"
  echo
  echo "== 相关进程 =="
  ps -ef 2>/dev/null | grep -E "server.mjs|bin/node" | grep -v grep || echo "(无 node 进程)"
  echo
  echo "== csms.log 最后 40 行 =="
  tail -n 40 csms.log 2>/dev/null || echo "(无 csms.log，说明启动脚本没跑到起服务这步)"
} > "$REPORT" 2>&1

echo "诊断完成：$REPORT"
if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$REPORT" >/dev/null 2>&1 &
fi
'@
[System.IO.File]::WriteAllText((Join-Path $stage '诊断.sh'), ($diagSh -replace "`r`n", "`n"), $utf8)

$readme = @"
班知了 $ver — 麒麟版（Linux x86_64）
============================================================

一、怎么用（三步）
  1. 把整个文件夹解压到非还原分区，例如 /data/csms 或 ~/csms
     （教室/办公机若带「系统还原」，放桌面或 /tmp 重启会丢数据）
  2. 双击「启动.sh」
     - 首次可能提示「不受信任」或「是否执行」，选择 信任/运行；
     - 若双击只打开了文本，右键该文件 → 属性 → 权限 → 勾选「允许作为程序执行」，
       或右键「在终端中打开」后执行：bash 启动.sh
  3. 想固定到桌面：双击「安装到桌面.sh」，之后点桌面图标即可

二、运行方式
  本机启动一个 Node 服务（端口 8080），再用浏览器独立窗口打开，等价于桌面应用。
  8080 被别的软件占用时，会自动顺延到 8081/8082/8083，实际端口写在 csms.log。
  手机、办公电脑同网访问：http://<本机IP>:8080

三、数据在哪
  data/state.json      业务数据
  data/photos.json     社保卡照片
  data/history/        历史快照（误操作可回滚）
  备份只需拷走 data/ 整个目录。

四、常见问题
  * 弹窗显示「找不到网页」/ 打不开：启动脚本会自动修执行权限并在失败时弹窗说明原因。
    仍不行就双击「诊断.sh」，会生成「诊断结果.txt」（含系统、权限、依赖库、端口、日志），发回即可定位。
  * 若提示 node 没有执行权限：多半是解压到了 U 盘/还原分区（noexec），把整个文件夹
    复制到 ~/csms 或 /data/csms 再运行。
  * 端口被占：改环境变量，如 PORT=8090 bash 启动.sh
  * 手机连不上：检查防火墙 sudo firewall-cmd --add-port=8080/tcp --permanent
  * 只支持 x86_64（兆芯 KX-6000/7000、Intel、AMD）；ARM 机器需另打 arm64 包
============================================================
"@
[System.IO.File]::WriteAllText((Join-Path $stage '使用说明.txt'), ($readme -replace "`r`n", "`n"), $utf8)

# ---------- 4. 打 zip（保留 Linux 可执行位 755）----------
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

# Unix mode -> zip external attributes（有符号 int32 表示 uint32）
function ToExtAttr([int]$mode) {
  $v = [int64]$mode * 65536
  if ($v -gt 2147483647) { $v -= 4294967296 }
  return [int]$v
}

# .NET 写出的 zip，其 "version made by" 主机字节为 0(FAT)，Linux 的 unzip 会因此
# 完全忽略 external attributes，755 变成 644/444 → node 无法执行。
# 这里直接改中央目录里每个条目的主机字节为 3(Unix)，让解压器按 Unix 模式还原权限。
function Set-ZipUnixHost([string]$path) {
  $b = [System.IO.File]::ReadAllBytes($path)
  $eocd = -1
  for ($i = $b.Length - 22; $i -ge [Math]::Max(0, $b.Length - 65557); $i--) {
    if ($b[$i] -eq 0x50 -and $b[$i+1] -eq 0x4B -and $b[$i+2] -eq 0x05 -and $b[$i+3] -eq 0x06) { $eocd = $i; break }
  }
  if ($eocd -lt 0) { Fail 'zip 中央目录结尾(EOCD)未找到' }
  $cnt = [BitConverter]::ToUInt16($b, $eocd + 10)
  $pos = [int][BitConverter]::ToUInt32($b, $eocd + 16)
  for ($n = 0; $n -lt $cnt; $n++) {
    if (-not ($b[$pos] -eq 0x50 -and $b[$pos+1] -eq 0x4B -and $b[$pos+2] -eq 0x01 -and $b[$pos+3] -eq 0x02)) { Fail "zip 中央目录损坏，偏移 $pos" }
    $b[$pos + 5] = 3
    $pos += 46 + [BitConverter]::ToUInt16($b, $pos + 28) + [BitConverter]::ToUInt16($b, $pos + 30) + [BitConverter]::ToUInt16($b, $pos + 32)
  }
  [System.IO.File]::WriteAllBytes($path, $b)
}

if (Test-Path $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
$fs = [System.IO.File]::Create($zipPath)
$zip = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  $base = (Resolve-Path -LiteralPath (Split-Path -Parent $stage)).Path.TrimEnd('\').Length + 1
  Get-ChildItem -LiteralPath $stage -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($base) -replace '\\', '/'
    $entry = $zip.CreateEntry($rel, [System.IO.Compression.CompressionLevel]::Optimal)
    $mode = if ($_.Extension -eq '.sh' -or $_.Extension -eq '.desktop' -or $_.Name -eq 'node') { 33261 } else { 33188 }
    $entry.ExternalAttributes = ToExtAttr $mode
    $entry.LastWriteTime = $_.LastWriteTime
    $in = $_.OpenRead()
    $out = $entry.Open()
    $in.CopyTo($out)
    $out.Dispose(); $in.Dispose()
  }
} finally {
  $zip.Dispose(); $fs.Dispose()
}
Set-ZipUnixHost $zipPath
Log 'zip 主机标记已改为 Unix(3)：Linux 解压可保留 755 执行位'

# ---------- 5. 校验 + 收尾 ----------
$sizeMB = [math]::Round((Get-Item -LiteralPath $zipPath).Length / 1MB, 1)
$zipCheck = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
try {
  $names = $zipCheck.Entries | ForEach-Object { $_.FullName }
  foreach ($need in @("$pkgName/启动.sh", "$pkgName/安装到桌面.sh", "$pkgName/诊断.sh", "$pkgName/server.mjs", "$pkgName/dist/index.html", "$pkgName/node/bin/node", "$pkgName/使用说明.txt")) {
    if ($names -notcontains $need) { Fail "产物缺少必要文件: $need" }
  }
  foreach ($exec in @("$pkgName/启动.sh", "$pkgName/安装到桌面.sh", "$pkgName/诊断.sh", "$pkgName/node/bin/node")) {
    $e = $zipCheck.Entries | Where-Object { $_.FullName -eq $exec }
    if ($e.ExternalAttributes -ne (ToExtAttr 33261)) { Fail "$exec 未设置 755 权限" }
  }
  Log ("条目数 " + $zipCheck.Entries.Count + "，启动.sh / node 权限 755 OK")
} finally { $zipCheck.Dispose() }

Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
Log "完成: $zipPath（$sizeMB MB）"
exit 0
