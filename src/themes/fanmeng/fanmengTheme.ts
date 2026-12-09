// Copyright 繁梦空间 (Fanmeng). Local Astryx OpenUI theme.

/**
 * Fanmeng OpenUI 桌面工作台双主题（#375）。
 *
 * 基于 Astryx `neutralTheme` 继承结构与图标集合，对齐老板拍板的 OpenUI 视觉体系：
 * - Light: #F2F3F6 柔灰外框槽 · #FFFFFF 浮起圆角卡片 · #F5F6F8 Sunk 凹陷卡 · #14151A 主墨 · #545864 次墨 · #1D5CE6 聚焦蓝
 * - Dark:  #0A0B0E 深石墨外框 · #14161B 浮起圆角卡片 · #20242C 浮层/胶囊 · #F4F5F7 主墨 · #A5AAB6 次墨 · #1D5CE6/#3B82F6 聚焦蓝
 * - Font:  HarmonyOS Sans SC + System Sans fallback
 * - Radii: 8px / 10px / 18px（主画布外卡 22px、Sunk 卡 20px、胶囊输入 28px）
 */

import { defineTheme } from '@astryxdesign/core/theme'
import { neutralTheme } from '@astryxdesign/theme-neutral/built'

export const fanmengTheme = defineTheme({
  name: 'fanmeng',
  extends: neutralTheme,
  tokens: {
    // 字体栈：自托管鸿蒙黑体 HarmonyOS Sans SC + 系统无衬线回退
    '--font-family-body':
      "'HarmonyOS Sans SC', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
    '--font-family-heading':
      "'HarmonyOS Sans SC', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",

    // 表面阶梯：Light (#F2F3F6 / #FFFFFF / #F5F6F8) · Dark (#0A0B0E / #14161B / #20242C)
    '--color-background-body': ['#F2F3F6', '#0A0B0E'],
    '--color-background-surface': ['#FFFFFF', '#14161B'],
    '--color-background-card': ['#FFFFFF', '#14161B'],
    '--color-background-popover': ['#FFFFFF', '#20242C'],
    '--color-background-muted': ['#EAECF0', '#262B35'],

    // 全量文本与图标对比度 ≥ 5.5:1（WCAG AA）
    '--color-text-primary': ['#14151A', '#F4F5F7'],
    '--color-text-secondary': ['#545864', '#A5AAB6'],
    '--color-text-disabled': ['#5C606D', '#959BA8'],
    '--color-icon-primary': ['#14151A', '#F4F5F7'],
    '--color-icon-secondary': ['#545864', '#A5AAB6'],
    '--color-icon-disabled': ['#5C606D', '#959BA8'],

    // OpenUI Cobalt Blue：实心按钮 #1D5CE6（白字对比度 5.64:1），前景色 #1D4ED8 / #7DB2FF
    '--color-accent': ['#1D5CE6', '#1D5CE6'],
    '--color-accent-muted': ['#EBF2FF', '#3B82F629'],
    '--color-on-accent': ['#FFFFFF', '#FFFFFF'],
    '--color-text-accent': ['#1D4ED8', '#7DB2FF'],
    '--color-icon-accent': ['#1D5CE6', '#60A5FA'],

    // 信息色与交互态
    '--color-info': ['#1D5CE6', '#3B82F6'],
    '--color-info-muted': ['#EBF2FF', '#3B82F629'],
    '--color-on-info': ['#FFFFFF', '#FFFFFF'],
    '--color-text-info': ['#1D4ED8', '#7DB2FF'],
    '--color-on-info-muted': ['#1D4ED8', '#93C5FD'],
    '--shadow-inset-hover': 'inset 0px 0px 0px 2px #1d5ce640',
    '--shadow-inset-selected': 'inset 0px 0px 0px 2px #1d5ce680',

    // OpenUI 极细发丝边界与语义状态色（全量 AA ≥ 5.2:1）
    '--color-border': ['#14151A14', '#FFFFFF17'],
    '--color-border-emphasized': ['#14151A26', '#FFFFFF29'],
    '--color-success': ['#16A34A', '#22C55E'],
    '--color-success-muted': ['#E8F7EE', '#22C55E26'],
    '--color-text-success': ['#156A36', '#4ADE80'],
    '--color-on-success-muted': ['#145A2D', '#6EE7B7'],
    '--color-warning': ['#D97706', '#F59E0B'],
    '--color-warning-muted': ['#FEF3E0', '#F59E0B26'],
    '--color-text-warning': ['#8F4F00', '#FBBF24'],
    '--color-on-warning-muted': ['#784200', '#FCD34D'],
    '--color-error': ['#DC2626', '#EF4444'],
    '--color-error-muted': ['#FDECEB', '#EF444426'],
    '--color-text-error': ['#C4221B', '#FF7B72'],
    '--color-on-error-muted': ['#9E1A14', '#FCA5A5'],
    '--color-neutral': ['#14151A0D', '#FFFFFF14'],
    '--color-overlay-hover': ['#14151A0E', '#FFFFFF10'],
    '--color-overlay-pressed': ['#14151A17', '#FFFFFF1C'],

    // OpenUI 圆角刻度：控件 10px · 容器卡片 18px
    '--radius-inner': '8px',
    '--radius-element': '10px',
    '--radius-container': '18px',
  },
})
