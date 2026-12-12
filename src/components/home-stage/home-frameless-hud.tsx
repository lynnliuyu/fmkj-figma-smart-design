'use client'

import { Pause, Play, RotateCcw } from 'lucide-react'
import type { Ref } from 'react'

import type { HomeHudTokens } from './home-hud-tokens'
import type { HeroMorphStageMeta } from './stage-data'

/** 建筑展墙级阶段短名（01 线稿 · 02 建墙 · 03 软装 · 04 智控） */
export const HUD_STAGE_LABELS: Record<string, string> = {
  normalize: '线稿',
  walls: '建墙',
  furniture: '软装',
  devices: '智控',
}

export function resolveHudStageLabel(stage: HeroMorphStageMeta): string {
  return HUD_STAGE_LABELS[stage.id] ?? stage.shortLabel
}

export interface HomeFramelessProgressProps {
  stages: readonly HeroMorphStageMeta[]
  currentStage: HeroMorphStageMeta
  statusLabel: string
  statusAccent: boolean
  progressPct: number
  progressPctRef: Ref<HTMLSpanElement>
  progressLineRef: Ref<HTMLSpanElement>
  isAutoPlaying: boolean
  showReplayIcon: boolean
  autoPlayLabel: string
  accentText: string
  textSecondary: string
  hud: HomeHudTokens
  onJumpStage: (anchorProgress: number) => void
  onToggleAutoPlay: () => void
}

/**
 * 大字号、建筑展墙级纯文字排版的无框流程指示器（Issue #468）：
 * 0 卡片底板 / 0 胶囊外框 / 0 厚重背景，浮于画布角落；
 * 百分比与 1px 进度丝线由宿主 pushHeroProgress 直写 DOM（textContent / transform），零 React 重渲染、零回流。
 */
export function HomeFramelessProgress({
  stages,
  currentStage,
  statusLabel,
  statusAccent,
  progressPct,
  progressPctRef,
  progressLineRef,
  isAutoPlaying,
  showReplayIcon,
  autoPlayLabel,
  accentText,
  textSecondary,
  hud,
  onJumpStage,
  onToggleAutoPlay,
}: HomeFramelessProgressProps) {
  const ratio = Math.max(0, Math.min(1, progressPct / 100))
  return (
    <section
      data-slot="home-frameless-progress"
      aria-label="空间演进流程"
      className="fm-hud-progress pointer-events-auto"
    >
      <div className="flex items-center justify-between gap-2">
        <p
          className={`truncate text-[11px] font-medium tracking-[0.14em] ${
            statusAccent ? accentText : textSecondary
          }`}
        >
          {statusLabel}
        </p>
        <button
          type="button"
          data-action="toggle-autoplay"
          onClick={onToggleAutoPlay}
          className={`${hud.ghost} inline-flex shrink-0 items-center gap-1 px-1 py-0.5 text-[11.5px] font-medium whitespace-nowrap`}
        >
          {isAutoPlaying ? (
            <Pause aria-hidden="true" className="size-3" />
          ) : showReplayIcon ? (
            <RotateCcw aria-hidden="true" className="size-3" />
          ) : (
            <Play aria-hidden="true" className="size-3" />
          )}
          <span>{autoPlayLabel}</span>
        </button>
      </div>

      <div className="mt-1.5 flex items-end justify-between gap-2">
        <p className="flex min-w-0 items-baseline gap-2">
          <span
            data-slot="progress-stage-code"
            className="text-[42px] leading-none font-extralight tracking-[-0.04em] tabular-nums"
          >
            {currentStage.code}
          </span>
          <span className="truncate text-[18px] leading-none font-medium tracking-[0.04em]">
            {resolveHudStageLabel(currentStage)}
          </span>
        </p>
        <span
          ref={progressPctRef}
          data-slot="progress-percent"
          className={`pb-0.5 text-[20px] leading-none font-light tabular-nums ${accentText}`}
        >
          {progressPct}%
        </span>
      </div>

      <nav aria-label="空间演进阶段" className="mt-3 grid grid-cols-4 gap-1">
        {stages.map((stage) => {
          const isCurrent = currentStage.id === stage.id
          const isPassed = currentStage.index > stage.index
          return (
            <button
              key={stage.id}
              type="button"
              title={`${stage.code} ${stage.shortLabel}`}
              aria-current={isCurrent ? 'step' : undefined}
              onClick={() => onJumpStage(stage.anchorProgress)}
              className={`${isCurrent ? hud.itemActive : hud.item} flex flex-col items-center gap-1.5 pt-1 pb-2.5 ${
                isCurrent || isPassed ? '' : 'opacity-60 hover:opacity-100'
              }`}
            >
              <span className="font-mono text-xs leading-none tracking-wider tabular-nums">
                {stage.code}
              </span>
              <span className="text-[11.5px] leading-none font-medium">
                {resolveHudStageLabel(stage)}
              </span>
            </button>
          )
        })}
      </nav>

      <div
        aria-hidden="true"
        data-slot="progress-thread"
        className={`${hud.thread} ${isAutoPlaying ? 'fm-hud-thread-flowing' : ''}`}
      >
        <span
          ref={progressLineRef}
          className="fm-hud-thread-fill"
          style={{ transform: `scaleX(${ratio})` }}
        />
      </div>
    </section>
  )
}

export const DESKTOP_CONTROL_HINTS = [
  { key: '左键拖拽', action: '旋转视角' },
  { key: '滚轮', action: '缩放' },
  { key: '右键', action: '平移' },
  { key: '点击设备', action: '看 3D 动效' },
] as const

export const MOBILE_CONTROL_HINTS = [
  { key: '单指', action: '旋转' },
  { key: '双指', action: '缩放' },
  { key: '点按设备', action: '看特写' },
] as const

const DESKTOP_PRE3D_HINTS = [
  { key: '滚轮向下', action: '推进 2D → 3D 演进' },
  { key: '点击 01–04', action: '跳转阶段' },
] as const

const MOBILE_PRE3D_HINTS = [{ key: '上滑', action: '推进 2D → 3D 演进' }] as const

/**
 * 常驻极简无框基础操作说明（Issue #468）：纯文字排版、零边框零底板、柔和半透暖灰，绝不压建筑主体。
 * 桌面：「左键拖拽 旋转视角 · 滚轮 缩放 · 右键 平移 · 点击设备 看 3D 动效」
 * 移动：「单指旋转 · 双指缩放 · 点按设备看特写」
 */
export function HomeControlHints({
  variant,
  isFreeExplore,
  isDarkChrome,
  hud,
  className = '',
}: {
  variant: 'desktop' | 'mobile'
  isFreeExplore: boolean
  isDarkChrome: boolean
  hud: HomeHudTokens
  className?: string
}) {
  const hints =
    variant === 'desktop'
      ? isFreeExplore
        ? DESKTOP_CONTROL_HINTS
        : DESKTOP_PRE3D_HINTS
      : isFreeExplore
        ? MOBILE_CONTROL_HINTS
        : MOBILE_PRE3D_HINTS
  const keyGap = variant === 'desktop' ? ' ' : ''
  return (
    <p
      data-slot="home-control-hints"
      data-hint-variant={variant}
      data-hint-mode={isFreeExplore ? '3d' : 'morph'}
      className={`pointer-events-none text-center text-[11px] leading-none tracking-[0.06em] whitespace-nowrap select-none ${hud.halo} ${
        isDarkChrome ? 'text-[#CFC8BC]/70' : 'text-[#4A453D]/75'
      } ${className}`}
    >
      {hints.map((hint, index) => (
        <span key={hint.key} className="fm-hud-hint">
          {index > 0 && (
            <span aria-hidden="true" className="opacity-50">
              {' · '}
            </span>
          )}
          <span className={isDarkChrome ? 'text-[#E9E2D4]/85' : 'text-[#2E2A24]/90'}>
            {hint.key}
          </span>
          {keyGap}
          {hint.action}
        </span>
      ))}
    </p>
  )
}
