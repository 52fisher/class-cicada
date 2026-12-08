/**
 * Electron 入口：将 dist 静态网页封装为可独立运行的桌面应用。
 * - 内置轻量 HTTP 静态服务（127.0.0.1 随机端口）加载 dist，保证 localStorage / IndexedDB
 *   与浏览器行为完全一致（学生数据等存储安全）。
 * - 随机端口避免占用冲突；SPA hash 路由无需服务端配置。
 * - 通过 preload 暴露「奖状导出矢量 PDF」（printToPDF），文字可选中、打印清晰、体积远小于图片版。
 */
const { app, BrowserWindow, ipcMain, dialog } = require('electron')
const http = require('http')
const path = require('path')
const fs = require('fs')
const net = require('net')

/** 获取一个空闲端口 */
function getFreePort() {
  return new Promise(function(resolve, reject) {
    const srv = net.createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', function() {
      const port = srv.address().port
      srv.close(function() { resolve(port) })
    })
  })
}

/** 静态文件服务（支持 SPA 回退到 index.html） */
function createStaticServer(distDir, port) {
  const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
    '.json': 'application/json',
    '.txt': 'text/plain; charset=utf-8',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf'
  }
  return http.createServer(function(req, res) {
    let urlPath = decodeURIComponent((req.url || '/').split('?')[0])
    if (urlPath === '/') urlPath = '/index.html'
    // 防目录穿越：规范化并去掉越级片段
    const safe = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '')
    const filePath = path.join(distDir, safe)
    fs.readFile(filePath, function(err, data) {
      if (err) {
        // SPA 回退：hash 路由下未知路径都返回 index.html
        fs.readFile(path.join(distDir, 'index.html'), function(err2, html) {
          if (err2) {
            res.writeHead(404)
            res.end('Not Found')
            return
          }
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          res.end(html)
        })
        return
      }
      const ext = path.extname(filePath).toLowerCase()
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' })
      res.end(data)
    })
  })
}

let mainWindow = null

app.whenReady().then(async function() {
  // 兼容两种布局（均取 main.cjs 的上一级 dist）：
  //   开发/直接运行：<project>/electron/main.cjs -> <project>/dist
  //   打包后(asar=false)：<app>/electron/main.cjs -> <app>/dist
  const candidates = [
    path.join(__dirname, '..', 'dist'),
    path.join(__dirname, 'dist')
  ]
  const distDir = candidates.find(function(d) { return fs.existsSync(path.join(d, 'index.html')) }) || candidates[0]
  const port = await getFreePort()
  createStaticServer(distDir, port).listen(port, '127.0.0.1')

  const iconPath = path.join(distDir, 'favicon.ico')
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    autoHideMenuBar: true,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs')
    }
  })
  mainWindow.loadURL('http://127.0.0.1:' + port)
  mainWindow.on('closed', function() { mainWindow = null })
})

app.on('window-all-closed', function() {
  app.quit()
})

/**
 * 奖状导出矢量 PDF：把渲染进程排好版的打印 HTML 交给 Chromium 的 printToPDF。
 * 与「html2canvas + jsPDF 图片版」的根本区别：文字保留为 PDF 文本对象（可选中、可搜索），
 * 打印时按打印机分辨率重新栅格化，不会出现图片放大后的模糊边缘；体积也从每页数百 KB 降到整册几百 KB。
 */
/** 文件名清洗：批次名里可能含 / : 等非法字符，直接用作默认名会让保存框报错 */
function sanitizePdfName(name) {
  const s = String(name || '').replace(/[\\/:*?"<>|\r\n\t]/g, '_').trim()
  if (!s) return '奖状.pdf'
  return /\.pdf$/i.test(s) ? s : s + '.pdf'
}

ipcMain.handle('award:export-pdf', async function(event, payload) {
  const html = payload && typeof payload.html === 'string' ? payload.html : ''
  if (!html) return { ok: false, reason: '没有可导出的内容' }

  const parent = BrowserWindow.fromWebContents(event.sender)
  let save
  try {
    save = await dialog.showSaveDialog(parent || undefined, {
      title: '导出矢量 PDF',
      defaultPath: sanitizePdfName(payload && payload.defaultFileName),
      filters: [{ name: 'PDF 文件', extensions: ['pdf'] }]
    })
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e) }
  }
  if (!save || save.canceled || !save.filePath) return { ok: false, reason: 'canceled' }

  // 用临时文件而不是 data: URL：data URL 有长度上限（张数很多时可能超限），
  // 且 file:// 下字体、布局与浏览器打印的行为更一致
  const tmpHtml = path.join(app.getPath('temp'), 'csms-award-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.html')
  const win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 900,
    webPreferences: { javascript: true, contextIsolation: true, nodeIntegration: false }
  })
  try {
    fs.writeFileSync(tmpHtml, html, 'utf8')
    await win.loadFile(tmpHtml)
    // 等字体与布局就绪再打印，避免字体替换导致换行/居中偏差
    try {
      await win.webContents.executeJavaScript(
        '(document.fonts && document.fonts.ready) ? document.fonts.ready.then(function(){return true}) : true',
        true
      )
    } catch { /* 字体等待失败不阻断导出 */ }
    await new Promise(function(r) { setTimeout(r, 220) })

    const pdf = await win.webContents.printToPDF({
      printBackground: false,
      preferCSSPageSize: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 }
    })
    fs.writeFileSync(save.filePath, pdf)
    return { ok: true, path: save.filePath, size: pdf.length }
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e) }
  } finally {
    try { win.destroy() } catch { /* 忽略销毁异常 */ }
    try { fs.unlinkSync(tmpHtml) } catch { /* 临时文件删不掉不影响结果 */ }
  }
})
