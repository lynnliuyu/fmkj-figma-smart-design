/**
 * 官网首页画廊级无框隐形 HUD 令牌（Issue #468）。
 * 常态零边框零暗盒底板，激活态香槟金发丝下划线，悬停态轻透微晕。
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

export function resolveHomeChrome(isDarkChrome: boolean, isVilla: boolean): HomeChrome {
  const textSecondary = isDarkChrome ? 'text-[#98958E]' : 'text-[#52504A]'
  return {
    isDarkChrome,
    hud: resolveHomeHudTokens(isDarkChrome),
    textPrimary: isDarkChrome ? 'text-[#F4F1EA]' : 'text-[#18181B]',
    textSecondary,
    textMuted: isVilla
      ? textSecondary
      : isDarkChrome
        ? 'text-[#6E6B64] lg:text-[#928F87]'
        : 'text-[#8E8B84] lg:text-[#52504A]',
    hairlineBorder: isDarkChrome ? 'border-white/[0.07]' : 'border-black/[0.07]',
    accentText: isDarkChrome
      ? 'text-[#E5CA9B]'
      : isVilla
        ? 'text-[#6F522B]'
        : 'text-[#8B6B43] lg:text-[#6F522B]',
    accentDotBg: isDarkChrome ? 'bg-[#E5CA9B]' : 'bg-[#6F522B]',
    playerIconBtnClass: `fm-hud-item inline-flex size-6 items-center justify-center rounded-full ${
      isDarkChrome
        ? 'text-[#98958E] hover:bg-white/[0.10] hover:text-[#F4F1EA]'
        : 'text-[#52504A] hover:bg-black/[0.08] hover:text-[#18181B]'
    }`,
  }
}
