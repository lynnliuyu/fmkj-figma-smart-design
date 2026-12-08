/**
 * Astryx 组件主题：统一绑定本地 `src/themes/fanmeng` 编译产物（Linear 双主题，#303）。
 *
 * 2026-12-05（#291）：只留一套本地主题，字体统一走本仓自托管（见 `styles.css`）。
 * 2026-12-06（#303）：对齐 Linear 浅/深双主题与 `#5E6AD2` 强调色（历史草稿归档于 `docs/archive/DESIGN.md`）。
 */
import { themes, defaultThemeSlug, type ThemeSlug } from '@/astryx-themes'

export type AstryxThemeId = ThemeSlug

/** 展示用元数据。 */
export const ASTRYX_THEMES = [
  { id: 'fanmeng', label: 'Linear 极简', description: 'Linear 浅/深双主题 · 薰衣草靛蓝 #5E6AD2' },
] as const satisfies ReadonlyArray<{ id: AstryxThemeId; label: string; description: string }>

/** 主题强调色，用于色块预览（来自 `src/themes/fanmeng` 与 `docs/archive/DESIGN.md`）。 */
export const ASTRYX_SWATCH: Record<AstryxThemeId, string> = {
  fanmeng: '#5e6ad2',
}

export const DEFAULT_ASTRYX_THEME: AstryxThemeId = defaultThemeSlug
export const ASTRYX_THEME_STORAGE_KEY = 'fmkj-astryx-theme'

export const isAstryxTheme = (v: unknown): v is AstryxThemeId =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(themes, v)

/**
 * 在 `<head>` 里尽早执行：把组件主题与深浅模式写到 `<html>` 属性，消除首屏闪烁。
 */
export const ASTRYX_THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('${ASTRYX_THEME_STORAGE_KEY}');var v=['fanmeng'];var id=v.indexOf(t)>-1?t:'${defaultThemeSlug}';document.documentElement.setAttribute('data-astryx-theme',id);if(t&&t!==id){localStorage.setItem('${ASTRYX_THEME_STORAGE_KEY}',id)}var m=localStorage.getItem('theme');var d=m==='dark'||(m!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.setAttribute('data-theme',d?'dark':'light')}catch(e){}})()`
