'use client'

import Image from 'next/image'

import { REFERENCE_RESIDENCE_META, type Stage3dVisualMode } from './stage-data'

export interface ReferenceFallbackStageProps {
  /** 当前是否处于夜间/地暖深色展示态 */
  isDark?: boolean
  visualMode3d?: Stage3dVisualMode
  /** 用于识别当前是否处于 SSR / 降级兜底渲染 */
  isFallback?: boolean
}

/**
 * Apple 极简无边框静态兜底舞台：
 * - 用于 SSR 首屏零白屏、twin-3d 引擎启动前暖场、`prefers-reduced-motion` 以及无 WebGL 环境的优雅降级；
 * - 无方框边界，通过柔和遮罩裁切并融底呈现 10.7m×10.6m 改善三居平面布置图。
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
      <div className="relative flex h-full w-full items-center justify-center px-6 py-10 lg:px-[280px]">
        <div className="relative h-[min(74vh,680px)] w-[min(84vw,660px)] overflow-hidden">
          <Image
            src="/brand/reference-floorplan-2d.jpg"
            alt={REFERENCE_RESIDENCE_META.fullTitle}
            fill
            unoptimized
            priority
            className={`scale-[1.18] object-contain ${
              isDark
                ? 'opacity-55 brightness-90 contrast-115 invert mix-blend-screen'
                : 'opacity-92 mix-blend-multiply grayscale contrast-115'
            }`}
          />
        </div>
      </div>
    </div>
  )
}
