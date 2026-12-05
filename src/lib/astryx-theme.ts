/**
 * Astryx 组件主题：只保留一套本地主题（繁梦紫），由 `src/themes/fanmeng` 编译产物提供。
 *
 * 2026-12-05（#291）：原来前置打包 5 套官方主题，其中 每套主题的 fonts.css 会
 * `@import` Google Fonts 外链，5 套 `theme.css` 也全部进主包。现在只留一套本地主题，
 * 字体统一走本仓自托管（见 `styles.css` 的 `@layer astryx-theme`）。
 *
 * 为什么不能只改 `<html>` 属性：`<Theme>` 会在**内层 `<div>`** 上再写一份
 * `data-astryx-theme`，而主题 CSS 是 `@scope ([data-astryx-theme="X"])` ——
 * 内层离组件更近，会遮蔽 `<html>` 上的值。
 * 实测：只改 `<html>` → 组件仍是旧主题；两处都改 → 才生效。
 * 所以必须让 React 的 `<Theme theme={…}>` 自己换，本模块只负责「记住选择 + 提供上下文」。
 */
import { themes, defaultThemeSlug, type ThemeSlug } from '@/astryx-themes'

export type AstryxThemeId = ThemeSlug

/** 展示用的元数据。只有一套主题，所以设置页与顶栏都不再需要主题选择器。 */
export const ASTRYX_THEMES = [
  { id: 'fanmeng', label: '繁梦紫', description: '本仓品牌主题：暖纸底 + 星夜紫强调' },
] as const satisfies ReadonlyArray<{ id: AstryxThemeId; label: string; description: string }>

/** 主题强调色，用于色块预览（来自 `src/themes/fanmeng/fanmeng.css` 的 `--color-accent`）。 */
export const ASTRYX_SWATCH: Record<AstryxThemeId, string> = {
  fanmeng: '#8f72ff',
}

export const DEFAULT_ASTRYX_THEME: AstryxThemeId = defaultThemeSlug
export const ASTRYX_THEME_STORAGE_KEY = 'fmkj-astryx-theme'

export const isAstryxTheme = (v: unknown): v is AstryxThemeId =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(themes, v)

/**
 * 在 `<head>` 里尽早执行：把上次选择的组件主题写到 `<html data-astryx-theme>`。
 *
 * 这一句能**消除首屏闪烁**：SSR 渲染的 `<Theme>` 用的是默认主题，
 * 若等 hydration 后才换，用户会先看到默认主题闪一下。
 * 之所以敢写 `<html>`（虽然内层 `<div>` 会遮蔽它），是因为 hydration 后
 * `<Theme theme={…}>` 会立刻把两处都改成同一个值，两者不冲突。
 *
 * 只有一套主题时，仍写这个属性：老用户 localStorage 里可能残留已删除的主题 id，
 * 这里统一回落到默认主题，避免组件停留在不存在的主题上（等于没有 token）。
 */
export const ASTRYX_THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('${ASTRYX_THEME_STORAGE_KEY}');var v=['fanmeng'];var id=v.indexOf(t)>-1?t:'${defaultThemeSlug}';document.documentElement.setAttribute('data-astryx-theme',id);if(t&&t!==id){localStorage.setItem('${ASTRYX_THEME_STORAGE_KEY}',id)}var m=localStorage.getItem('theme');var d=m==='dark'||(m!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.setAttribute('data-theme',d?'dark':'light')}catch(e){}})()`
