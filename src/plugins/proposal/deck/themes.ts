/**
 * 方案视觉主题：颜色字体（DocStyle）+ 方案变量（--deck-*）+ 版式变体（封面、章节、表格）。
 */
import type { CSSProperties } from 'react'

import type { DocStyle } from '@/documents/types'
import { GROVE_STYLE, QIXU_STYLE } from '@/plugins/doc-styles/styles'

const NOTO_FALLBACK = "'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"
const SERIF = "'Noto Serif SC', 'Songti SC', 'STSong', 'SimSun', serif"
const SANS = "'Inter', 'PingFang SC', 'Microsoft YaHei', sans-serif"

const font = (name: string, fb = NOTO_FALLBACK) => `'${name}', ${fb}`
const NOTO_SANS_FONTS: DocStyle['fonts'] = {
  display: font('Noto Sans SC:Medium'),
  strong: font('Noto Sans SC:Medium'),
  body: font('Noto Sans SC:Regular'),
  numeral: font('Inter:Regular', SANS),
  latin: font('Inter:Regular', SANS),
}
const SERIF_FONTS: DocStyle['fonts'] = { ...NOTO_SANS_FONTS, display: SERIF, numeral: SERIF }

const toColors = (hex: string): DocStyle['colors'] => {
  const [paper, ink, muted, accent, soft, softTo, rule, headBg, headFg, stripe] = hex.split(' ')
  return { paper, ink, muted, accent, soft, softTo, rule, headBg, headFg, stripe }
}

const mkStyle = (base: DocStyle, spec: string, extra?: Partial<DocStyle>): DocStyle => {
  const [id, name, description, hex] = spec.split('|')
  return { ...base, id, name, description, colors: toColors(hex), ...extra }
}

const AZURE_STYLE: DocStyle = {
  id: 'azure',
  name: '晨岚现代',
  description: '冷白纸色、深海蓝强调',
  colors: toColors(
    '#f8fafc #1b2230 #64708a #24508f #e6edf6 #f1f5fa #dbe3ee #1d2b44 #ffffff #f1f5fa',
  ),
  fonts: NOTO_SANS_FONTS,
  weights: { display: 500, strong: 500, numeral: 300 },
  header: 'line',
  title: 'numbered',
  table: 'dark',
  radius: '6px',
  tagline: 'MODERN LIVING',
}
const TERRA_STYLE = mkStyle(
  AZURE_STYLE,
  'terra|赤陶中古|羊皮纸色、赤陶棕与温厚衬线|#f5eee4 #3e2d25 #766257 #994b32 #ead9c9 #f3e8dc #d6c3b2 #583d30 #fff7eb #eee3d5',
  {
    fonts: SERIF_FONTS,
    weights: { display: 600, strong: 500, numeral: 400 },
    title: 'underline',
    table: 'ruled',
    radius: '0px',
    tagline: 'TIMELESS LIVING',
  },
)
const SLATE_STYLE = mkStyle(
  AZURE_STYLE,
  'slate|岩灰建筑|冷灰纸色、石墨文字与建筑线框|#eff0ed #252c30 #626e73 #46545b #dde2df #e8ebe7 #bec7c4 #303b40 #f4f5ef #e5e9e5',
  {
    fonts: { ...NOTO_SANS_FONTS, numeral: font('Inter:Bold', SANS) },
    weights: { display: 500, strong: 500, numeral: 700 },
    radius: '0px',
    tagline: 'SPACES IN ORDER',
  },
)
const STYLES: Record<DeckThemeId, DocStyle> = {
  qixu: QIXU_STYLE,
  grove: GROVE_STYLE,
  azure: AZURE_STYLE,
  terra: TERRA_STYLE,
  slate: SLATE_STYLE,
  dawn: { ...TERRA_STYLE, id: 'dawn', name: '晨曦暖调' },
  linen: mkStyle(
    TERRA_STYLE,
    'linen|海盐柔雅|海盐蓝灰、柔和衬线与浅色留白|#f3f7f6 #293f45 #5c747a #526f78 #e0e9e8 #edf2ef #cbd8d7 #dfe9e9 #29464f #eaf0ee',
    { radius: '16px', tagline: 'QUIET EVERYDAY' },
  ),
  mono: mkStyle(
    SLATE_STYLE,
    'mono|素白极简|纯白画面、黑色粗体|#ffffff #111111 #6b6b6b #111111 #f2f2f2 #fafafa #e3e3e3 #111111 #ffffff #f7f7f7',
    {
      fonts: { ...SLATE_STYLE.fonts, display: font('Noto Sans SC:Bold') },
      weights: { display: 700, strong: 500, numeral: 700 },
      tagline: 'ESSENTIAL',
    },
  ),
  noir: mkStyle(
    TERRA_STYLE,
    'noir-deck|墨金臻选|深色画面、香槟金、衬线标题|#141416 #f1ebdf #9b9588 #c9a86a #2a2621 #1c1b19 #34322d #1c1b19 #c9a86a #18181a',
    {
      fonts: { ...SERIF_FONTS, latin: font('Inter:Regular') },
      weights: { display: 700, strong: 500, numeral: 400 },
      header: 'editorial',
      table: 'dark',
      tagline: 'PRIVATE RESIDENCE',
    },
  ),
  jade: {
    ...GROVE_STYLE,
    id: 'jade',
    name: '东方雅韵',
    colors: {
      ...GROVE_STYLE.colors,
      paper: '#f7f4ec',
      accent: '#3f7f78',
      soft: '#dfece9',
      headBg: '#dde9e6',
      headFg: '#2c5a55',
    },
  },
}

const parseKv = (spec: string): Record<string, string> =>
  Object.fromEntries(
    spec
      .trim()
      .split('|')
      .filter(Boolean)
      .map((pair) => {
        const i = pair.indexOf('=')
        return [pair.slice(0, i).trim(), pair.slice(i + 1).trim()]
      }),
  )

function paperVars(style: DocStyle, overrideSpec?: string): Record<string, string> {
  const c = style.colors
  const base: Record<string, string> = {
    '--deck-panel': c.soft,
    '--deck-panel-border': c.rule,
    '--deck-card': c.paper,
    '--deck-card-border': c.rule,
    '--deck-diagram': c.paper,
    '--deck-muted-panel': c.stripe,
    '--deck-box': c.stripe,
    '--deck-marker': c.accent,
    '--deck-marker-ring': c.paper,
    '--deck-marker-fg': '#ffffff',
    '--deck-plan-code': c.accent,
    '--deck-chip': c.paper,
    '--deck-chip-fg': c.accent,
    '--deck-chip-ink': c.ink,
    '--deck-badge': c.soft,
    '--deck-service-row': c.soft,
    '--deck-radius': style.radius,
    '--deck-radius-sm': style.radius === '0px' ? '0px' : '10px',
  }
  if (overrideSpec) {
    for (const [k, v] of Object.entries(parseKv(overrideSpec))) base[`--deck-${k}`] = v
  }
  return base
}

function surfaceVars(style: DocStyle, spec: string): Record<string, string> {
  const s = parseKv(spec)
  const card = s.card ?? style.colors.paper
  const panel = s.panel ?? style.colors.soft
  const marker = s.marker ?? style.colors.accent
  return {
    ...paperVars(style),
    '--deck-panel': panel,
    '--deck-panel-border': 'transparent',
    '--deck-card': card,
    ...(s.cardBorder ? { '--deck-card-border': s.cardBorder } : {}),
    '--deck-diagram': card,
    ...(s.muted ? { '--deck-muted-panel': s.muted } : {}),
    '--deck-box': s.box ?? s.muted ?? style.colors.stripe,
    '--deck-marker': marker,
    '--deck-marker-ring': '#ffffff',
    ...(s.planCode ? { '--deck-plan-code': s.planCode } : {}),
    '--deck-chip': s.chip ?? card,
    '--deck-chip-fg': s.chipFg ?? marker,
    ...(s.chipInk ? { '--deck-chip-ink': s.chipInk } : {}),
    '--deck-badge': panel,
    '--deck-service-row': s.serviceRow ?? panel,
    ...(s.radius ? { '--deck-radius': s.radius } : {}),
    ...(s.radiusSm ? { '--deck-radius-sm': s.radiusSm } : {}),
  }
}

export type DeckThemeId =
  | 'qixu'
  | 'noir'
  | 'grove'
  | 'azure'
  | 'terra'
  | 'mono'
  | 'dawn'
  | 'jade'
  | 'linen'
  | 'slate'

export type DeckTheme = {
  id: DeckThemeId
  label: string
  description: string
  style: DocStyle
  vars: Record<string, string>
  cover: 'band' | 'immersive' | 'split' | 'type' | 'gallery' | 'arch' | 'architectural'
  chapter: 'numeral' | 'eyebrow' | 'badge'
  table: 'dark' | 'gold' | 'soft'
  mood: 'light' | 'dark'
  amount: 'latin' | 'numeral'
  accentAmount: boolean
  brandMark: 'gradient' | 'outline'
  rounded: boolean
  trackedTagline: boolean
  headline: string
  tagline: string
  coverTagline: string
  coverPhoto: string
  photoNote: string
}

const PHOTO_NOTE = '氛围意向图 · 非项目实景'
/** 列：id ;; label|description ;; cover|chapter|table|amount ;; headline|tagline|coverTagline|photo ;; mode ;; varsSpec ;; flags(D=dark,A=accentAmount,O=outline,R=rounded,U=untracked) ;; photoNote */
const THEME_SPEC = `
qixu;;栖序雅致|暖白纸色、灰紫强调、细体大编号;;band|numeral|dark|latin;;让家，懂你的生活。|RESIDENTIAL INTELLIGENCE|A HOME THAT UNDERSTANDS YOU|cover-qixu;;surface;;panel=#ecebf6|card=#ffffff|cardBorder=transparent|muted=#efeee9|marker=#7773b8|planCode=#6c68b0|chipFg=#6764a0|chipInk=#252523|radius=0px|radiusSm=0px;;U;;氛围意向图 · 生活场景示意，非项目实景
noir;;墨金臻选|深色画面、香槟金与衬线标题;;immersive|eyebrow|gold|numeral;;静享不凡，智在无声。|PRIVATE RESIDENCE|PRIVATE RESIDENCE · SMART LIVING|cover-noir;;paper;;panel=#1c1b19|panel-border=rgba(201, 168, 106, 0.45)|card=#f3efe6|card-border=transparent|diagram=#19191b|muted-panel=#1c1b19|box=#232220|marker-fg=#141416|plan-code=#7a5c22|badge=#262420|service-row=#1f1d1a;;DAO;;
grove;;原木自然|燕麦纸色、橄榄绿、圆角照片;;split|badge|soft|numeral;;让家，回到自然的节奏。|NATURAL LIVING|LIVING WITH NATURE|cover-grove;;surface;;panel=#e6eadb|card=#fffdf8|cardBorder=#ddd4c3|muted=#ece6d9|box=#f3eee4|marker=#5e6e4f|planCode=#4b5a3e|chipInk=#2e2b25|serviceRow=#eef1e6|radius=18px|radiusSm=12px;;R;;
azure;;晨岚现代|冷白纸色、深海蓝强调、细线卡片，适合现代简约住宅;;band|eyebrow|dark|latin;;清爽有序，一切刚刚好。|MODERN LIVING|CLEAR · CALM · CONNECTED|cover-azure;;surface;;card=#ffffff|muted=#eef2f7|planCode=#1d4072|serviceRow=#e9eff7|radiusSm=4px;;;;
terra;;赤陶中古|羊皮纸色、赤陶棕、画廊式横幅照片，适合中古与复古住宅;;gallery|eyebrow|soft|numeral;;把时光的温度，留在家里。|TIMELESS LIVING|A HOME WITH CHARACTER|dining;;paper;;;;AO;;
mono;;素白极简|纯白画面、黑色粗体编号与细线，信息清晰克制，适合商务汇报;;type|badge|dark|latin;;少即是多，智能本应安静。|ESSENTIAL|LESS BUT BETTER|study;;surface;;muted=#f4f4f4|chip=#111111|chipFg=#ffffff|chipInk=#ffffff|serviceRow=#f5f5f5;;O;;
dawn;;晨曦暖调|奶油纸色与陶土橙、竖幅照片，以场景故事打动家庭用户;;split|numeral|soft|numeral;;每一个清晨，都被温柔唤醒。|WARM HOME|GOOD MORNING, HOME|cover-dawn;;surface;;panel=#f4e3d7|card=#fffaf5|cardBorder=#ead8c8|muted=#f1e6db|box=#f6ece2|marker=#b5603a|planCode=#8f4a2b|chipInk=#3a2a22|serviceRow=#f7eae0|radius=14px|radiusSm=10px;;AR;;
jade;;东方雅韵|宣纸色与青瓷绿、衬线标题，适合新中式与东方风住宅;;split|badge|soft|numeral;;雅致如瓷，静享东方。|ORIENTAL LIVING|ORIENTAL SERENITY|cover-jade;;surface;;card=#fffdf8|cardBorder=#ddd4c3|muted=#ece6d9|box=#f3eee4|planCode=#2f625d|chipInk=#2e2b25|serviceRow=#e8f1ef|radius=18px|radiusSm=12px;;R;;
linen;;海盐柔雅|海盐蓝灰、拱窗照片与柔和衬线，适合法式与浅色住宅;;arch|badge|soft|numeral;;让日常，轻柔而从容。|QUIET EVERYDAY|LIGHT, SPACE AND EVERYDAY LIFE|living;;paper;;;;OR;;
slate;;岩灰建筑|冷灰纸色、直角线框与建筑目录封面，适合现代建筑住宅;;architectural|eyebrow|dark|latin;;空间有序，生活自如。|SPACES IN ORDER|RESIDENTIAL DESIGN STUDY|stairs;;paper;;;;OU;;
`

export const DECK_THEME_LIST: DeckTheme[] = THEME_SPEC.trim()
  .split('\n')
  .map((row) => {
    const [rawId, meta, layout, copy, mode, varsSpec, flags = '', photoNote] = row.split(';;')
    const id = rawId as DeckThemeId
    const style = STYLES[id]
    const [label, description] = meta.split('|')
    const [cover, chapter, table, amount] = layout.split('|')
    const [headline, tagline, coverTagline, photo] = copy.split('|')
    return {
      id,
      label,
      description,
      style,
      vars:
        mode === 'surface' ? surfaceVars(style, varsSpec) : paperVars(style, varsSpec || undefined),
      cover: cover as DeckTheme['cover'],
      chapter: chapter as DeckTheme['chapter'],
      table: table as DeckTheme['table'],
      mood: flags.includes('D') ? 'dark' : 'light',
      amount: amount as DeckTheme['amount'],
      accentAmount: flags.includes('A'),
      brandMark: flags.includes('O') ? 'outline' : 'gradient',
      rounded: flags.includes('R'),
      trackedTagline: !flags.includes('U'),
      headline,
      tagline,
      coverTagline,
      coverPhoto: `/proposal/photos/${photo}.webp`,
      photoNote: photoNote || PHOTO_NOTE,
    }
  })

export const DECK_THEMES = Object.fromEntries(DECK_THEME_LIST.map((t) => [t.id, t])) as Record<
  DeckThemeId,
  DeckTheme
>
export const isDeckTheme = (v: unknown): v is DeckThemeId =>
  typeof v === 'string' && Object.hasOwn(DECK_THEMES, v)

const HEX = /^#[0-9a-f]{6}$/i
const mixHex = (a: string, b: string, t: number) =>
  '#' +
  [1, 3, 5]
    .map((i) =>
      Math.round(
        parseInt(a.slice(i, i + 2), 16) +
          (parseInt(b.slice(i, i + 2), 16) - parseInt(a.slice(i, i + 2), 16)) * t,
      )
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')

export type DeckOverrides = {
  accent?: string | null
  coverPhoto?: string | null
  headline?: string | null
  coverTagline?: string | null
}

/** 在框架之上应用模板覆盖：强调色同步到编号圆点、标签、浅色面板 */
export function customizeTheme(t: DeckTheme, o: DeckOverrides): DeckTheme {
  const accent = o.accent && HEX.test(o.accent) ? o.accent : null
  const dark = t.mood === 'dark'
  return {
    ...t,
    style: accent
      ? {
          ...t.style,
          colors: { ...t.style.colors, accent, ...(dark ? { headFg: accent } : {}) },
        }
      : t.style,
    vars: accent
      ? {
          ...t.vars,
          '--deck-marker': accent,
          '--deck-plan-code': mixHex(accent, '#000000', 0.2),
          '--deck-chip-fg': accent,
          ...(dark
            ? {}
            : {
                '--deck-panel': mixHex(accent, '#ffffff', 0.85),
                '--deck-badge': mixHex(accent, '#ffffff', 0.85),
                '--deck-service-row': mixHex(accent, '#ffffff', 0.88),
              }),
        }
      : t.vars,
    headline: o.headline?.trim() || t.headline,
    coverTagline: o.coverTagline?.trim() || t.coverTagline,
    coverPhoto: o.coverPhoto || t.coverPhoto,
  }
}

export const deckVars = (t: DeckTheme) => t.vars as CSSProperties
