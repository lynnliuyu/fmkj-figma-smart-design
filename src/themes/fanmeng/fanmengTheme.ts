// Copyright 繁梦空间 (Fanmeng). Local Astryx Linear theme.

/**
 * Fanmeng Linear 极简双主题（#303 / LYN-60）。
 *
 * 基于 Astryx `neutralTheme` 继承结构与图标集合，将主色、表面阶梯、
 * 边框与圆角统一收口到仓内根目录 `DESIGN.md` 定义的 Linear 浅/深双主题，
 * 消除旧暖纸底（#f7f4ee）、旧冷灰、Astryx 默认亮蓝（#0074e2）与
 * 反色大黑/惨白按钮（#1b1b1b / #f1f1f1）。
 */

import { defineTheme } from '@astryxdesign/core/theme'
import { neutralTheme } from '@astryxdesign/theme-neutral/built'

export const fanmengTheme = defineTheme({
  name: 'fanmeng',
  extends: neutralTheme,
  tokens: {
    // 表面阶梯：Light (#F6F7F7 / #F5F6F6 / #FFFFFF) · Dark (#08090A / #0F1011 / #141516 / #18191A)
    '--color-background-body': ['#F6F7F7', '#08090A'],
    '--color-background-surface': ['#F5F6F6', '#0F1011'],
    '--color-background-card': ['#FFFFFF', '#141516'],
    '--color-background-popover': ['#FFFFFF', '#18191A'],
    '--color-background-muted': ['#ECEEF2', '#18191A'],

    // 文字三级对比
    '--color-text-primary': ['#111318', '#F7F8F8'],
    '--color-text-secondary': ['#6C727F', '#8A8F98'],
    '--color-text-disabled': ['#9AA0AC', '#62666D'],
    '--color-icon-primary': ['#111318', '#F7F8F8'],
    '--color-icon-secondary': ['#6C727F', '#8A8F98'],
    '--color-icon-disabled': ['#9AA0AC', '#62666D'],

    // 品牌唯一强调色：Linear Lavender-Indigo (#5E6AD2 / dark text #828FFF)
    '--color-accent': ['#5E6AD2', '#5E6AD2'],
    '--color-accent-muted': ['#E1E4FA', '#272C59'],
    '--color-on-accent': ['#FFFFFF', '#FFFFFF'],
    '--color-text-accent': ['#4E5AC2', '#828FFF'],
    '--color-icon-accent': ['#5E6AD2', '#828FFF'],

    // 用 Linear 靛蓝替换 neutral 默认 Astryx 亮蓝 (#0074e2)
    '--color-info': ['#5E6AD2', '#828FFF'],
    '--color-info-muted': ['#E5E8FC', '#5E6AD23D'],
    '--color-on-info': ['#FFFFFF', '#FFFFFF'],
    '--color-text-info': ['#4E5AC2', '#A6AEFF'],
    '--color-on-info-muted': ['#2F3885', '#A6AEFF'],
    '--shadow-inset-hover': 'inset 0px 0px 0px 2px #5e6ad24d',
    '--shadow-inset-selected': 'inset 0px 0px 0px 2px #5e6ad280',

    // 1px 发丝边界与成功语义
    '--color-border': ['#E4E6EB', '#23252A'],
    '--color-border-emphasized': ['#D0D4DF', '#34343A'],
    '--color-success': ['#27A644', '#27A644'],
    '--color-neutral': ['#1113180B', '#FFFFFF14'],
    '--color-overlay-hover': ['#1113180A', '#FFFFFF0D'],
    '--color-overlay-pressed': ['#11131814', '#FFFFFF18'],

    // Linear 精密克制圆角
    '--radius-inner': '6px',
    '--radius-element': '8px',
    '--radius-container': '12px',
  },
})
