import { describe, expect, it } from 'vitest'

import {
  CARD_ASSETS,
  CARD_DPI,
  CARD_EXPORT_SCALE,
  DEFAULT_CARD_FINISH,
  cardPalette,
  CARD_FIELDS,
  CARD_H,
  CARD_LAYOUTS,
  CARD_MM,
  CARD_TONES,
  CARD_W,
  cardFileName,
  cardInfoFromCompany,
  pngWithDpi,
} from './business-card'

/** 造一个最小的 PNG：签名 + IHDR（13 字节数据）+ IEND */
function tinyPng(): Uint8Array {
  const ihdr = new Uint8Array(25)
  ihdr.set([137, 80, 78, 71, 13, 10, 26, 10]) // 签名
  new DataView(ihdr.buffer).setUint32(8, 13) // IHDR 长度
  ihdr.set([0x49, 0x48, 0x44, 0x52], 12) // 'IHDR'
  const iend = new Uint8Array(12)
  new DataView(iend.buffer).setUint32(0, 0)
  iend.set([0x49, 0x45, 0x4e, 0x44], 4) // 'IEND'
  return new Uint8Array([...ihdr, ...iend])
}

function readPhys(bytes: Uint8Array) {
  let i = 8
  while (i + 8 <= bytes.length) {
    const len = new DataView(bytes.buffer, bytes.byteOffset + i, 4).getUint32(0)
    const type = String.fromCharCode(...bytes.subarray(i + 4, i + 8))
    if (type === 'pHYs') {
      const v = new DataView(bytes.buffer, bytes.byteOffset + i + 8)
      return { ppmX: v.getUint32(0), ppmY: v.getUint32(4), unit: bytes[i + 16] }
    }
    if (type === 'IEND') break
    i += 12 + len
  }
  return null
}

describe('名片尺寸', () => {
  it('画布是 90×54mm 的印刷比例', () => {
    expect(CARD_MM).toEqual({ w: 90, h: 54 })
    expect(CARD_W / CARD_H).toBeCloseTo(90 / 54, 6)
  })

  it('1080 宽已经超过 300dpi 需要的 1063px', () => {
    // 90mm @300dpi = 1063px；小于它印出来就是插值放大的糊图
    expect(CARD_W).toBeGreaterThanOrEqual(Math.ceil((CARD_MM.w / 25.4) * 300))
    expect(CARD_H).toBeGreaterThanOrEqual(Math.ceil((CARD_MM.h / 25.4) * 300))
  })

  it('至少 6 套版面，key 与名称都不重复，文件名带版面和面', () => {
    expect(CARD_LAYOUTS.length).toBeGreaterThanOrEqual(6)
    expect(new Set(CARD_LAYOUTS.map((layout) => layout.key)).size).toBe(CARD_LAYOUTS.length)
    expect(new Set(CARD_LAYOUTS.map((layout) => layout.name)).size).toBe(CARD_LAYOUTS.length)
    for (const layout of CARD_LAYOUTS) {
      expect(cardFileName(layout, 'front')).toContain('正面')
      expect(cardFileName(layout, 'back')).toContain('背面')
      // 文件名不能带「 · 」，印厂和压缩包都不爱这种字符
      expect(cardFileName(layout, 'front')).not.toContain('·')
    }
  })

  // #295：旧版 5 套「模板」其实是 5 套配色，背面排版全都一模一样。
  // 现在版面与色系是两条独立的轴，正反面各套必须有各自的结构说明。
  it('每套版面都单独描述正反面结构，且彼此不重复', () => {
    const fronts = new Set<string>()
    const backs = new Set<string>()
    for (const layout of CARD_LAYOUTS) {
      expect(layout.front.trim().length).toBeGreaterThan(0)
      expect(layout.back.trim().length).toBeGreaterThan(0)
      expect(layout.summary.trim().length).toBeGreaterThan(0)
      fronts.add(layout.front)
      backs.add(layout.back)
    }
    expect(fronts.size).toBe(CARD_LAYOUTS.length)
    expect(backs.size).toBe(CARD_LAYOUTS.length)
  })

  it('3~4 套克制色系，任何一套版面都能配任何一套色系', () => {
    expect(CARD_TONES.length).toBeGreaterThanOrEqual(3)
    expect(CARD_TONES.length).toBeLessThanOrEqual(4)
    expect(new Set(CARD_TONES.map((tone) => tone.key)).size).toBe(CARD_TONES.length)
    for (const tone of CARD_TONES) {
      expect(tone.swatch).toMatch(/^#[0-9a-f]{6}$/i)
      for (const side of ['front', 'back'] as const) {
        const palette = cardPalette(tone, side, DEFAULT_CARD_FINISH)
        expect(palette.base).toMatch(/^#[0-9a-f]{6}$/i)
        expect(palette.accent).toMatch(/^#[0-9a-f]{6}$/i)
        expect(palette.ink).toMatch(/^#[0-9a-f]{6}$/i)
      }
    }
    // 色点必须和正面底色一致，否则选择器上的小圆点会「说的不是同一个颜色」
    for (const tone of CARD_TONES) expect(tone.swatch).toBe(tone.front.base)
  })

  it('色系里深浅各有一套，深色系自带浅色标志', () => {
    // `as const` 让浅色系没有 lightMark 这个键，用 `in` 判断而不是读值
    const dark = CARD_TONES.filter((tone) => 'lightMark' in tone.front && tone.front.lightMark)
    const light = CARD_TONES.filter((tone) => !('lightMark' in tone.front))
    expect(dark.length).toBeGreaterThanOrEqual(1)
    expect(light.length).toBeGreaterThanOrEqual(1)
  })

  it('9 个文字字段 + 3 个图片位都能单独隐藏', () => {
    expect(CARD_FIELDS).toHaveLength(9)
    expect(CARD_FIELDS.map((field) => field.key)).toEqual([
      'name',
      'title',
      'company',
      'tagline',
      'phone',
      'wechat',
      'email',
      'address',
      'site',
    ])
  })
})

describe('pngWithDpi', () => {
  it('没有 pHYs 时插在 IHDR 之后，dpi 换算正确', () => {
    const out = pngWithDpi(tinyPng(), 300)
    const phys = readPhys(out)
    // 300dpi = 300/0.0254 = 11811 像素/米
    expect(phys).toEqual({ ppmX: 11811, ppmY: 11811, unit: 1 })
    // 签名和 IHDR 不能被挪动
    expect([...out.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    expect(String.fromCharCode(...out.subarray(12, 16))).toBe('IHDR')
  })

  it('已经有 pHYs 时原地改，不会插出第二个', () => {
    const once = pngWithDpi(tinyPng(), 72)
    const twice = pngWithDpi(once, 300)
    expect(twice.length).toBe(once.length)
    const count = [...twice].filter(
      (_, i) => String.fromCharCode(...twice.subarray(i, i + 4)) === 'pHYs',
    ).length
    expect(count).toBe(1)
    expect(readPhys(twice)?.ppmX).toBe(11811)
  })

  it('不是 PNG 就原样返回（别把 JPEG 搞坏）', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 1, 2, 3])
    expect(pngWithDpi(jpeg)).toEqual(jpeg)
  })
})

describe('cardInfoFromCompany', () => {
  const base = { name: '繁梦智能空间设计', phone: null, qrCode: null }

  // 2026-11-14 实拍：本地 dev 的 PUBLIC_URL 是 127.0.0.1:13001，直接印到了名片背面
  it('本机地址换成正式域名', () => {
    expect(cardInfoFromCompany(base, 'http://127.0.0.1:13001').site).toBe('fmkj.top')
    expect(cardInfoFromCompany(base, 'http://localhost:3000').site).toBe('fmkj.top')
    expect(cardInfoFromCompany(base, 'https://fmkj.top/').site).toBe('fmkj.top')
  })

  // 同一个事故：公司资料的二维码是 888×1131 的「加我为朋友」整图，
  // 塞进 218×218 方框会压扁 —— 默认必须用裁好的纯二维码
  it('默认二维码是裁好的纯二维码，不是整张名片图', () => {
    expect(cardInfoFromCompany(base, 'https://fmkj.top').wechatQr).toBe(CARD_ASSETS.qr)
    expect(
      cardInfoFromCompany(
        { ...base, qrCode: { url: '/brand/wechat-contact-qr.jpg' } },
        'https://fmkj.top',
      ).wechatQr,
    ).toBe(CARD_ASSETS.qr)
  })

  it('成员自己传的二维码照用', () => {
    expect(
      cardInfoFromCompany(
        { ...base, qrCode: { url: '/api/media/file/mine.png' } },
        'https://fmkj.top',
      ).wechatQr,
    ).toBe('/api/media/file/mine.png')
  })

  it('电话按 3-4-4 重排，带 +86 也能认', () => {
    expect(cardInfoFromCompany({ ...base, phone: '18874232381' }, 'x').phone).toBe('188 7423 2381')
    expect(cardInfoFromCompany({ ...base, phone: '+86 188-7423-2381' }, 'x').phone).toBe(
      '188 7423 2381',
    )
    expect(cardInfoFromCompany({ ...base, phone: null }, 'x').phone).toBe('')
  })
})

describe('名片外观与输出尺寸', () => {
  it('自选主色在两面都应用，并依据亮度切换文字和默认标志', () => {
    const tone = CARD_TONES[0]
    expect(cardPalette(tone, 'front', DEFAULT_CARD_FINISH)).toEqual(tone.front)
    expect(cardPalette(tone, 'back', { ...DEFAULT_CARD_FINISH, color: '#101010' })).toMatchObject({
      base: '#101010',
      ink: '#FFFFFF',
      lightMark: true,
    })
    expect(
      cardPalette(tone, 'front', {
        ...DEFAULT_CARD_FINISH,
        color: '#F1F1F1',
        accent: '#0000FF',
      }),
    ).toMatchObject({ ink: '#080808', accent: '#0000FF', lightMark: false })
  })

  it('高清像素与 PNG 的物理尺寸一致，替换 pHYs 后重算 CRC', () => {
    const ppm = readPhys(pngWithDpi(tinyPng()))!.ppmX
    expect(ppm).toBe(Math.round(CARD_DPI / 0.0254))
    expect((CARD_W * CARD_EXPORT_SCALE * 1000) / ppm).toBeCloseTo(CARD_MM.w, 1)
    expect((CARD_H * CARD_EXPORT_SCALE * 1000) / ppm).toBeCloseTo(CARD_MM.h, 1)
    expect(pngWithDpi(pngWithDpi(tinyPng(), 72))).toEqual(pngWithDpi(tinyPng()))
  })
})
