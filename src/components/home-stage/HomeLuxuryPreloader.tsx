'use client'

import { useEffect, useState } from 'react'

export interface HomeLuxuryPreloaderProps {
  percent: number
  stage: string
  done: boolean
  isVilla: boolean
  loadedCount?: number
  totalCount?: number
  reducedMotion?: boolean
}

interface MilestoneDef {
  id: string
  label: string
}

const PRELOADER_MILESTONES: readonly MilestoneDef[] = [
  { id: 'engine', label: '引擎初始化' },
  { id: 'models', label: '实景精模' },
  { id: 'lighting', label: '光影校准' },
]

function resolveActiveMilestoneIndex(percent: number, stage: string, done: boolean): number {
  if (done) return 3
  if (percent >= 90 || /光影|点亮|灯光|校准|无主灯/.test(stage)) return 2
  if (percent >= 25 || /模型|精模|加载|资产/.test(stage)) return 1
  return 0
}

/**
 * 官网首屏全屏高端暗夜建筑展厅加载幕布（Issue #447）：
 * - SSR 首帧即全屏覆盖未就绪 3D 舞台与浮栏（fixed inset-0 z-[70]），绝不透出半成品画布；
 * - 真实 `twin:loading_progress` 驱动，禁止假进度与人为卡顿；
 * - 加载完成以 680ms Apple 级缓动（cubic-bezier(0.22, 1, 0.36, 1)）微放大淡出并退出合成层。
 */
export function HomeLuxuryPreloader({
  percent,
  stage,
  done,
  isVilla,
  loadedCount = 0,
  totalCount = 0,
  reducedMotion = false,
}: HomeLuxuryPreloaderProps) {
  const [exited, setExited] = useState(false)

  useEffect(() => {
    if (!done) {
      const resetTimer = window.setTimeout(() => setExited(false), 0)
      return () => window.clearTimeout(resetTimer)
    }
    const exitDelayMs = reducedMotion ? 60 : 700
    const exitTimer = window.setTimeout(() => setExited(true), exitDelayMs)
    return () => window.clearTimeout(exitTimer)
  }, [done, reducedMotion])

  if (done && exited) {
    return null
  }

  const safePercent = Math.max(0, Math.min(100, Math.round(percent)))
  const displayPercent = safePercent < 10 ? `0${safePercent}` : String(safePercent)
  const activeMilestoneIdx = resolveActiveMilestoneIndex(safePercent, stage, done)
  const planBadge = isVilla ? '示例 02 · 180㎡ 双车位私宅别墅' : '示例 01 · 110㎡ 极简改善三居'
  const showModelCounter = totalCount > 0 && !done && !/\(\s*\d+\s*\/\s*\d+\s*\)/.test(stage)

  return (
    <div
      data-slot="home-3d-loading-bar"
      data-loading-variant="fullscreen-curtain"
      data-loading-percent={String(safePercent)}
      data-loading-done={done ? 'true' : 'false'}
      role="status"
      aria-live="polite"
      aria-hidden={done}
      className={`fixed inset-0 z-[70] flex flex-col items-center justify-center overflow-hidden bg-[#07080B] px-6 text-[#F4F1EA] select-none transition-[opacity,transform] duration-[680ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
        done
          ? 'pointer-events-none scale-[1.02] opacity-0 motion-reduce:scale-100'
          : 'pointer-events-auto scale-100 opacity-100'
      }`}
    >
      {/* 1. 极克制暖金顶部径向漫射光晕 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 68% 48% at 50% 34%, rgba(223, 194, 147, 0.09) 0%, rgba(223, 194, 147, 0.025) 44%, transparent 74%)',
        }}
      />

      {/* 2. 极细建筑制图微网格背景（中心柔显、边缘自然隐入黑曜石底） */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(244, 241, 234, 0.032) 1px, transparent 1px), linear-gradient(to bottom, rgba(244, 241, 234, 0.032) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse 72% 64% at 50% 48%, #000 18%, transparent 82%)',
          WebkitMaskImage: 'radial-gradient(ellipse 72% 64% at 50% 48%, #000 18%, transparent 82%)',
        }}
      />

      {/* 3. 四角极细建筑画册裁切基准线 */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-5 sm:inset-8">
        <span className="absolute top-0 left-0 h-4 w-4 border-t border-l border-[#DFC293]/25" />
        <span className="absolute top-0 right-0 h-4 w-4 border-t border-r border-[#DFC293]/25" />
        <span className="absolute bottom-0 left-0 h-4 w-4 border-b border-l border-[#DFC293]/25" />
        <span className="absolute right-0 bottom-0 h-4 w-4 border-r border-b border-[#DFC293]/25" />
      </div>

      {/* 4. 居中品牌与建筑孪生加载核心舞台 */}
      <div className="relative z-10 flex w-full max-w-[420px] flex-col items-center text-center">
        {/* 建筑立体线框 SVG 呼吸微动效 */}
        <div
          aria-hidden="true"
          className="relative mb-7 flex size-20 items-center justify-center sm:mb-8 sm:size-24"
        >
          <span className="absolute inset-1 rounded-full bg-[#DFC293]/[0.06] blur-xl motion-safe:animate-pulse" />
          <svg
            viewBox="0 0 80 80"
            fill="none"
            className="relative size-16 text-[#DFC293] motion-safe:animate-[pulse_3.4s_ease-in-out_infinite] sm:size-[72px]"
          >
            {/* 建筑等轴测底层基座 */}
            <polygon
              points="40,14 66,28 40,42 14,28"
              stroke="currentColor"
              strokeOpacity="0.28"
              strokeWidth="1"
            />
            {/* 建筑等轴测中层空间体块 */}
            <polygon
              points="40,22 62,34 62,53 40,65 18,53 18,34"
              stroke="#F4F1EA"
              strokeOpacity="0.82"
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
            {/* 内部结构剖面分隔线 */}
            <path
              d="M40 46V65M18 34L40 46L62 34"
              stroke="currentColor"
              strokeOpacity="0.88"
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
            {/* 顶部悬停建筑标高面 */}
            <path
              d="M27 29L40 22L53 29L40 36Z"
              stroke="currentColor"
              strokeOpacity="0.65"
              strokeWidth="0.95"
              strokeLinejoin="round"
            />
            <circle cx="40" cy="46" r="1.75" fill="currentColor" />
          </svg>
        </div>

        {/* 品牌字标与英文副标 */}
        <div className="flex flex-col items-center">
          <p className="pl-[0.3em] text-[22px] font-medium tracking-[0.3em] text-[#F4F1EA] sm:text-[26px]">
            繁梦空间
          </p>
          <p className="mt-2 pl-[0.26em] text-[10px] font-normal tracking-[0.26em] text-[#DFC293]/75 uppercase sm:text-[11px]">
            FANMENG SPACE · 3D ARCHITECTURAL TWIN
          </p>
        </div>

        {/* 动态户型徽标（Apple Liquid Glass 香槟金微光胶囊） */}
        <div
          data-slot="preloader-floorplan-badge"
          className="fm-liquid-glass-badge-champagne mt-5 inline-flex max-w-full items-center gap-2 rounded-full px-4 py-1.5 text-[11px] font-medium tracking-[0.06em]"
        >
          <span
            aria-hidden="true"
            className="size-1.5 shrink-0 rounded-full bg-[#DFC293] shadow-[0_0_8px_rgba(223,194,147,0.75)]"
          />
          <span className="truncate">{planBadge}</span>
        </div>

        {/* 雕塑感大号极细等宽实时百分比 */}
        <div className="mt-9 flex items-baseline justify-center sm:mt-10">
          <span className="font-extralight text-[48px] leading-none tracking-[-0.03em] text-[#F4F1EA] tabular-nums sm:text-[58px]">
            {displayPercent}
          </span>
          <span className="ml-1 text-[18px] font-light text-[#DFC293]/85 tabular-nums sm:text-[22px]">
            %
          </span>
        </div>

        {/* 居中 1px 香槟金流光进度轨 */}
        <div className="mt-5 w-full max-w-[300px] sm:max-w-[320px]">
          <div className="relative h-[1px] w-full overflow-hidden bg-white/[0.12]">
            <div
              className="h-full bg-gradient-to-r from-[#DFC293]/45 via-[#DFC293] to-[#F7F1E5] shadow-[0_0_12px_rgba(223,194,147,0.6)] transition-[width] duration-300 ease-out motion-reduce:transition-none"
              style={{ width: `${safePercent}%` }}
            />
          </div>
        </div>

        {/* 真实阶段提示文案 */}
        <div className="mt-3.5 flex min-h-[20px] items-center justify-center gap-2 text-[12px] tracking-[0.04em] text-[#98958E]">
          <span className="truncate">{stage}</span>
          {showModelCounter && (
            <span className="shrink-0 text-[11px] text-[#DFC293]/70 tabular-nums">
              {loadedCount}/{totalCount}
            </span>
          )}
        </div>

        {/* 3 枚极简阶段里程碑指示 */}
        <ol
          aria-label="加载阶段"
          className="mt-7 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[11px] tracking-[0.08em] sm:gap-x-7"
        >
          {PRELOADER_MILESTONES.map((milestone, idx) => {
            const isCompleted = idx < activeMilestoneIdx
            const isActive = idx === activeMilestoneIdx
            return (
              <li
                key={milestone.id}
                data-milestone-status={isCompleted ? 'done' : isActive ? 'active' : 'pending'}
                className={`inline-flex items-center gap-1.5 transition-colors duration-300 ${
                  isCompleted ? 'text-[#DFC293]' : isActive ? 'text-[#F4F1EA]' : 'text-[#6E6B64]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`size-1.5 rotate-45 transition-all duration-300 ${
                    isCompleted
                      ? 'bg-[#DFC293]'
                      : isActive
                        ? 'bg-[#DFC293] shadow-[0_0_8px_rgba(223,194,147,0.85)] motion-safe:animate-pulse'
                        : 'bg-white/[0.18]'
                  }`}
                />
                <span>{milestone.label}</span>
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}
