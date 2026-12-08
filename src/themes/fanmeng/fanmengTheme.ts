// Copyright 繁梦空间 (Fanmeng). Local Astryx Apple HIG theme.

/**
 * Fanmeng Apple HIG + Liquid Glass 双主题（#369）。
 *
 * 基于 Astryx `neutralTheme` 继承结构与图标集合，对齐 Apple Human Interface Guidelines：
 * - Light: #F5F5F7 窗口浅灰底 · #FFFFFF 纯白卡片 · #1D1D1F 主文本 · #6E6E73 次文本 · #0071E3 系统蓝
 * - Dark:  #000000 深邃黑底 · #1C1C1E 卡片 · #2C2C2E 浮层 · #F5F5F7 主文本 · #98989D 次文本 · #0071E3/#0A84FF 系统蓝
 * - Font:  SF Pro Text / SF Pro Display + PingFang SC
 * - Radii: 8px / 10px / 16px · Hairline 0.5px–1px 边界
 */

import { defineTheme } from '@astryxdesign/core/theme'
import { neutralTheme } from '@astryxdesign/theme-neutral/built'

export const fanmengTheme = defineTheme({
  name: 'fanmeng',
  extends: neutralTheme,
  tokens: {
    // 系统字族：SF Pro + PingFang SC（macOS / Windows / Web 统一可读性）
    '--font-family-body':
      "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
    '--font-family-heading':
      "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",

    // 表面阶梯：Light (#F5F5F7 / #FFFFFF) · Dark (#000000 / #1C1C1E / #2C2C2E)
    '--color-background-body': ['#F5F5F7', '#000000'],
    '--color-background-surface': ['#F5F5F7', '#1C1C1E'],
    '--color-background-card': ['#FFFFFF', '#1C1C1E'],
    '--color-background-popover': ['#FFFFFF', '#2C2C2E'],
    '--color-background-muted': ['#EAEAEF', '#2C2C2E'],

    // Astryx 组件次级文字与图标对比；工作台页面次级正文对比度主要由 styles.css 的 --muted-foreground 驱动
    '--color-text-primary': ['#1D1D1F', '#F5F5F7'],
    '--color-text-secondary': ['#55555A', '#AEAEB2'],
    '--color-text-disabled': ['#6E6E73', '#8E8E93'],
    '--color-icon-primary': ['#1D1D1F', '#F5F5F7'],
    '--color-icon-secondary': ['#55555A', '#AEAEB2'],
    '--color-icon-disabled': ['#6E6E73', '#8E8E93'],

    // Apple System Blue：实心按钮 #0071E3（白字对比度 4.92:1），前景色 #005BB5 / #66B0FF
    '--color-accent': ['#0071E3', '#0071E3'],
    '--color-accent-muted': ['#E5F1FC', '#0A84FF29'],
    '--color-on-accent': ['#FFFFFF', '#FFFFFF'],
    '--color-text-accent': ['#005BB5', '#66B0FF'],
    '--color-icon-accent': ['#0071E3', '#0A84FF'],

    // 信息色与交互态
    '--color-info': ['#0071E3', '#0A84FF'],
    '--color-info-muted': ['#E8F2FC', '#0A84FF24'],
    '--color-on-info': ['#FFFFFF', '#FFFFFF'],
    '--color-text-info': ['#005BB5', '#66B0FF'],
    '--color-on-info-muted': ['#004A99', '#99CCFF'],
    '--shadow-inset-hover': 'inset 0px 0px 0px 2px #0071e340',
    '--shadow-inset-selected': 'inset 0px 0px 0px 2px #0071e380',

    // Apple 细微边界与 System Semantic 语义色
    '--color-border': ['#00000010', '#FFFFFF17'],
    '--color-border-emphasized': ['#0000001F', '#FFFFFF26'],
    '--color-success': ['#34C759', '#30D158'],
    '--color-success-muted': ['#E8F9ED', '#30D15824'],
    '--color-text-success': ['#16652B', '#4CD964'],
    '--color-on-success-muted': ['#145A26', '#6AE27D'],
    '--color-warning': ['#FF9500', '#FF9F0A'],
    '--color-warning-muted': ['#FFF4E0', '#FF9F0A24'],
    '--color-text-warning': ['#8A4D00', '#FFB340'],
    '--color-on-warning-muted': ['#703E00', '#FFC266'],
    '--color-error': ['#FF3B30', '#FF453A'],
    '--color-error-muted': ['#FFEBEA', '#FF453A24'],
    '--color-text-error': ['#C7221B', '#FF6961'],
    '--color-on-error-muted': ['#9E1A14', '#FF8A84'],
    '--color-neutral': ['#0000000D', '#FFFFFF14'],
    '--color-overlay-hover': ['#0000000A', '#FFFFFF0F'],
    '--color-overlay-pressed': ['#00000014', '#FFFFFF1A'],

    // Apple HIG 圆角体系：控件 10px · 分组卡片 16px
    '--radius-inner': '8px',
    '--radius-element': '10px',
    '--radius-container': '16px',
  },
})
