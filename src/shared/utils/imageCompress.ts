/**
 * 图片压缩工具（2026-12-06 新增）
 *
 * 设计要点：
 *  - 只做「一次缩放 + 一次编码」，不再用「先压到 A，还大再压到 B」的二次压缩，
 *    因为二次编码的画质损失远大于直接把质量从 0.85 降到 0.78。
 *  - 目标长边按「用途」而不是按「体积」决定，体积是结果不是条件：
 *      社保卡照片（表格缩略图 + 偶尔打印）  1000px / JPEG 0.82
 *      奖状底图（仅屏幕预览，不打印）        2000px / WebP 0.85
 *  - WebP 在不支持的旧环境里自动退回 JPEG（canvas.toDataURL 会返回 png/jpeg，
 *    这里用返回值前缀判定，而不是猜环境）。
 */

export interface CompressResult {
  /** 压缩后的 dataURL */
  dataUrl: string
  width: number
  height: number
  /** dataURL 解码后的实际字节数 */
  bytes: number
  /** 实际使用的 MIME（webp / jpeg） */
  mime: string
}

/** 读取图片尺寸（不压缩，用于弹窗展示原图信息） */
export function loadImageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise(function(resolve, reject) {
    const img = new Image()
    img.onload = function() { resolve({ width: img.naturalWidth, height: img.naturalHeight }) }
    img.onerror = function() { reject(new Error('图片解码失败')) }
    img.src = src
  })
}

/** dataURL 的字节数（base64 按 4/3 还原，减去 data: 头部） */
export function dataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) return dataUrl.length
  const body = dataUrl.slice(comma + 1)
  const padding = body.endsWith('==') ? 2 : (body.endsWith('=') ? 1 : 0)
  return Math.floor(body.length * 3 / 4) - padding
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB'
  return (bytes / 1024 / 1024).toFixed(2) + ' MB'
}

/**
 * 缩放到目标长边并编码。
 * 原图长边已小于目标值时不放大（避免无意义的插值模糊），直接按目标质量重编码。
 */
export function compressToDataUrl(
  src: string,
  maxEdge: number,
  mime: 'image/webp' | 'image/jpeg' = 'image/webp',
  quality = 0.85
): Promise<CompressResult> {
  return new Promise(function(resolve, reject) {
    const img = new Image()
    img.onload = function() {
      const ow = img.naturalWidth || img.width
      const oh = img.naturalHeight || img.height
      if (!ow || !oh) { reject(new Error('图片尺寸异常')); return }
      const longEdge = Math.max(ow, oh)
      const scale = longEdge > maxEdge ? maxEdge / longEdge : 1
      const w = Math.max(1, Math.round(ow * scale))
      const h = Math.max(1, Math.round(oh * scale))
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) { reject(new Error('画布不可用')); return }
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)
      let dataUrl = canvas.toDataURL(mime, quality)
      let used: string = mime
      // 浏览器不支持 WebP 编码时 toDataURL 会退回 image/png，此时改用 JPEG
      if (mime === 'image/webp' && dataUrl.indexOf('data:image/webp') !== 0) {
        dataUrl = canvas.toDataURL('image/jpeg', quality)
        used = 'image/jpeg'
      }
      resolve({
        dataUrl: dataUrl,
        width: w,
        height: h,
        bytes: dataUrlBytes(dataUrl),
        mime: used
      })
    }
    img.onerror = function() { reject(new Error('图片解码失败')) }
    img.src = src
  })
}

/** 画面调整（与 CSS filter 的取值一致，最终在 canvas 像素上重现） */
export interface ImageAdjust {
  /** 亮度倍率，1 = 原样 */
  brightness: number
  /** 对比度倍率，1 = 原样 */
  contrast: number
  /** 饱和度倍率，1 = 原样 */
  saturation: number
  /** 去色程度 0~1，1 = 黑白 */
  grayscale: number
}

export const DEFAULT_ADJUST: ImageAdjust = { brightness: 1, contrast: 1, saturation: 1, grayscale: 0 }

/** 把调整量作用到 canvas 像素（不用 ctx.filter，兼容旧 WebView） */
function applyAdjust(ctx: CanvasRenderingContext2D, w: number, h: number, adj: ImageAdjust): void {
  const need = adj.brightness !== 1 || adj.contrast !== 1 || adj.saturation !== 1 || adj.grayscale > 0
  if (!need) return
  let data: ImageData
  try { data = ctx.getImageData(0, 0, w, h) } catch { return }
  const d = data.data
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] * adj.brightness
    let g = d[i + 1] * adj.brightness
    let b = d[i + 2] * adj.brightness
    r = (r - 128) * adj.contrast + 128
    g = (g - 128) * adj.contrast + 128
    b = (b - 128) * adj.contrast + 128
    const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b
    r = gray + (r - gray) * adj.saturation
    g = gray + (g - gray) * adj.saturation
    b = gray + (b - gray) * adj.saturation
    if (adj.grayscale > 0) {
      const gy = 0.2126 * r + 0.7152 * g + 0.0722 * b
      r = r + (gy - r) * adj.grayscale
      g = g + (gy - g) * adj.grayscale
      b = b + (gy - b) * adj.grayscale
    }
    d[i] = Math.max(0, Math.min(255, r))
    d[i + 1] = Math.max(0, Math.min(255, g))
    d[i + 2] = Math.max(0, Math.min(255, b))
  }
  ctx.putImageData(data, 0, 0)
}

export interface TransformOptions {
  /** 90° 整数倍旋转（0/90/180/270） */
  rotate90?: number
  /** 微调角度（-15~15 度，用于把拍歪的卡片摆正） */
  angle?: number
  flipH?: boolean
  flipV?: boolean
  mime?: 'image/png' | 'image/jpeg'
}

/**
 * 几何变换：翻转 + 微调角度 + 90° 旋转一次画完。
 * 旋转后画布自动扩展到能容纳整张图（空白处填白），不会裁掉四角。
 */
export function transformImage(
  src: string,
  opts: TransformOptions = {}
): Promise<{ dataUrl: string; width: number; height: number }> {
  const rotate90 = ((Math.round((opts.rotate90 || 0) / 90) * 90) % 360 + 360) % 360
  const angle = opts.angle || 0
  const flipH = !!opts.flipH
  const flipV = !!opts.flipV
  const mime = opts.mime || 'image/jpeg'
  const noop = rotate90 === 0 && angle === 0 && !flipH && !flipV
  return new Promise(function(resolve, reject) {
    const img = new Image()
    img.onload = function() {
      const ow = img.naturalWidth || img.width
      const oh = img.naturalHeight || img.height
      if (!ow || !oh) { reject(new Error('图片尺寸异常')); return }
      if (noop) { resolve({ dataUrl: src, width: ow, height: oh }); return }
      const theta = (rotate90 + angle) * Math.PI / 180
      const cos = Math.abs(Math.cos(theta))
      const sin = Math.abs(Math.sin(theta))
      const cw = Math.max(1, Math.round(ow * cos + oh * sin))
      const ch = Math.max(1, Math.round(ow * sin + oh * cos))
      const canvas = document.createElement('canvas')
      canvas.width = cw
      canvas.height = ch
      const ctx = canvas.getContext('2d')
      if (!ctx) { reject(new Error('画布不可用')); return }
      if (mime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, cw, ch)
      }
      ctx.translate(cw / 2, ch / 2)
      ctx.rotate(theta)
      ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1)
      ctx.drawImage(img, -ow / 2, -oh / 2)
      resolve({ dataUrl: canvas.toDataURL(mime, 0.95), width: cw, height: ch })
    }
    img.onerror = function() { reject(new Error('图片解码失败')) }
    img.src = src
  })
}

/** 裁剪框（归一化坐标 0~1，相对图片本身） */
export interface CropRect { x: number; y: number; w: number; h: number }

/**
 * 按 90° 的整数倍旋转图片并返回新的 dataURL。
 * 角度为 0 时直接返回原图（避免无意义的一次重编码，画质不损失）。
 */
export function rotateImage(
  src: string,
  degrees: number,
  mime: 'image/png' | 'image/jpeg' = 'image/jpeg'
): Promise<{ dataUrl: string; width: number; height: number }> {
  const deg = ((Math.round(degrees / 90) * 90) % 360 + 360) % 360
  return new Promise(function(resolve, reject) {
    const img = new Image()
    img.onload = function() {
      const ow = img.naturalWidth || img.width
      const oh = img.naturalHeight || img.height
      if (!ow || !oh) { reject(new Error('图片尺寸异常')); return }
      if (deg === 0) { resolve({ dataUrl: src, width: ow, height: oh }); return }
      const swap = deg === 90 || deg === 270
      const canvas = document.createElement('canvas')
      canvas.width = swap ? oh : ow
      canvas.height = swap ? ow : oh
      const ctx = canvas.getContext('2d')
      if (!ctx) { reject(new Error('画布不可用')); return }
      if (mime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate(deg * Math.PI / 180)
      ctx.drawImage(img, -ow / 2, -oh / 2)
      resolve({
        dataUrl: canvas.toDataURL(mime, 0.95),
        width: canvas.width,
        height: canvas.height
      })
    }
    img.onerror = function() { reject(new Error('图片解码失败')) }
    img.src = src
  })
}

/**
 * 按归一化裁剪框裁剪，再缩放到目标长边并编码（裁剪 + 压缩一次完成）。
 * 输出尺寸按裁剪后的实际像素计算，不会先放大再缩小。
 */
export function cropToDataUrl(
  src: string,
  rect: CropRect,
  maxEdge: number,
  mime: 'image/webp' | 'image/jpeg' = 'image/jpeg',
  quality = 0.82,
  adjust: ImageAdjust = DEFAULT_ADJUST
): Promise<CompressResult> {
  return new Promise(function(resolve, reject) {
    const img = new Image()
    img.onload = function() {
      const iw = img.naturalWidth || img.width
      const ih = img.naturalHeight || img.height
      if (!iw || !ih) { reject(new Error('图片尺寸异常')); return }
      const x = Math.max(0, Math.min(1, rect.x))
      const y = Math.max(0, Math.min(1, rect.y))
      const w = Math.max(0.01, Math.min(1 - x, rect.w))
      const h = Math.max(0.01, Math.min(1 - y, rect.h))
      const sx = Math.round(x * iw)
      const sy = Math.round(y * ih)
      const sw = Math.max(1, Math.round(w * iw))
      const sh = Math.max(1, Math.round(h * ih))
      const longEdge = Math.max(sw, sh)
      const scale = longEdge > maxEdge ? maxEdge / longEdge : 1
      const ow = Math.max(1, Math.round(sw * scale))
      const oh = Math.max(1, Math.round(sh * scale))
      const canvas = document.createElement('canvas')
      canvas.width = ow
      canvas.height = oh
      const ctx = canvas.getContext('2d')
      if (!ctx) { reject(new Error('画布不可用')); return }
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, ow, oh)
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, ow, oh)
      applyAdjust(ctx, ow, oh, adjust)
      let dataUrl = canvas.toDataURL(mime, quality)
      let used: string = mime
      if (mime === 'image/webp' && dataUrl.indexOf('data:image/webp') !== 0) {
        dataUrl = canvas.toDataURL('image/jpeg', quality)
        used = 'image/jpeg'
      }
      resolve({ dataUrl: dataUrl, width: ow, height: oh, bytes: dataUrlBytes(dataUrl), mime: used })
    }
    img.onerror = function() { reject(new Error('图片解码失败')) }
    img.src = src
  })
}

/** File/Blob → dataURL（剪贴板取到的图片是 Blob，没有文件名） */
export function fileToDataUrl(file: File | Blob): Promise<string> {
  return new Promise(function(resolve, reject) {
    const reader = new FileReader()
    reader.onload = function() { resolve(reader.result as string) }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

/** 显示倍率：目标长边相对 A4 横向在 96dpi 下的 CSS 宽度（1122px） */
export function displayScale(longEdge: number): number {
  return longEdge / 1122
}