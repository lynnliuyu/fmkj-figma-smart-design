'use client'

import { REFERENCE_RESIDENCE_META, type Stage3dVisualMode } from './stage-data'

export interface ReferenceFallbackStageProps {
  /** 当前是否处于夜间/地暖深色展示态 */
  isDark?: boolean
  visualMode3d?: Stage3dVisualMode
  /** 用于识别当前是否处于无 WebGL / prefers-reduced-motion 降级兜底渲染 */
  isFallback?: boolean
}

/**
 * 首页零闪现无缝舞台底座：
 * - 真实 3D 引擎启动期间（`!isFallback`）：仅铺纯无缝暗夜/日间底色，配合底部毛玻璃加载进度条，绝不闪现任何缩小底图；
 * - 无 WebGL 或 `prefers-reduced-motion` 降级态（`isFallback`）：呈现极简纯版式建筑网格底图（不含 `reference-floorplan-2d.jpg`）。
 */
export function ReferenceFallbackStage({
  isDark = true,
  isFallback = false,
}: ReferenceFallbackStageProps) {
  return (
    <div
      data-slot="reference-fallback-stage"
      data-fallback={isFallback ? 'true' : 'false'}
      className={`pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden ${
        isDark ? 'bg-[#0A0A0C]' : 'bg-[#F5F5F7]'
      }`}
      aria-hidden="true"
    >
      {isFallback && (
        <div
          data-slot="reduced-motion-architectural-backdrop"
          className="relative flex h-full w-full items-center justify-center px-6 py-10 lg:px-[280px]"
        >
          <div
            className={`relative flex h-[min(64vh,520px)] w-[min(84vw,560px)] flex-col items-center justify-center rounded-3xl border px-8 text-center ${
              isDark
                ? 'border-white/[0.08] bg-[radial-gradient(circle_at_center,rgba(38,42,51,0.34)_0%,rgba(10,10,12,0)_74%)] text-[#E5E7EB]'
                : 'border-black/[0.08] bg-[radial-gradient(circle_at_center,rgba(29,29,31,0.05)_0%,rgba(245,245,247,0)_74%)] text-[#1D1D1F]'
            }`}
          >
            <p
              className={`text-[11px] font-medium tracking-[0.22em] uppercase ${
                isDark ? 'text-[#9AA3B2]' : 'text-[#6E6E73]'
              }`}
            >
              ARCHITECTURAL SMART HOME STUDIO
            </p>
            <p className="mt-3 text-[20px] font-semibold tracking-[-0.02em]">
              {REFERENCE_RESIDENCE_META.name}
            </p>
            <p
              className={`mt-1.5 text-[12.5px] tabular-nums ${
                isDark ? 'text-[#9AA3B2]' : 'text-[#6E6E73]'
              }`}
            >
              {REFERENCE_RESIDENCE_META.dimensionsLabel} ·{' '}
              {REFERENCE_RESIDENCE_META.areaSqm.toFixed(1)} m² ·{' '}
              {REFERENCE_RESIDENCE_META.roomCount} 间功能区
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
