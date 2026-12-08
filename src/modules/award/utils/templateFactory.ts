/** 默认奖状模板工厂：A4 横版（297×210mm），含「奖 状」固定标题与 8 个占位词 */
import { genAwardId, AWARD_FONTS } from '../types'
import type { AwardTemplate, AwardTemplateField } from '../types'

const SONG = AWARD_FONTS[0].value
const HEI = AWARD_FONTS[1].value
/** 荣誉称号默认用行楷（无该字体时回退楷体，不会变形） */
const XINGKAI = 'STXingkai,KaiTi,serif'

function f(partial: Partial<AwardTemplateField> & Pick<AwardTemplateField, 'id' | 'kind' | 'x' | 'y' | 'w' | 'h'>): AwardTemplateField {
  return {
    text: '',
    key: undefined,
    fontSize: 13,
    bold: false,
    italic: false,
    align: 'left',
    color: '#111827',
    fontFamily: SONG,
    lineHeight: 1.5,
    letterSpacing: 0,
    indent: 0,
    ...partial
  } as AwardTemplateField
}

/** 创建默认模板（宽度/高度可换，字段按比例缩放保持不变） */
export function createDefaultTemplate(name?: string, widthMm?: number, heightMm?: number): AwardTemplate {
  const W = widthMm || 297
  const H = heightMm || 210
  const baseW = 297
  const baseH = 210
  const sx = function(v: number) { return Math.round(v / baseW * W * 10) / 10 }
  const sy = function(v: number) { return Math.round(v / baseH * H * 10) / 10 }
  const sw = function(v: number) { return Math.round(v / baseW * W * 10) / 10 }
  const sh = function(v: number) { return Math.round(v / baseH * H * 10) / 10 }
  const scaleFont = function(v: number) { return Math.max(8, Math.round(v * Math.min(W / baseW, H / baseH) * 10) / 10) }

  const fields: AwardTemplateField[] = [
    f({
      id: genAwardId('af'), kind: 'static', text: '奖  状',
      x: sx(20), y: sy(12), w: sw(257), h: sh(22),
      fontSize: scaleFont(46), bold: true, align: 'center', color: '#b3261e',
      fontFamily: HEI, letterSpacing: scaleFont(8), lineHeight: 1.1,
      note: '固定标题，可在左侧改为「荣誉证书」等'
    }),
    f({
      id: genAwardId('af'), kind: 'field', key: 'honor',
      x: sx(20), y: sy(46), w: sw(257), h: sh(16),
      fontSize: scaleFont(30), bold: false, align: 'center', color: '#111827',
      fontFamily: XINGKAI, letterSpacing: scaleFont(2), lineHeight: 1.25
    }),
    f({
      id: genAwardId('af'), kind: 'field', key: 'recipient',
      x: sx(32), y: sy(80), w: sw(150), h: sh(12),
      fontSize: scaleFont(18), bold: true, align: 'left', color: '#111827', fontFamily: SONG
    }),
    f({
      id: genAwardId('af'), kind: 'field', key: 'className',
      x: sx(180), y: sy(80), w: sw(85), h: sh(12),
      fontSize: scaleFont(12), bold: false, align: 'right', color: '#374151', fontFamily: SONG
    }),
    f({
      id: genAwardId('af'), kind: 'field', key: 'rank',
      x: sx(32), y: sy(98), w: sw(160), h: sh(10),
      fontSize: scaleFont(13), bold: false, align: 'left', color: '#111827', fontFamily: SONG
    }),
    f({
      id: genAwardId('af'), kind: 'field', key: 'comment',
      x: sx(32), y: sy(112), w: sw(233), h: sh(34),
      fontSize: scaleFont(12.5), bold: false, align: 'left', color: '#111827', fontFamily: SONG,
      lineHeight: 1.65, indent: 2
    }),
    f({
      id: genAwardId('af'), kind: 'field', key: 'encouragement',
      x: sx(32), y: sy(150), w: sw(233), h: sh(14),
      fontSize: scaleFont(13), bold: false, align: 'left', color: '#111827', fontFamily: SONG,
      lineHeight: 1.6
    }),
    f({
      id: genAwardId('af'), kind: 'field', key: 'issuer',
      x: sx(160), y: sy(174), w: sw(105), h: sh(10),
      fontSize: scaleFont(13), bold: false, align: 'right', color: '#111827', fontFamily: SONG
    }),
    f({
      id: genAwardId('af'), kind: 'field', key: 'date',
      x: sx(160), y: sy(186), w: sw(105), h: sh(10),
      fontSize: scaleFont(13), bold: false, align: 'right', color: '#111827', fontFamily: SONG
    })
  ]

  const now = new Date()
  const pad = function(n: number) { return n < 10 ? '0' + n : String(n) }
  const stamp = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes())

  return {
    id: genAwardId('tpl'),
    name: name || 'A4 横版奖状',
    widthMm: W,
    heightMm: H,
    background: '',
    backgroundOpacity: 1,
    fields,
    createdAt: stamp,
    updatedAt: stamp
  }
}

/** 深拷贝模板（换新 id/时间；字段也换新 id） */
export function cloneTemplate(src: AwardTemplate, name?: string): AwardTemplate {
  const now = new Date()
  const pad = function(n: number) { return n < 10 ? '0' + n : String(n) }
  const stamp = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes())
  return {
    ...JSON.parse(JSON.stringify(src)) as AwardTemplate,
    id: genAwardId('tpl'),
    // 底图随新 id 另存一份，不能沿用原模板的 key
    backgroundKey: '',
    name: name || (src.name + '（副本）'),
    createdAt: stamp,
    updatedAt: stamp,
    fields: src.fields.map(function(fd) {
      return { ...JSON.parse(JSON.stringify(fd)) as AwardTemplateField, id: genAwardId('af') }
    })
  }
}
