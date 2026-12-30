/**
 * 方案视觉主题（#861 收口为唯一默认主题 `mono` 素白极简，与 `/home` 白底苹果编辑风统一）。
 * 历史项目/链接中保存的旧主题编号在 `templates.ts` / `registry.ts` 中静默映射到 `mono`。
 */
import type { CSSProperties } from 'react'

import type { DocStyle } from '@/documents/types'
import { docColorsFromHex as toColors } from '@/plugins/doc-styles/styles'

const NOTO_FALLBACK = "'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"
const SANS = "'Inter', 'PingFang SC', 'Microsoft YaHei', sans-serif"
const font = (name: string, fb = NOTO_FALLBACK) => `'${name}', ${fb}`

const MONO_STYLE: DocStyle = {
  id: 'mono',
  name: '素白极简',
  description: '纯白画面、黑色粗体',
  colors: toColors(
    '#ffffff #111111 #6b6b6b #111111 #f2f2f2 #fafafa #e3e3e3 #111111 #ffffff #f7f7f7',
  ),
  fonts: {
    display: font('Noto Sans SC:Bold'),
    strong: font('Noto Sans SC:Medium'),
    body: font('Noto Sans SC:Regular'),
    numeral: font('Inter:Bold', SANS),
    latin: font('Inter:Regular', SANS),
  },
  weights: { display: 700, strong: 500, numeral: 700 },
  header: 'line',
  title: 'numbered',
  table: 'dark',
  radius: '0px',
  tagline: 'ESSENTIAL',
}

export type DeckThemeId = 'mono'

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

export const DEFAULT_DECK_THEME: DeckThemeId = 'mono'

const MONO_THEME: DeckTheme = {
  id: 'mono',
  label: '素白极简',
  description: '纯白画面、黑色粗体编号与细线，信息清晰克制',
  style: MONO_STYLE,
  vars: {
    '--deck-panel': MONO_STYLE.colors.soft,
    '--deck-panel-border': 'transparent',
    '--deck-card': '#ffffff',
    '--deck-card-border': MONO_STYLE.colors.rule,
    '--deck-diagram': '#ffffff',
    '--deck-muted-panel': '#f4f4f4',
    '--deck-box': '#f4f4f4',
    '--deck-marker': MONO_STYLE.colors.accent,
    '--deck-marker-ring': '#ffffff',
    '--deck-marker-fg': '#ffffff',
    '--deck-plan-code': MONO_STYLE.colors.accent,
    '--deck-chip': '#111111',
    '--deck-chip-fg': '#ffffff',
    '--deck-chip-ink': '#ffffff',
    '--deck-badge': MONO_STYLE.colors.soft,
    '--deck-service-row': '#f5f5f5',
    '--deck-radius': '0px',
    '--deck-radius-sm': '0px',
  },
  cover: 'type',
  chapter: 'badge',
  table: 'dark',
  mood: 'light',
  amount: 'latin',
  accentAmount: false,
  brandMark: 'outline',
  rounded: false,
  trackedTagline: true,
  headline: '少即是多，智能本应安静。',
  tagline: 'ESSENTIAL',
  coverTagline: 'LESS BUT BETTER',
  coverPhoto: '/proposal/photos/study.webp',
  photoNote: '氛围意向图 · 非项目实景',
}

export const DECK_THEME_LIST: DeckTheme[] = [MONO_THEME]

export const DECK_THEMES: Record<DeckThemeId, DeckTheme> = {
  mono: MONO_THEME,
}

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

/** 在默认主题之上应用可选强调色、封面图或标题覆盖 */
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
