/**
 * 名片：一张名片的两面，多套版式。
 *
 * 尺寸用 90 × 54 mm 的印刷比例（1.6667），渲染基准 1080 × 648 px，
 * 300dpi 对应 1063 × 638 px —— 1080 宽足够直接送印。
 *
 * ⚠️ 这里的 px 是**画布像素**，不是要缩放的网页单位：整张卡片按 1080×648
 * 真实排版，页面里用 ScaledFrame 缩小显示，导出时直接截这张原始节点。
 * 所以画布内部一律写死 px（text-[58px] 这种），别换成 rem —— 换 rem 会跟着
 * 用户浏览器字号变，印出来就和预览不一样了。
 */
export const CARD_W = 1080
export const CARD_H = 648
export const CARD_MM = { w: 90, h: 54 }

/** 3 倍渲染，同时写入和 90 × 54 mm 对应的物理像素密度。 */
export const CARD_EXPORT_SCALE = 3
export const CARD_DPI = Math.round((CARD_W * CARD_EXPORT_SCALE * 25.4) / CARD_MM.w)

export const CARD_SIDES = ['front', 'back'] as const
export type CardSide = (typeof CARD_SIDES)[number]

export const CARD_FIELDS = [
  { key: 'name', label: '姓名', maxLength: 24 },
  { key: 'title', label: '职位', maxLength: 36 },
  { key: 'company', label: '公司名称', maxLength: 40 },
  { key: 'tagline', label: '标语', maxLength: 54 },
  { key: 'phone', label: '电话', maxLength: 32 },
  { key: 'wechat', label: '微信号', maxLength: 32 },
  { key: 'email', label: '邮箱', maxLength: 64 },
  { key: 'address', label: '地址', maxLength: 64 },
  { key: 'site', label: '官网', maxLength: 64 },
] as const
export type CardField = (typeof CARD_FIELDS)[number]['key']
export type CardInfo = Record<CardField, string> & { wechatQr: string; logo: string }
export type CardImages = { logo: string; avatar: string; wechatQr: string }

export const CARD_ASSETS = {
  logo: '/brand/fmkj-mark.svg',
  logoWhite: '/brand/fmkj-mark-mono-white.svg',
  qr: '/brand/wechat-qr.png',
}

export type CardPalette = {
  base: string
  accent: string
  ink: string
  muted: string
  lightMark?: boolean
}

export type CardVariant = {
  key: 'night-gold' | 'stone' | 'paper' | 'glass' | 'forest'
  name: string
  front: CardPalette
  back: CardPalette
  material: CardFinish['material']
}

export type CardFinish = {
  color: string
  accent: string
  material: 'template' | 'matte' | 'grain' | 'satin'
  density: 'airy' | 'compact'
  edge: 'square' | 'rounded' | 'framed'
}

export const DEFAULT_CARD_FINISH: CardFinish = {
  color: '',
  accent: '',
  material: 'template',
  density: 'airy',
  edge: 'square',
}

export const CARD_VARIANTS = [
  {
    key: 'night-gold',
    name: '深空黑金',
    material: 'satin',
    front: {
      base: '#161613',
      accent: '#D7B378',
      ink: '#FAF4E6',
      muted: '#C6BEAC',
      lightMark: true,
    },
    back: { base: '#222018', accent: '#D7B378', ink: '#FAF4E6', muted: '#C6BEAC', lightMark: true },
  },
  {
    key: 'stone',
    name: '建筑暖灰',
    material: 'grain',
    front: { base: '#E4DDD1', accent: '#735847', ink: '#292620', muted: '#595248' },
    back: { base: '#F0EAE0', accent: '#735847', ink: '#292620', muted: '#595248' },
  },
  {
    key: 'paper',
    name: '极简白',
    material: 'matte',
    front: { base: '#FAFAF8', accent: '#2448A6', ink: '#1B1C20', muted: '#51565F' },
    back: { base: '#F2F3F6', accent: '#2448A6', ink: '#1B1C20', muted: '#51565F' },
  },
  {
    key: 'glass',
    name: '磨砂玻璃',
    material: 'satin',
    front: { base: '#CFDCF6', accent: '#303F81', ink: '#172343', muted: '#394E71' },
    back: { base: '#E3EAF9', accent: '#303F81', ink: '#172343', muted: '#394E71' },
  },
  {
    key: 'forest',
    name: '森林墨绿',
    material: 'grain',
    front: {
      base: '#16332B',
      accent: '#DDD09D',
      ink: '#F3F2E8',
      muted: '#C0CEC0',
      lightMark: true,
    },
    back: { base: '#213D33', accent: '#DDD09D', ink: '#F3F2E8', muted: '#C0CEC0', lightMark: true },
  },
] as const satisfies readonly CardVariant[]

export function cardPalette(variant: CardVariant, side: CardSide, finish: CardFinish): CardPalette {
  const palette = variant[side]
  const accent = finish.accent || palette.accent
  if (!finish.color) return { ...palette, accent }
  const lightness = [1, 3, 5]
    .map((index) => parseInt(finish.color.slice(index, index + 2), 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
  const dark = lightness[0]! * 0.2126 + lightness[1]! * 0.7152 + lightness[2]! * 0.0722 < 0.18
  const ink = dark ? '#FFFFFF' : '#080808'
  return { base: finish.color, accent, ink, muted: ink, lightMark: dark }
}

/** 头衔快捷选项（页面上可一键点选，也可以手填） */
export const CARD_TITLE_PRESETS = ['主理人', '空间智能设计顾问', '全屋智能方案设计', '创始人']

export const cardFileName = (variant: CardVariant, side: CardSide) =>
  `繁梦空间-名片-${variant.name}-${side === 'front' ? '正面' : '背面'}.png`

/**
 * 从公司资料拼出名片默认值（在服务端调用，站点域名由调用方传进来）。
 *
 * 电话去掉分隔符后再按 3-4-4 重排：名片背面用等宽字体排，
 * 用户可能在设置里填 `188-7423-2381` 或 `+86 188 7423 2381`，
 * 原样印上去宽度不可控，会挤掉右边的品牌区。
 */
export function cardInfoFromCompany(
  company: {
    name?: string | null
    phone?: string | null
    slogan?: string | null
    email?: string | null
    address?: string | null
    logo?: { url: string } | null
    qrCode?: { url: string } | null
  },
  siteUrl: string,
): CardInfo {
  const digits = (company.phone ?? '').replace(/\D/g, '')
  const local = digits.length > 11 ? digits.slice(-11) : digits
  return {
    company: company.name?.trim() || '繁梦智能空间设计',
    name: '',
    tagline: company.slogan?.trim() || '全屋智能 · 空间设计 · 落地交付',
    wechat: '',
    email: company.email ?? '',
    address: company.address ?? '',
    logo: company.logo?.url === '/brand/fmkj-logo.svg' ? '' : (company.logo?.url ?? ''),
    title: CARD_TITLE_PRESETS[0],
    phone: local.length === 11 ? local.replace(/(\d{3})(\d{4})(\d{4})/, '$1 $2 $3') : local,
    site: cardSiteHost(siteUrl),
    wechatQr: cardQrUrl(company.qrCode?.url),
  }
}

/**
 * 名片上的网址：去掉协议和尾部斜杠，**本机地址一律换成正式域名**。
 *
 * 公司资料的二维码默认是整张「加我为朋友」的名片图（888×1131，上面有头像和
 * 一句提示语），塞进名片 218×218 的方框会被压变形 —— 打印出来是糊的。
 * 所以这里只认「专门裁好的纯二维码」：src/lib/business-card 的 /brand/wechat-qr.png。
 * 成员在设置里传了自己的二维码图就照用，只是那张默认名片图要替换掉。
 */
function cardQrUrl(configured: string | undefined): string {
  if (!configured) return CARD_ASSETS.qr
  if (configured.includes('wechat-contact-qr')) return CARD_ASSETS.qr
  return configured
}

/**
 * 名片上的网址。开发环境的 PUBLIC_URL 是 `127.0.0.1:13001` 这种，
 * 印在名片上等于印废 —— 一律换回正式域名。
 */
function cardSiteHost(siteUrl: string): string {
  const host = siteUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')
  return /^(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(host) ? 'fmkj.top' : host
}

/**
 * 把 PNG 的 pHYs 块写成指定 dpi（没有就插在 IHDR 之后）。
 *
 * html-to-image 导出的 PNG 不带物理尺寸，印厂软件会按 72dpi 打开，
 * 3240px 就变成 114cm 宽 —— 这张卡的「90×54mm」全靠这一步。
 */
export function pngWithDpi(bytes: Uint8Array, dpi = CARD_DPI): Uint8Array {
  const ppm = Math.round(dpi / 0.0254)
  const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
  for (let i = 0; i < 8; i++) if (bytes[i] !== SIGNATURE[i]) return bytes

  // 先找已有的 pHYs：有就原地改，别插出第二个（PNG 规范只允许一个）
  let offset = 8
  while (offset + 8 <= bytes.length) {
    const length = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0)
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8))
    if (type === 'pHYs') {
      const out = bytes.slice()
      const view = new DataView(out.buffer, out.byteOffset)
      view.setUint32(offset + 8, ppm)
      view.setUint32(offset + 12, ppm)
      out[offset + 16] = 1 // unit = metre
      view.setUint32(offset + 17, pngChunkCrc(out.subarray(offset + 4, offset + 17)))
      return out
    }
    offset += 12 + length
  }

  // 没有就新建一个，插在 IHDR（固定 8..32）之后
  const chunk = new Uint8Array(21)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, 9) // 数据长度
  chunk.set([0x70, 0x48, 0x59, 0x73], 4) // 'pHYs'
  view.setUint32(8, ppm)
  view.setUint32(12, ppm)
  chunk[16] = 1
  view.setUint32(17, pngChunkCrc(chunk.subarray(4, 17)))

  const at = 33 // 8 字节签名 + IHDR 的 4 长度 + 4 类型 + 13 数据 + 4 校验
  const out = new Uint8Array(bytes.length + chunk.length)
  out.set(bytes.subarray(0, at), 0)
  out.set(chunk, at)
  out.set(bytes.subarray(at), at + chunk.length)
  return out
}

/** PNG 分块 CRC32（多项式 0xEDB88320，初值/结果异或 0xFFFFFFFF） */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function pngChunkCrc(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
