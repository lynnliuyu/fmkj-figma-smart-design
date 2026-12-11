'use client'

import { ArrowRight, Check, ChevronDown, ChevronUp, MapPin, RotateCcw, X, Zap } from 'lucide-react'

import type { Twin3dOutboundPointSelected } from '@/lib/twin3d-payload'

import type { HomeChrome } from './home-hud-tokens'
import type { AutomationScriptSpec, HomeWeatherPreset, TimeOfDayPreset } from './stage-data'
import type { AutomationPlaybackState } from './use-stage-automation'

function resolveStepStatus(
  status: string,
  currentStepIndex: number,
  idx: number,
): 'pending' | 'running' | 'done' {
  if (status === 'done') return 'done'
  if (status === 'waiting_3d') return 'pending'
  if (idx < currentStepIndex) return 'done'
  return idx === currentStepIndex ? 'running' : 'pending'
}

export function TopStageBanners({
  isVilla,
  inStage4LightingZone,
  focusedRoomName,
  activePlayerScript,
  automationPlayback,
  automationPlayerExpanded,
  engineReady,
  actionToast,
  timePreset,
  weatherPreset,
  chrome,
  onResetPanoramic,
  onToggleExpand,
  onReplay,
  onClosePlayer,
}: {
  isVilla: boolean
  inStage4LightingZone: boolean
  focusedRoomName: string | null
  activePlayerScript: AutomationScriptSpec | null
  automationPlayback: AutomationPlaybackState | null
  automationPlayerExpanded: boolean
  engineReady: boolean
  actionToast: { id: number; text: string } | null
  timePreset: TimeOfDayPreset
  weatherPreset: HomeWeatherPreset
  chrome: HomeChrome
  onResetPanoramic: () => void
  onToggleExpand: () => void
  onReplay: () => void
  onClosePlayer: () => void
}) {
  const {
    isDarkChrome,
    hud,
    textPrimary,
    textSecondary,
    textMuted,
    hairlineBorder,
    accentText,
    accentDotBg,
    playerIconBtnClass,
  } = chrome

  const renderPlayer = () => {
    if (!activePlayerScript || !automationPlayback) return null
    const script = activePlayerScript
    const pb = automationPlayback
    const total = script.steps.length
    const idx = Math.min(Math.max(0, pb.currentStepIndex), Math.max(0, total - 1))
    const done = pb.status === 'done'
    const waiting = pb.status === 'waiting_3d'
    const stepNum = waiting ? 0 : done ? total : Math.min(idx + 1, total)
    const barPct = done ? 100 : waiting ? 6 : Math.round(((idx + 1) / Math.max(1, total)) * 100)
    const headline =
      pb.status === 'rejected'
        ? pb.rejection
        : done
          ? '全部联动已就绪'
          : waiting
            ? engineReady
              ? '正在切入 3D 舞台…'
              : '等待 3D 引擎就绪…'
            : (script.steps[idx]?.label ?? script.title)

    const barTone = (st: 'pending' | 'running' | 'done') =>
      st === 'running'
        ? isDarkChrome
          ? 'w-3.5 bg-[#E5CCA3] shadow-[0_0_6px_rgba(223,194,147,0.55)]'
          : 'w-3.5 bg-[#8B6B43]'
        : st === 'done'
          ? isDarkChrome
            ? 'w-2 bg-[#DFC293]/85'
            : 'w-2 bg-[#8B6B43]/80'
          : isDarkChrome
            ? 'w-1.5 bg-white/[0.16]'
            : 'w-1.5 bg-black/[0.14]'

    return (
      <div
        data-slot="automation-player-card"
        data-script-id={script.id}
        data-playback-status={pb.status}
        data-expanded={automationPlayerExpanded ? 'true' : 'false'}
        data-current-step={waiting ? '0' : String(pb.currentStepIndex + 1)}
        role="region"
        aria-label={`自动化实时演示：${script.title}`}
        className={`pointer-events-auto relative overflow-hidden transition-all duration-200 ${hud.veil} ${
          automationPlayerExpanded
            ? 'w-[min(460px,calc(100vw-24px))] rounded-2xl'
            : 'w-fit max-w-[min(680px,calc(100vw-24px))] rounded-[22px]'
        }`}
      >
        <div className="flex min-h-[40px] items-center justify-between gap-2.5 px-3.5 py-2 sm:gap-3">
          <div className="flex shrink-0 items-center gap-2">
            <span
              className={`inline-flex size-1.5 shrink-0 rounded-full ${
                done
                  ? isDarkChrome
                    ? 'bg-[#6EE7B7] shadow-[0_0_8px_rgba(110,231,183,0.6)]'
                    : 'bg-emerald-600'
                  : isDarkChrome
                    ? 'animate-pulse bg-[#DFC293] shadow-[0_0_8px_rgba(223,194,147,0.65)]'
                    : 'animate-pulse bg-[#8B6B43]'
              }`}
              aria-hidden="true"
            />
            <span className="text-[12px] font-medium tracking-[0.01em] whitespace-nowrap">
              {script.shortTitle}
            </span>
            <span
              className="inline-flex items-center gap-1"
              aria-label={`执行进度 ${stepNum}/${total}`}
            >
              {script.steps.map((step, i) => {
                const st = resolveStepStatus(pb.status, pb.currentStepIndex, i)
                return (
                  <span
                    key={step.id}
                    {...(!automationPlayerExpanded
                      ? { 'data-automation-step-id': step.id, 'data-automation-step-status': st }
                      : {})}
                    className={`h-[2px] rounded-full transition-all duration-300 ${barTone(st)}`}
                  />
                )
              })}
            </span>
            <span
              className={`hidden font-mono text-[10.5px] font-normal tracking-wider tabular-nums sm:inline ${textSecondary}`}
            >
              {String(stepNum).padStart(2, '0')}/{String(total).padStart(2, '0')}
            </span>
          </div>

          <span
            className={`hidden h-3 w-px shrink-0 sm:block ${isDarkChrome ? 'bg-white/[0.12]' : 'bg-black/[0.10]'}`}
            aria-hidden="true"
          />

          <span
            key={`${script.id}-${pb.status}-${idx}`}
            title={pb.rejection}
            className={`min-w-0 flex-1 truncate text-[12px] tracking-[-0.005em] transition-opacity duration-200 ${
              done ? (isDarkChrome ? 'text-[#6EE7B7]' : 'text-emerald-800') : textPrimary
            }`}
          >
            {headline}
          </span>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              data-action="toggle-automation-details"
              aria-expanded={automationPlayerExpanded}
              aria-label={automationPlayerExpanded ? '收起步骤详情' : '展开步骤详情'}
              title={automationPlayerExpanded ? '收起详情' : '展开详情'}
              onClick={onToggleExpand}
              className={playerIconBtnClass}
            >
              {automationPlayerExpanded ? (
                <ChevronUp className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
            </button>
            <button
              type="button"
              data-action="replay-automation"
              aria-label="重播自动化剧本"
              title="重播"
              onClick={onReplay}
              className={playerIconBtnClass}
            >
              <RotateCcw className="size-3" />
            </button>
            <button
              type="button"
              data-action="close-automation-player"
              aria-label="关闭演播条"
              title="关闭"
              onClick={onClosePlayer}
              className={playerIconBtnClass}
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>

        {automationPlayerExpanded && (
          <div
            data-slot="automation-player-details"
            className={`border-t px-3.5 pt-2.5 pb-3 ${hairlineBorder}`}
          >
            <div className={`flex items-center gap-1.5 text-[11px] ${textSecondary}`}>
              <Zap className={`size-3 shrink-0 ${accentText}`} aria-hidden="true" />
              <span className="truncate">触发条件：{script.trigger}</span>
            </div>
            <ol className="mt-2 space-y-1">
              {script.steps.map((step, i) => {
                const st = resolveStepStatus(pb.status, pb.currentStepIndex, i)
                const rowBg =
                  st === 'running'
                    ? hud.itemActive
                    : st === 'done'
                      ? isDarkChrome
                        ? 'bg-white/[0.025]'
                        : 'bg-black/[0.025]'
                      : 'opacity-50 lg:opacity-100'
                return (
                  <li
                    key={step.id}
                    data-automation-step-id={step.id}
                    data-automation-step-status={st}
                    className={`rounded-xl px-2.5 py-1.5 transition-colors ${rowBg}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {st === 'done' ? (
                          <span
                            className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full ${
                              isDarkChrome
                                ? 'bg-[#6EE7B7]/15 text-[#6EE7B7]'
                                : 'bg-emerald-600/12 text-emerald-800'
                            }`}
                            aria-label="已完成"
                          >
                            <Check className="size-2.5 stroke-[2.75]" />
                          </span>
                        ) : st === 'running' ? (
                          <span
                            className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full ${
                              isDarkChrome ? 'bg-[#DFC293]/18' : 'bg-[#8B6B43]/15'
                            }`}
                            aria-hidden="true"
                          >
                            <span
                              className={`size-1.5 animate-pulse rounded-full ${accentDotBg}`}
                            />
                          </span>
                        ) : (
                          <span
                            className={`inline-flex size-4 shrink-0 items-center justify-center font-mono text-[10px] tabular-nums ${textMuted}`}
                          >
                            0{i + 1}
                          </span>
                        )}
                        <span
                          className={`truncate text-[12px] ${
                            st === 'running'
                              ? `font-medium ${textPrimary}`
                              : st === 'done'
                                ? textPrimary
                                : textSecondary
                          }`}
                        >
                          {step.label}
                        </span>
                      </div>
                      {st === 'running' && (
                        <span
                          className={`shrink-0 text-[10px] font-medium tracking-wider ${accentText}`}
                        >
                          执行中
                        </span>
                      )}
                    </div>
                    <p className={`mt-0.5 pl-6 text-[11px] leading-snug ${textSecondary}`}>
                      {step.detail}
                    </p>
                  </li>
                )
              })}
            </ol>
          </div>
        )}

        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] ${isDarkChrome ? 'bg-white/[0.04]' : 'bg-black/[0.05]'}`}
          aria-hidden="true"
        >
          <div
            className={`h-full transition-[width] duration-500 ease-out ${
              done
                ? isDarkChrome
                  ? 'bg-gradient-to-r from-[#6EE7B7]/60 to-[#6EE7B7]'
                  : 'bg-emerald-600'
                : isDarkChrome
                  ? 'bg-gradient-to-r from-[#DFC293]/45 via-[#DFC293] to-[#E5CCA3]'
                  : 'bg-gradient-to-r from-[#8B6B43]/50 to-[#8B6B43]'
            }`}
            style={{ width: `${barPct}%` }}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 top-24 z-30 flex flex-col items-center gap-2 px-3 lg:top-4 lg:px-4">
      {focusedRoomName && !isVilla && (
        <div data-slot="focused-room-pill">
          <button
            type="button"
            data-action="reset-panoramic"
            onClick={onResetPanoramic}
            className={`pointer-events-auto inline-flex min-h-[34px] items-center gap-2 rounded-full px-4 py-1.5 text-[12px] font-medium ${hud.veil}`}
          >
            <MapPin className={`size-3.5 shrink-0 ${accentText}`} />
            <span>当前聚焦：{focusedRoomName}</span>
            <span className="text-[11px] opacity-35" aria-hidden="true">
              ·
            </span>
            <span className={`font-medium ${accentText}`}>返回全景</span>
          </button>
        </div>
      )}
      {renderPlayer()}
      {actionToast && (
        <div
          data-slot="spatial-action-toast"
          role="status"
          aria-live="polite"
          className={`max-w-[90vw] truncate rounded-full px-4 py-1.5 text-[12px] font-medium lg:max-w-[540px] ${hud.veil}`}
        >
          <span className={`mr-1.5 ${accentText}`} aria-hidden="true">
            ✦
          </span>
          <span>{actionToast.text}</span>
        </div>
      )}
      {inStage4LightingZone && !focusedRoomName && !actionToast && !activePlayerScript && (
        <div
          data-slot="mobile-climate-strip"
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium tabular-nums lg:hidden ${hud.veil}`}
        >
          <span>
            {timePreset.label} · {weatherPreset.label} {weatherPreset.outdoorTempC}°C
          </span>
          <span className="opacity-35" aria-hidden="true">
            →
          </span>
          <span className={accentText}>室内 {weatherPreset.indoorTempC.toFixed(1)}°C</span>
          <span className="opacity-35" aria-hidden="true">
            ·
          </span>
          <span className={textSecondary}>{weatherPreset.humidityPct}%</span>
        </div>
      )}
    </div>
  )
}

export function SelectedPointCard({
  point,
  roomName,
  isVilla,
  chrome,
  onOpenProposal,
  onClose,
}: {
  point: Twin3dOutboundPointSelected
  roomName: string | null
  isVilla: boolean
  chrome: HomeChrome
  onOpenProposal: () => void
  onClose: () => void
}) {
  const { hud, isDarkChrome, textPrimary, textSecondary } = chrome
  return (
    <div
      data-slot="selected-point-card"
      className="pointer-events-none fixed inset-x-0 bottom-36 z-30 flex justify-center px-4 lg:bottom-11"
    >
      <div
        className={`pointer-events-auto flex max-w-[360px] items-center gap-3 rounded-2xl px-4 py-2.5 ${hud.veil}`}
      >
        <div className="min-w-0 flex-1">
          <p className={`truncate text-[13px] font-medium ${textPrimary}`}>
            {point.productName || point.deviceLabel || '智能设备点位'}
          </p>
          <p className={`truncate text-[11.5px] ${textSecondary}`}>
            {point.roomName || roomName || (isVilla ? '独栋别墅空间' : '改善三居空间')}
            {point.categoryName ? ` · ${point.categoryName}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenProposal}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] font-medium ${hud.cta}`}
        >
          <span>查看方案</span>
          <ArrowRight className="size-3" />
        </button>
        <button
          type="button"
          aria-label="关闭点位卡片"
          onClick={onClose}
          className={`fm-hud-item inline-flex size-6 shrink-0 items-center justify-center rounded-full ${textSecondary} ${
            isDarkChrome ? 'hover:bg-white/[0.10]' : 'hover:bg-black/[0.08]'
          }`}
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  )
}
