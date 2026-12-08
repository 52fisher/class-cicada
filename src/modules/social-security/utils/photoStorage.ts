/**
 * 社保卡照片存储（2026-12-06 改为统一图片库的薄封装）
 *
 * 照片曾经独占一个 IndexedDB；现在与奖状底图共用同一个库（csms-social-security/photos），
 * 由 imageStore 统一管理 key 前缀、脏标记与云端同步。对外 API 保持不变，
 * 现有调用方（列表缩略图、编辑弹窗、Excel 导出、DISPIMG 导出）无需改动。
 */
import {
  putImage, getImage, removeImage, listImages, importImages, putImageSilent,
  ssPhotoKey, SS_PHOTO_PREFIX
} from '../../../shared/utils/imageStore'
import { compressToDataUrl, fileToDataUrl } from '../../../shared/utils/imageCompress'

/** 保存照片到 IndexedDB（自动登记待同步） */
export async function savePhoto(seq: number, base64: string): Promise<void> {
  await putImage(ssPhotoKey(seq), base64)
}

/** 从 IndexedDB 读取照片 */
export async function getPhoto(seq: number): Promise<string | undefined> {
  return await getImage(ssPhotoKey(seq))
}

/** 删除 IndexedDB 中的照片（同时登记服务端删除） */
export async function deletePhoto(seq: number): Promise<void> {
  await removeImage(ssPhotoKey(seq))
}

/** 批量获取照片（用于导出） */
export async function getAllPhotos(seqs: number[]): Promise<Record<number, string>> {
  const result: Record<number, string> = {}
  for (const seq of seqs) {
    const photo = await getPhoto(seq)
    if (photo) result[seq] = photo
  }
  return result
}

/** 读取全部社保卡照片（key → base64）；奖状底图不在此列 */
export async function listAllPhotos(): Promise<Record<string, string>> {
  const all = await listImages()
  const map: Record<string, string> = {}
  for (const key of Object.keys(all)) {
    if (key.startsWith(SS_PHOTO_PREFIX)) map[key] = all[key]
  }
  return map
}

/** 批量导入照片（服务端拉取 / 备份恢复，不触发回环推送） */
export async function importPhotos(map: Record<string, string>, prune = false): Promise<number> {
  const subset: Record<string, string> = {}
  for (const key of Object.keys(map)) {
    if (key.startsWith(SS_PHOTO_PREFIX) && map[key]) subset[key] = map[key]
  }
  return await importImages(subset, prune)
}

/** 兼容旧调用：File → base64 */
export const fileToBase64 = fileToDataUrl

/**
 * 兼容旧调用：压缩到指定长边。
 * 注意新代码请直接用 imageCompress.compressToDataUrl（可指定格式与质量、返回字节数）。
 */
export async function compressImage(base64: string, maxWidth: number): Promise<string> {
  const r = await compressToDataUrl(base64, maxWidth, 'image/jpeg', 0.82)
  return r.dataUrl
}

/** 静默写入（备份导入时使用，不触发推送风暴） */
export async function importPhotoSilent(seq: number, base64: string): Promise<void> {
  await putImageSilent(ssPhotoKey(seq), base64)
}