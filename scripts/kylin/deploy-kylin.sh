#!/usr/bin/env bash
# ============================================================
# 班级学生信息管理系统 — 银河麒麟 V10 (x86_64 / aarch64) 部署脚本
#
# 用法（把本脚本与 server.mjs、dist/ 一起拷到麒麟机器后执行）：
#   sudo bash deploy-kylin.sh                      # 默认装到 /opt/csms，端口 8080
#   sudo bash deploy-kylin.sh /data/csms 8080      # 指定安装目录（建议放非还原分区）
#   NODE_TAR=/path/node-v22.11.0-linux-x64.tar.xz sudo -E bash deploy-kylin.sh
#                                                  # 离线：用本地 Node 包，不联网下载
#
# 做四件事：
#   1. 准备 Node 运行时（系统已有 Node>=18 则直接复用）
#   2. 拷贝 server.mjs + dist/，建 data/ 目录
#   3. 注册开机自启（root 用 systemd；普通用户用 ~/.config/autostart）
#   4. 生成桌面图标 + 一键打开脚本，并自检 /api/state
# ============================================================
set -euo pipefail

INSTALL_DIR="${1:-/opt/csms}"
PORT="${2:-8080}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR="$(cd "$HERE/../.." && pwd)"
NODE_VER="${NODE_VER:-22.11.0}"
NODE_TAR="${NODE_TAR:-}"

log()  { printf '\033[1;32m[csms]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[csms]\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m[csms]\033[0m %s\n' "$*" >&2; exit 1; }

[ -f "$SRC_DIR/server.mjs" ] || die "找不到 server.mjs。请把本脚本放在项目的 scripts/kylin/ 下，或把 server.mjs、dist/ 与本脚本放在同一发布目录。"
[ -d "$SRC_DIR/dist" ] || die "找不到 dist/。请先在 Windows 侧执行 npm run build，或使用已打好的发布包。"
[ -f "$SRC_DIR/dist/index.html" ] || die "dist/index.html 缺失，构建产物不完整。"

ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64)   NODE_ARCH=x64 ;;
  aarch64|arm64)  NODE_ARCH=arm64 ;;
  loongarch64|loong64)
    die "龙芯(loongarch64)架构：Node 官方无对应二进制包。请改用麒麟源安装 nodejs（apt install nodejs），或安装后再运行 NODE_TAR 指定厂商提供的 Node 包。" ;;
  *) die "未识别的架构: $ARCH" ;;
esac
log "系统架构: $ARCH（Node 包 linux-$NODE_ARCH） 安装目录: $INSTALL_DIR 端口: $PORT"

SUDO=""
[ "$(id -u)" = 0 ] || SUDO="sudo"

# ---------- 1. Node 运行时 ----------
NODE_BIN=""
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || true)"
  if [ -n "$NODE_MAJOR" ] && [ "$NODE_MAJOR" -ge 18 ] 2>/dev/null; then
    NODE_BIN="$(command -v node)"
    log "复用系统 Node: $NODE_BIN（$(node -v)）"
  fi
fi

if [ -z "$NODE_BIN" ]; then
  mkdir -p "$INSTALL_DIR"
  NODE_DIR=""
  if [ -n "$NODE_TAR" ] && [ -f "$NODE_TAR" ]; then
    log "解压本地 Node 包: $NODE_TAR"
    tar -xf "$NODE_TAR" -C "$INSTALL_DIR"
    NODE_DIR="$(find "$INSTALL_DIR" -maxdepth 1 -type d -name "node-v*-linux-$NODE_ARCH" 2>/dev/null | head -1 || true)"
  else
    URL="https://npmmirror.com/mirrors/node/v$NODE_VER/node-v$NODE_VER-linux-$NODE_ARCH.tar.xz"
    TMP_TAR="/tmp/csms-node-$NODE_VER.tar.xz"
    log "下载 Node: $URL"
    if command -v curl >/dev/null 2>&1; then
      curl -fL --connect-timeout 20 "$URL" -o "$TMP_TAR" || die "Node 下载失败。离线环境请用 NODE_TAR=/path/node-vXX-linux-$NODE_ARCH.tar.xz 重跑。"
    elif command -v wget >/dev/null 2>&1; then
      wget -O "$TMP_TAR" "$URL" || die "Node 下载失败。离线环境请用 NODE_TAR=... 重跑。"
    else
      die "系统没有 curl/wget，且未提供 NODE_TAR。"
    fi
    tar -xf "$TMP_TAR" -C "$INSTALL_DIR"
    NODE_DIR="$(find "$INSTALL_DIR" -maxdepth 1 -type d -name "node-v*-linux-$NODE_ARCH" 2>/dev/null | head -1 || true)"
    rm -f "$TMP_TAR"
  fi
  [ -n "$NODE_DIR" ] || die "Node 解压后未找到 node-v*-linux-$NODE_ARCH 目录。"
  NODE_BIN="$NODE_DIR/bin/node"
  chmod +x "$NODE_BIN" 2>/dev/null || true
  log "Node 就绪: $("$NODE_BIN" -v)"
fi

# ---------- 2. 部署文件 ----------
mkdir -p "$INSTALL_DIR/data"
SRC_REAL="$(cd "$SRC_DIR" && pwd -P)"
DST_REAL="$(cd "$INSTALL_DIR" && pwd -P)"
if [ "$SRC_REAL" != "$DST_REAL" ]; then
  cp -f "$SRC_DIR/server.mjs" "$INSTALL_DIR/server.mjs"
  rm -rf "$INSTALL_DIR/dist"
  cp -r "$SRC_DIR/dist" "$INSTALL_DIR/dist"
else
  log "源码目录即安装目录，跳过文件拷贝"
fi
chmod -R a+rX "$INSTALL_DIR/dist" 2>/dev/null || true
log "静态资源与 server.mjs 已就位"

# ---------- 3. 启动脚本 ----------
cat > "$INSTALL_DIR/start.sh" <<EOF
#!/usr/bin/env bash
export DATA_DIR="$INSTALL_DIR/data"
export PORT="$PORT"
exec "$NODE_BIN" "$INSTALL_DIR/server.mjs"
EOF
chmod +x "$INSTALL_DIR/start.sh"

# 探测 Chromium 系浏览器：支持 --app 独立窗口（无地址栏，接近原生应用）
APP_BROWSER=""
for b in chromium chromium-browser google-chrome google-chrome-stable \
         qaxbrowser qaxbrowser-safe kylin-browser kylinbrowser \
         browser360 browser360-cn-stable; do
  if command -v "$b" >/dev/null 2>&1; then APP_BROWSER="$b"; break; fi
done

cat > "$INSTALL_DIR/open.sh" <<EOF
#!/usr/bin/env bash
URL="http://127.0.0.1:$PORT/"
if ! curl -fsS --max-time 1 "\${URL}api/state" >/dev/null 2>&1; then
  nohup bash "$INSTALL_DIR/start.sh" >> "$INSTALL_DIR/csms.log" 2>&1 &
  sleep 1.5
fi
APP_BROWSER="$APP_BROWSER"
if [ -n "\$APP_BROWSER" ] && command -v "\$APP_BROWSER" >/dev/null 2>&1; then
  "\$APP_BROWSER" --app="\$URL" --window-size=1366,880 >/dev/null 2>&1 &
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "\$URL"
else
  echo "请用浏览器打开: \$URL"
fi
EOF
chmod +x "$INSTALL_DIR/open.sh"

# ---------- 4. 开机自启 ----------
if [ "$(id -u)" = 0 ] && command -v systemctl >/dev/null 2>&1; then
  RUN_USER="${SUDO_USER:-root}"
  cat > /etc/systemd/system/csms.service <<EOF
[Unit]
Description=Class Student Info System
After=network.target

[Service]
Type=simple
User=$RUN_USER
Environment=DATA_DIR=$INSTALL_DIR/data
Environment=PORT=$PORT
ExecStart=$NODE_BIN $INSTALL_DIR/server.mjs
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable --now csms.service
  log "systemd 服务 csms 已启用（User=$RUN_USER）"
else
  mkdir -p "$HOME/.config/autostart"
  cat > "$HOME/.config/autostart/csms.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=班级学生信息管理系统服务
Exec=bash $INSTALL_DIR/start.sh
Terminal=false
X-GNOME-Autostart-enabled=true
EOF
  if ! curl -fsS --max-time 1 "http://127.0.0.1:$PORT/api/state" >/dev/null 2>&1; then
    nohup bash "$INSTALL_DIR/start.sh" >> "$INSTALL_DIR/csms.log" 2>&1 &
  fi
  log "已写入用户级开机自启 ~/.config/autostart/csms.desktop"
fi

# ---------- 5. 桌面图标 ----------
cat > "$INSTALL_DIR/班级学生信息管理系统.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=班级学生信息管理系统
Comment=班级学生信息管理系统（本机服务 + 浏览器）
Exec=bash $INSTALL_DIR/open.sh
Icon=$INSTALL_DIR/dist/favicon.png
Terminal=false
Categories=Education;
EOF
chmod +x "$INSTALL_DIR/班级学生信息管理系统.desktop"
DESKTOP_DIR="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
if [ -d "$DESKTOP_DIR" ] && [ -w "$DESKTOP_DIR" ]; then
  cp -f "$INSTALL_DIR/班级学生信息管理系统.desktop" "$DESKTOP_DIR/"
  chmod +x "$DESKTOP_DIR/班级学生信息管理系统.desktop" 2>/dev/null || true
  log "桌面图标已创建: $DESKTOP_DIR/班级学生信息管理系统.desktop"
else
  warn "未找到可写桌面目录，请手动把 $INSTALL_DIR/班级学生信息管理系统.desktop 拖到桌面"
fi

# ---------- 6. 防火墙 ----------
if command -v firewall-cmd >/dev/null 2>&1; then
  if [ "$(id -u)" = 0 ]; then
    firewall-cmd --add-port="$PORT/tcp" >/dev/null 2>&1 || true
    firewall-cmd --permanent --add-port="$PORT/tcp" >/dev/null 2>&1 || true
    log "firewalld 已放行 $PORT/tcp"
  fi
elif command -v ufw >/dev/null 2>&1 && [ "$(id -u)" = 0 ]; then
  ufw allow "$PORT/tcp" >/dev/null 2>&1 || true
  log "ufw 已放行 $PORT/tcp"
fi

# ---------- 7. 自检 ----------
sleep 2
if curl -fsS --max-time 3 "http://127.0.0.1:$PORT/api/state" >/dev/null 2>&1; then
  log "自检通过: http://127.0.0.1:$PORT/api/state 可访问"
else
  warn "自检未通过，日志见 $INSTALL_DIR/csms.log"
  if [ -f "$INSTALL_DIR/csms.log" ]; then
    tail -n 20 "$INSTALL_DIR/csms.log"
  fi
fi

IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
cat <<EOF

============================================================
 部署完成
   本机访问: http://127.0.0.1:$PORT
   局域网:   http://${IP:-<本机IP>}:$PORT   （手机/办公电脑同网可直接打开）
   数据目录: $INSTALL_DIR/data        （state.json + photos.json + history/）
   日志:     $INSTALL_DIR/csms.log
============================================================
 注意：若教室机器有「系统还原」，请把安装目录（尤其 data/）放在
 非还原分区或外置盘，否则重启会丢数据。
============================================================
EOF
