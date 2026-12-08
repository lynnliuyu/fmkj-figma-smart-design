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
 *
 * ## 「版面」与「色系」是两条独立的轴（#295）
 *
 * 旧版把两件事绑在一起：5 套「模板」其实是 5 套配色，背面排版全都一样。
 * 现在拆开：
 *   - `CARD_LAYOUTS`：6 套印刷版面，**正反面各自有独立的网格与信息层级**；
 *   - `CARD_TONES`：4 套克制的建筑/设计工作室色系，任何版面都能配任何色系。
 * 想加一套风格时先问自己：这是换了「怎么排」还是换了「什么颜色」？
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

/** 逐项显示开关：9 个文字字段 + 三个图片位都能单独关掉。 */
export type CardHidden = Partial<Record<CardField | keyof CardImages, boolean>>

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

/* ────────────────────────────── 版面（怎么排） ────────────────────────────── */

export type CardLayoutKey = 'axis' | 'grid' | 'split' | 'editorial' | 'masthead' | 'minimal'

export type CardLayout = {
  key: CardLayoutKey
  name: string
  /** 一句话说清这套版面的排版逻辑（编辑器里显示在缩略图下方） */
  summary: string
  /** 正面结构要点 */
  front: string
  /** 背面结构要点 —— 每套都必须和正面、和其它套都不一样 */
  back: string
  /** 默认印刷质感；用户在「素材与导出」里可以覆盖 */
  material: CardFinish['material']
}

export const CARD_LAYOUTS = [
  {
    key: 'axis',
    name: '经典轴线',
    summary: '居中礼序，细线分节',
    front: '居中标志 · 细线 · 公司名与标语层层收束',
    back: '姓名头衔居中压轴 · 底部双列联络与二维码',
    material: 'matte',
  },
  {
    key: 'grid',
    name: '瑞士网格',
    summary: '建筑分栏，参考线立骨',
    front: '左上标志 · 右下大字号公司名 · 极细参考线',
    back: '左右严格分栏 · 竖线隔开扫码区',
    material: 'matte',
  },
  {
    key: 'split',
    name: '双栏色带',
    summary: '撞色分屏，色带承托',
    front: '左侧色带承托标志 · 右侧留白排公司名与标语',
    back: '左宽信息区 · 右侧竖色带放二维码',
    material: 'satin',
  },
  {
    key: 'editorial',
    name: '杂志留白',
    summary: '编辑排版，强字号层级',
    front: '左上角标 · 右下大标语对角平衡',
    back: '顶部通栏姓名职位 · 细横线 · 底部左右分置联络与扫码',
    material: 'matte',
  },
  {
    key: 'masthead',
    name: '眉栏名录',
    summary: '顶部眉栏，上下分层',
    front: '细眉栏同排标志与公司名 · 中部大字标语',
    back: '上方头像姓名职位横排 · 下方浅底分隔条承载联络与二维码',
    material: 'grain',
  },
  {
    key: 'minimal',
    name: '极简纯印',
    summary: '无装饰线，靠字重与间距',
    front: '大留白 · 精炼标语 · 只留标志与公司名',
    back: '大字号核心联系方式 · 紧凑右侧扫码块',
    material: 'matte',
  },
] as const satisfies readonly CardLayout[]

/* ────────────────────────────── 色系（什么颜色） ────────────────────────────── */

export type CardToneKey = 'paper' | 'stone' | 'ink' | 'teal'

export type CardTone = {
  key: CardToneKey
  name: string
  /** 选择器上的小色点取这个值（正面底色） */
  swatch: string
  front: CardPalette
  back: CardPalette
}

/**
 * 4 套克制的建筑/设计工作室色系。深浅各两套，保证任何版面在两种明度下都成立：
 * 浅色系靠深墨压住字重，深色系靠暖白提亮，不靠花哨的强调色撑场面。
 */
export const CARD_TONES = [
  {
    key: 'paper',
    name: '纸白',
    swatch: '#FAF9F6',
    front: { base: '#FAF9F6', accent: '#6E5B3E', ink: '#1A1A17', muted: '#5B584F' },
    back: { base: '#F2F0EA', accent: '#6E5B3E', ink: '#1A1A17', muted: '#5B584F' },
  },
  {
    key: 'stone',
    name: '暖石',
    swatch: '#E7DFD2',
    front: { base: '#E7DFD2', accent: '#6E5B45', ink: '#26221C', muted: '#58503F' },
    back: { base: '#F1EBE0', accent: '#6E5B45', ink: '#26221C', muted: '#58503F' },
  },
  {
    key: 'ink',
    name: '墨黑',
    swatch: '#171613',
    front: {
      base: '#171613',
      accent: '#C8A97A',
      ink: '#F7F3E8',
      muted: '#BDB5A4',
      lightMark: true,
    },
    back: { base: '#201F1A', accent: '#C8A97A', ink: '#F7F3E8', muted: '#BDB5A4', lightMark: true },
  },
  {
    key: 'teal',
    name: '深青',
    swatch: '#123029',
    front: {
      base: '#123029',
      accent: '#D8C79B',
      ink: '#F1F3EC',
      muted: '#B7C6BE',
      lightMark: true,
    },
    back: { base: '#1A3A32', accent: '#D8C79B', ink: '#F1F3EC', muted: '#B7C6BE', lightMark: true },
  },
] as const satisfies readonly CardTone[]

export function cardPalette(tone: CardTone, side: CardSide, finish: CardFinish): CardPalette {
  const palette = tone[side]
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

export const cardFileName = (layout: CardLayout, side: CardSide) =>
  `繁梦空间-名片-${layout.name}-${side === 'front' ? '正面' : '背面'}.png`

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
 * 一句提示语），塞进 218×218 的方框会被压变形 —— 打印出来是糊的。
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
