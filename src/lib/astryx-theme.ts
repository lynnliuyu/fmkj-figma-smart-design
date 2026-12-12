/**
 * Astryx 组件主题：统一绑定本地 `src/themes/fanmeng` 编译产物（Linear 双主题，#303）。
 */
import { defaultThemeSlug } from '@/astryx-themes'

const ASTRYX_THEME_STORAGE_KEY = 'fmkj-astryx-theme'

/**
 * 在 `<head>` 里尽早执行：把组件主题与深浅模式写到 `<html>` 属性，消除首屏闪烁。
 */
export const ASTRYX_THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('${ASTRYX_THEME_STORAGE_KEY}');var v=['fanmeng'];var id=v.indexOf(t)>-1?t:'${defaultThemeSlug}';document.documentElement.setAttribute('data-astryx-theme',id);if(t&&t!==id){localStorage.setItem('${ASTRYX_THEME_STORAGE_KEY}',id)}var m=localStorage.getItem('theme');var d=m==='dark'||(m!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.setAttribute('data-theme',d?'dark':'light')}catch(e){}})()`
