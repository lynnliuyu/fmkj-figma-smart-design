'use client'

/**
 * 历史 SVG 折射滤镜标识（保留导出以维持兼容）。
 * Issue #458：在实时 60fps WebGL 舞台上叠加 `backdrop-filter: url(#fm-liquid-glass-refract)`
 *（`<feTurbulence>` + `<feDisplacementMap>`）会迫使 Chromium 退回每帧全量回读软件合成，
 * 是官网首页掉帧头号元凶。现已全面切换为纯 GPU 硬件加速的双层镜面高光 CSS Apple Liquid Glass，
 * 不再挂载任何 SVG 滤镜节点，全平台零渲染与合成回读开销。
 */
export const LIQUID_GLASS_FILTER_ID = 'fm-liquid-glass-refract'

export function detectChromiumLiquidRefraction(): boolean {
  return false
}

export function useChromiumLiquidRefraction(_reducedMotion = false): boolean {
  return false
}

/**
 * 零渲染开销占位组件：不再挂载 `<svg><filter>` 折射节点，确保 3D 舞台全程走纯 GPU 合成路径。
 */
export function HomeLiquidGlassFilter(_props: { enabled?: boolean }) {
  return null
}
