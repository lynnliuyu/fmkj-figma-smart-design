/**
 * 官网首页画廊级无框隐形 HUD 令牌（Issue #468）。
 *
 * 取代 #449 / #458 的胶囊液体玻璃外框：常态零边框零暗盒底板，激活态香槟金发丝下划线，
 * 悬停态轻透微晕。所有侧栏、底部机位栏、手机控制台与浮层统一从这里取类名，
 * 避免在 2,000+ 行的 casa-serra-home.tsx 内重复堆叠条件样式。
 */
export interface HomeHudTokens {
  /** 侧栏 / 浮层根节点：继承式文字光晕，保证暗夜与日间 3D 画面上均锐利可读 */
  halo: string
  /** 顶部灵动演播条 / 动作提示 / 点位卡 / 手机控制台：零边框柔边暗影池 */
  veil: string
  /** 无框分组（原分段轨道）：仅保留排版间距，零底板零外框 */
  group: string
  /** 无框隐形交互件（常态） */
  item: string
  /** 无框隐形交互件（激活：香槟金发丝下划线） */
  itemActive: string
  /** 主行动按钮（上传平面图）：柔和磨砂香槟 / 暖象牙古铜 */
  cta: string
  /** 次按钮（查看方案 / 下载专业版等）：无框轻量文字按钮 */
  ghost: string
  /** 1px 香槟金进度丝线轨道 */
  thread: string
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
