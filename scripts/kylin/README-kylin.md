# 在希沃 · 银河麒麟上运行（部署方案）

结论：**用“本机 Node 服务 + 浏览器”跑，不推荐在这台设备上装 Electron 或 Docker。**
本系统前端是纯静态 SPA（`base: './'`，hash 路由），服务端 `server.mjs` 只用 Node 内置模块、零依赖；把这两样放上去就是完整系统，还能顺带让手机、办公电脑同网访问同一份数据。

### 针对希沃台式机（华腾 D50 / D90 系列）

台式机是固定办公机位（兆芯 KX-7000，x86_64，可 root、可装软件），最优解就是上面的 A 方案，再加一层体验优化：

- 服务常驻（systemd / 自启），点桌面图标时 `open.sh` 优先用 Chromium 系浏览器 **`--app` 独立窗口**打开——没有地址栏、没有标签页，观感与 Electron 应用基本一致；
- 数据仍落本机 `data/`，手机、笔记本同网可访问同一地址，天然多端；
- 升级只替换 `dist/`，不必像 Electron 那样每次重打 Linux 包、补 GTK/NSS/GBM 依赖。

台式机额外注意：还原卡（数据放非还原分区）、打印机 Linux 驱动（奖状打印要用）、固定 IP 或路由器绑定（否则手机端地址会变）、关闭休眠（否则手机端断连）。

## 一、三个方案怎么选

| 方案 | 适配成本 | 数据 | 适合 |
|---|---|---|---|
| **A. 本机 Node 服务 + 浏览器**（推荐） | 最低，解压即用，无需 root 也可 | 落在本机 `data/`，可放非还原分区 | 教室大屏日常使用；手机/办公电脑同网访问 |
| B. Electron Linux 原生包 | 高：要麒麟本机 build、补 GTK/NSS/GBM 依赖、glibc 版本要对 | 本机 | 只在必须“无地址栏、开机即全屏窗口”时用 |
| C. Docker | 最高：桌面版装 Docker、离线镜像、systemd/cgroup 都要折腾 | 卷 | 已有 NAS/服务器时选，单机不划算 |
| D. 纯静态 `file://` 打开 | 零 | 只在该浏览器 localStorage，换浏览器/清缓存即丢 | 临时应急、单机演示 |

希沃华腾一体机（如 N2420）是兆芯 KX-U6780A 等 **x86_64** 平台，麒麟 V10 SP1 的 glibc 为 2.31、系统源自带 Node 仅 10.x——所以脚本自带 Node 22 运行时（解压到安装目录，不动系统）。

## 二、部署（两步）

### 1. Windows 侧准备发布包

```powershell
cd D:\web\class-cicada
$pkg = "D:\csms-kylin"
New-Item -ItemType Directory -Force $pkg | Out-Null
Copy-Item server.mjs $pkg
Copy-Item -Recurse dist "$pkg\dist"
New-Item -ItemType Directory -Force "$pkg\scripts\kylin" | Out-Null
Copy-Item scripts\kylin\deploy-kylin.sh "$pkg\scripts\kylin\"
```

把整个 `D:\csms-kylin` 拷到 U 盘（或在麒麟上直接解压）。

### 2. 麒麟侧执行

```bash
# 建议装到非还原分区，例如 /data/csms；若只有系统盘，先确认没有还原卡
sudo bash scripts/kylin/deploy-kylin.sh /data/csms 8080

# 离线环境（不能联网下载 Node）：
NODE_TAR=/media/usb/node-v22.11.0-linux-x64.tar.xz sudo -E bash scripts/kylin/deploy-kylin.sh /data/csms 8080
```

脚本会：复用/安装 Node → 拷贝 `dist` 与 `server.mjs` → 建 `data/` → 注册 systemd（root）或用户级开机自启 → 生成桌面图标 → 放行防火墙 → 自检 `/api/state`。桌面图标走 `open.sh`：服务没起会先拉起，再用探测到的 Chromium 系浏览器 `--app` 打开独立窗口；没有 Chromium 才回退系统默认浏览器。

验证：

- 本机：`http://127.0.0.1:8080`
- 局域网：`http://<本机IP>:8080`（手机、办公电脑同网可开，数据互通）

## 三、必须注意的 5 个点

1. **还原卡**：教室一体机常带系统还原，重启回滚。安装目录（尤其 `data/`）必须放非还原分区或外置盘，否则学生数据会丢。
2. **端口**：脚本默认 8080，避免 80 需要 root。要让别人用 `http://IP`（不带端口），就改 80 并用 root 跑，或加一条 iptables 转发。
3. **浏览器内核**：Vite 5 产物默认要求 Chromium ≥ 87。麒麟自带浏览器（Chromium 系）一般满足；若打开白屏，在 `vite.config.ts` 加 `build: { target: 'es2015' }` 重新 `npm run build` 再部署。
4. **防火墙**：麒麟默认可能拦入站。脚本已尝试 `firewall-cmd/ufw` 放行；若手机连不上，手动 `sudo firewall-cmd --add-port=8080/tcp --permanent && sudo firewall-cmd --reload`。
5. **备份**：核心就是 `data/state.json`、`data/photos.json` 和 `data/history/`。定期拷这三个即可，服务端本身每次写入都会留历史快照。

## 四、如果一定要“原生窗口”（方案 B 要点）

在麒麟本机操作（不建议 Windows 交叉打 Linux 包）：

```bash
cd csms-src
npm config set registry https://registry.npmmirror.com
npm ci
npm run build
npx electron-builder --linux deb --x64
```

- 先在 `package.json` 的 `build` 里补 `"linux": { "target": ["deb"], "icon": "public/favicon.png" }`，产物用 `sudo dpkg -i` 安装。
- Electron 版本建议先锁 `28.x`～`31.x` 试跑（44 对 glibc/依赖要求更高，麒麟 V10 的 2.31 未必够），`ldd` 检查 `libgtk-3`、`libnss3`、`libgbm`、`libasound2` 是否齐。
- 代价：每次升级要重新 build 一套 Linux 包，且大屏与手机的数据同步仍要靠 `server.mjs`——等于把 A 方案的服务再包一层窗口，收益有限。

## 五、如果这台希沃其实是 Android 版系统

先确认：

```bash
uname -a          # 出现 kylin / Linux 才是麒麟
getprop ro.build.version.sdk   # 有输出则是 Android
```

若是 Android（希沃 OS），直接用已打好的 APK（`release/android` 下，同签名升级），不必走上面的流程。
