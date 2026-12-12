/**
 * 官网首页画廊级无框隐形 HUD 令牌（Issue #468）。
 * 无框侧栏，选择项使用轻量胶囊，演进与分类保留发丝指示线。
 */
export interface HomeHudTokens {
  halo: string
  veil: string
  group: string
  item: string
  itemActive: string
  cta: string
  ghost: string
  thread: string
}

export interface HomeChrome {
  isDarkChrome: boolean
  hud: HomeHudTokens
  textPrimary: string
  textSecondary: string
  textMuted: string
  hairlineBorder: string
  accentText: string
  accentDotBg: string
  playerIconBtnClass: string
}

export function resolveHomeHudTokens(isDarkChrome: boolean): HomeHudTokens {
  const tone = isDarkChrome ? 'dark' : 'light'
  const item = `fm-hud-item fm-hud-item-${tone}`
  return {
    halo: `fm-hud-halo-${tone}`,
    veil: `fm-hud-veil-${tone}`,
    group: 'fm-hud-group',
    item,
    itemActive: `${item} fm-hud-active-${tone}`,
    cta: `fm-hud-cta-${tone}`,
    ghost: item,
    thread: `fm-hud-thread fm-hud-thread-${tone}`,
  }
}

export function resolveHomeChrome(isDarkChrome: boolean): HomeChrome {
  return {
    isDarkChrome,
    hud: resolveHomeHudTokens(isDarkChrome),
    textPrimary: isDarkChrome ? 'text-[#F4F1EA]' : 'text-[#18181B]',
    textSecondary: 'fm-hud-secondary',
    textMuted: 'fm-hud-muted',
    hairlineBorder: 'fm-hud-hairline',
    accentText: 'fm-hud-accent',
    accentDotBg: isDarkChrome ? 'bg-[#E5CA9B]' : 'bg-[#6F522B]',
    playerIconBtnClass: `fm-hud-item inline-flex size-6 items-center justify-center rounded-full ${
      isDarkChrome
        ? 'text-[#98958E] hover:bg-white/[0.10] hover:text-[#F4F1EA]'
        : 'text-[#52504A] hover:bg-black/[0.08] hover:text-[#18181B]'
    }`,
  }
}
