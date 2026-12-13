/**
 * Astryx 组件主题：统一绑定本地 `src/themes/fanmeng` 编译产物（Linear 双主题，#303）。
 * 注意：此模块被 Server Component（`src/app/(frontend)/layout.tsx`）直接引用，
 * 不得 import `@/astryx-themes`（其内部会触发 client-only 的 `defineTheme()`）。
 */

const DEFAULT_ASTRYX_THEME_SLUG = 'fanmeng'
const ASTRYX_THEME_STORAGE_KEY = 'fmkj-astryx-theme'

/**
 * 在 `<head>` 里尽早执行：把组件主题、深浅模式与 `.dark` 类同步写到 `<html>`，消除暗色冷启动白屏。
 */
export const ASTRYX_THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('${ASTRYX_THEME_STORAGE_KEY}');var v=['fanmeng'];var id=v.indexOf(t)>-1?t:'${DEFAULT_ASTRYX_THEME_SLUG}';document.documentElement.setAttribute('data-astryx-theme',id);if(t&&t!==id){localStorage.setItem('${ASTRYX_THEME_STORAGE_KEY}',id)}var m=localStorage.getItem('theme');var d=m==='dark'||(m!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.setAttribute('data-theme',d?'dark':'light');document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light'}catch(e){}})()`
