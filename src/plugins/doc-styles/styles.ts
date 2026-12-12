import type { DocStyle } from '@/documents/types'
import { SANS } from '@/documents/minimal'

const NOTO_FALLBACK = "'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"
const NOTO_BOLD = `'Noto Sans SC:Bold', ${NOTO_FALLBACK}`
const NOTO_MED = `'Noto Sans SC:Medium', ${NOTO_FALLBACK}`
const NOTO_REG = `'Noto Sans SC:Regular', ${NOTO_FALLBACK}`
const INTER_LIGHT = `'Inter:Light', ${SANS}`
const INTER_REG = `'Inter:Regular', ${SANS}`
const SERIF = "'Noto Serif SC', 'Songti SC', 'STSong', 'SimSun', serif"
const MONO = "'JetBrains Mono', 'SF Mono', Menlo, Consolas, monospace"

export const docColorsFromHex = (hex: string): DocStyle['colors'] => {
  const [paper, ink, muted, accent, soft, softTo, rule, headBg, headFg, stripe] = hex.split(' ')
  return { paper, ink, muted, accent, soft, softTo, rule, headBg, headFg, stripe }
}

function makeStyle(
  spec: string,
  f: [string, string, string, string, string],
  w: [number, number, number],
  chrome: [DocStyle['header'], DocStyle['title'], DocStyle['table'], string, string?],
): DocStyle {
  const [id, name, description, hex] = spec.split('|')
  return {
    id,
    name,
    description,
    colors: docColorsFromHex(hex),
    fonts: { display: f[0], strong: f[1], body: f[2], numeral: f[3], latin: f[4] },
    weights: { display: w[0], strong: w[1], numeral: w[2] },
    header: chrome[0],
    title: chrome[1],
    table: chrome[2],
    radius: chrome[3],
    ...(chrome[4] ? { tagline: chrome[4] } : {}),
  }
}

/** 栖序雅致：来自 Figma 设计稿——暖白纸色、灰紫强调、细体大编号、深灰表头。 */
export const QIXU_STYLE = makeStyle(
  'qixu|栖序雅致|暖白纸色、灰紫强调、细体大编号，适合提案和高端住宅|#f8f7f4 #252523 #6b6b65 #6764a0 #e7dff4 #d9e7f2 #dad8d1 #333338 #ffffff #efeee9',
  [NOTO_BOLD, NOTO_MED, NOTO_REG, INTER_LIGHT, INTER_REG],
  [700, 500, 300],
  ['editorial', 'numbered', 'dark', '0px', 'RESIDENTIAL INTELLIGENCE'],
)

/** 商务蓝：深蓝页眉色带、深色表头，正式稳重。 */
export const BUSINESS_STYLE = makeStyle(
  'business|商务蓝|深蓝页眉色带、深色表头，正式稳重，适合企业客户|#ffffff #0f172a #5b6678 #1e40af #eef4ff #e0ebff #cfd8e3 #1e3a8a #ffffff #f6f8fb',
  [SANS, SANS, SANS, SANS, SANS],
  [700, 600, 600],
  ['band', 'underline', 'dark', '4px'],
)

/** 东方雅韵：米色纸、朱红点缀、衬线标题。 */
export const ORIENTAL_STYLE = makeStyle(
  'oriental|东方雅韵|米色纸、朱红点缀、衬线标题，适合中式和新中式住宅|#fbf8f2 #2a2420 #766b5f #9b2c2c #f3e9dc #efe2cf #e2d6c4 #f1e6d6 #2a2420 #f7f1e7',
  [SERIF, SERIF, SANS, SERIF, SERIF],
  [700, 600, 400],
  ['line', 'underline', 'ruled', '2px'],
)

/** 科技：冷白底、天蓝强调、等宽数字、网格表格。 */
export const TECH_STYLE = makeStyle(
  'tech|科技|冷白底、天蓝强调、等宽数字和网格表格，适合年轻客户和极客|#ffffff #0b1220 #566074 #0369a1 #e6f4fd #eafcff #d6deea #e9f1fa #0b1220 #f5f8fc',
  [SANS, SANS, SANS, MONO, MONO],
  [700, 600, 500],
  ['line', 'numbered', 'grid', '8px'],
)

/** 墨金臻选：象牙白纸、墨黑表头配香槟金、衬线标题（与方案模板「墨金臻选」配套，纸面版适合打印）。 */
export const NOIR_STYLE = makeStyle(
  'noir|墨金臻选|象牙白纸、墨黑表头配香槟金、衬线标题，适合别墅大宅与高端客户|#fffdf8 #1c1b19 #736e60 #9c7a3c #f4ecdc #efe4cd #e3dac8 #1c1b19 #e8d5a8 #faf5ea',
  [SERIF, NOTO_MED, NOTO_REG, SERIF, INTER_REG],
  [700, 500, 400],
  ['editorial', 'underline', 'dark', '0px', 'PRIVATE RESIDENCE'],
)

/** 原木自然：燕麦纸色、橄榄绿点缀、衬线标题、圆角卡片（与方案模板「原木自然」配套）。 */
export const GROVE_STYLE = makeStyle(
  'grove|原木自然|燕麦纸色、橄榄绿点缀、衬线标题与圆角卡片，适合原木、日式与自然风住宅|#f6f2ea #2e2b25 #6d675b #5e6e4f #e6eadb #f0e9da #ddd4c3 #e3e8d7 #3d4a33 #efe9dd',
  [SERIF, NOTO_MED, NOTO_REG, SERIF, INTER_REG],
  [600, 500, 400],
  ['line', 'numbered', 'ruled', '10px', 'NATURAL LIVING'],
)

export const PLUGIN_DOC_STYLES = [
  QIXU_STYLE,
  NOIR_STYLE,
  GROVE_STYLE,
  BUSINESS_STYLE,
  ORIENTAL_STYLE,
  TECH_STYLE,
]
