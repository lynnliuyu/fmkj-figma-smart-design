'use client'

import Image from 'next/image'

import { REFERENCE_RESIDENCE_META, type Stage3dVisualMode, type StageIndex } from './stage-data'

export interface ReferenceFallbackStageProps {
  activeStage: StageIndex
  visualMode3d: Stage3dVisualMode
  /** 用于识别当前是否处于 SSR / 降级兜底渲染 */
  isFallback?: boolean
}

/**
 * 轻量暖白建筑图纸静态兜底舞台：
 * - 用于 SSR 首屏零白屏、twin-3d 引擎启动前暖场、`prefers-reduced-motion` 以及无 WebGL 环境的优雅降级；
 * - 直接呈现老板调优的真实 10.7m×10.6m 改善三居 2D 实景平面布置图（`/brand/reference-floorplan-2d.jpg`），零假 3D 盒子。
 */
export function ReferenceFallbackStage({
  activeStage,
  visualMode3d,
  isFallback = false,
}: ReferenceFallbackStageProps) {
  const isDark = activeStage >= 4 && visualMode3d !== 'day'

  return (
    <div
      data-slot="reference-fallback-stage"
      data-stage={activeStage}
      data-fallback={isFallback ? 'true' : 'false'}
      className={`pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden transition-colors duration-700 ${
        isDark ? 'bg-[#141418]' : 'bg-[#EFEBE2]'
      }`}
      aria-hidden="true"
    >
      {/* 细腻建筑图纸网格底纹 */}
      <div
        className="absolute inset-0 opacity-45"
        style={{
          backgroundImage: isDark
            ? 'linear-gradient(to right, rgba(234,230,221,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(234,230,221,0.06) 1px, transparent 1px)'
            : 'linear-gradient(to right, rgba(29,29,31,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(29,29,31,0.06) 1px, transparent 1px)',
          backgroundSize: '44px 44px',
        }}
      />

      {/* 右偏构图呈现 10.7m×10.6m 实景平面布置图，避免被左侧叙事卡遮挡 */}
      <div className="relative flex h-full w-full max-w-[1380px] items-center justify-center px-6 py-20 lg:justify-end lg:pr-24">
        <div
          className={`relative border p-3 shadow-sm transition-all duration-500 sm:p-4 ${
            isDark ? 'border-[#EAE6DD]/20 bg-[#1B1C20]/90' : 'border-[#1D1D1F]/20 bg-[#FAF7F1]/92'
          }`}
        >
          <div className="relative h-[54vh] w-[min(82vw,520px)] max-h-[620px] sm:h-[66vh] sm:w-[540px]">
            <Image
              src="/brand/reference-floorplan-2d.jpg"
              alt={REFERENCE_RESIDENCE_META.fullTitle}
              fill
              unoptimized
              priority
              className={`object-contain transition-all duration-500 ${
                isDark ? 'opacity-80 brightness-90 contrast-110' : 'opacity-95'
              }`}
            />
          </div>
          <div
            className={`mt-2.5 flex items-center justify-between border-t pt-2 font-mono text-[10px] tracking-[0.14em] ${
              isDark ? 'border-[#EAE6DD]/15 text-[#A8A39A]' : 'border-[#1D1D1F]/15 text-[#5C5850]'
            }`}
          >
            <span>REF · {REFERENCE_RESIDENCE_META.name}</span>
            <span>{REFERENCE_RESIDENCE_META.dimensionsLabel}</span>
          </div>
        </div>
      </div>
    </div>
  )
}
