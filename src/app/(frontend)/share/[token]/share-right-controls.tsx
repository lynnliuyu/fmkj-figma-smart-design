'use client'

import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import {
  formatSolarHour,
  resolveSolarPeriod,
  type SolarTimePreset,
} from '@/components/home-stage/solar-time'
import {
  SolarTimePopover,
  STANDARD_SCENE_OPTIONS,
  type StandardSceneOption,
} from '@/components/home-stage/solar-time-popover'

export const SHARE_SCENES = STANDARD_SCENE_OPTIONS
export type ShareSceneOption = StandardSceneOption

export interface ShareRightControlsProps {
  disabled: boolean
  hidden: boolean
  solarHour: number
  scene: ShareSceneOption
  smartOpen: boolean
  onToggleSmartPanel: () => void
  onCloseSmartPanel: () => void
  onPresetTime: (preset: SolarTimePreset) => void
  onSolarChange: (hour: number) => void
  onSolarChangeEnd: (hour: number) => void
  onSceneSelect: (scene: ShareSceneOption) => void
}

/**
 * 右侧边缘无框控制列（仅 3D 态显示，与新版官网首页 #595 100% 视觉与交互统一）：
 * - 上段右对齐无框「智控 <」与「时间 <」（点击向左弹出互斥浮层）；
 * - 下段以极细分隔 + 淡眉标「场景」直接常驻纵排展示 5 套标准全屋场景，取消折叠浮层；
 * - 支持 Esc 关闭、点外部或 iframe 关闭，右侧报价抽屉打开时整列平滑隐退并置 `inert`。
 */
export function ShareRightControls({
  disabled,
  hidden,
  solarHour,
  scene,
  smartOpen,
  onToggleSmartPanel,
  onCloseSmartPanel,
  onPresetTime,
  onSolarChange,
  onSolarChangeEnd,
  onSceneSelect,
}: ShareRightControlsProps) {
  const [timeOpen, setTimeOpen] = useState(false)
  const railRef = useRef<HTMLFieldSetElement>(null)
  const smartTriggerRef = useRef<HTMLButtonElement>(null)
  const timeTriggerRef = useRef<HTMLButtonElement>(null)
  const timeListRef = useRef<HTMLUListElement>(null)
  const timeListId = useId()

  const period = resolveSolarPeriod(solarHour)
  const timeText = formatSolarHour(solarHour)
  const PeriodIcon = period.icon

  // 抽屉打开导致右侧列隐退时，同步关闭展开的浮层
  useEffect(() => {
    if (hidden) setTimeOpen(false)
  }, [hidden])

  // 智控面板打开时互斥收起时间浮层
  useEffect(() => {
    if (smartOpen) setTimeOpen(false)
  }, [smartOpen])

  // 点击外部或 iframe、以及全局 Esc 关闭时间浮层或智控面板
  useEffect(() => {
    if (hidden || (!timeOpen && !smartOpen)) return
    const handleOutside = (event: Event) => {
      if (!timeOpen) return
      const path = event.composedPath()
      if (railRef.current && !path.includes(railRef.current)) {
        setTimeOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        const target = timeOpen ? timeTriggerRef.current : smartTriggerRef.current
        setTimeOpen(false)
        if (smartOpen) onCloseSmartPanel()
        target?.focus()
      }
    }
    const frame = railRef.current?.closest('main')?.querySelector('iframe')?.contentDocument
    if (timeOpen) {
      document.addEventListener('pointerdown', handleOutside, true)
      document.addEventListener('focusin', handleOutside, true)
      frame?.addEventListener('pointerdown', handleOutside, true)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true)
      document.removeEventListener('focusin', handleOutside, true)
      document.removeEventListener('keydown', handleKeyDown)
      frame?.removeEventListener('pointerdown', handleOutside, true)
    }
  }, [hidden, timeOpen, smartOpen, onCloseSmartPanel])

  useEffect(() => {
    if (timeOpen) {
      timeListRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
    }
  }, [timeOpen])

  const closeTimeAndFocus = () => {
    setTimeOpen(false)
    timeTriggerRef.current?.focus()
  }

  return (
    <fieldset
      ref={railRef}
      disabled={disabled}
      inert={hidden}
      aria-label="智控、时间与场景"
      aria-hidden={hidden || undefined}
      data-slot="share-right-controls"
      data-hidden={hidden ? 'true' : 'false'}
      className="share-right-rail"
    >
      <section className="share-rail-actions">
        {/* 智控（全屋智控面板开关，与官网首页右侧纵列 100% 对齐） */}
        <section className="share-rail-item" data-picker="smart-panel">
          <button
            ref={smartTriggerRef}
            type="button"
            className="share-rail-trigger"
            data-action="toggle-smart-panel"
            aria-pressed={smartOpen}
            aria-label={smartOpen ? '收起全屋智控' : '展开全屋智控'}
            onClick={() => {
              setTimeOpen(false)
              onToggleSmartPanel()
            }}
          >
            <small>全屋</small>
            <SlidersHorizontal aria-hidden className="size-3.5" strokeWidth={1.5} />
            <strong>智控</strong>
            <ChevronDown aria-hidden className="size-3" strokeWidth={1.5} />
          </button>
        </section>

        {/* 时间（24h 连续日照轨迹 + 4 时段快捷项） */}
        <section className="share-rail-item" data-picker="time">
          <button
            ref={timeTriggerRef}
            type="button"
            className="share-rail-trigger"
            aria-haspopup="listbox"
            aria-expanded={timeOpen}
            aria-controls={timeOpen ? timeListId : undefined}
            onClick={() => {
              onCloseSmartPanel()
              setTimeOpen((prev) => !prev)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault()
                onCloseSmartPanel()
                setTimeOpen(true)
              }
            }}
          >
            <small>时间</small>
            <PeriodIcon aria-hidden className="size-3.5" strokeWidth={1.5} />
            <strong className="tabular-nums">
              {timeText}
              <em>{period.label}</em>
            </strong>
            <ChevronDown aria-hidden className="size-3" strokeWidth={1.5} />
          </button>

          {timeOpen && (
            <SolarTimePopover
              solarHour={solarHour}
              listId={timeListId}
              listRef={timeListRef}
              panelClassName="share-rail-popover share-rail-solar-popover"
              spectrumClassName="share-solar-spectrum"
              listClassName="share-popover-list share-solar-presets"
              listAriaLabel="时间时段"
              onPresetSelect={onPresetTime}
              onSolarChange={onSolarChange}
              onSolarChangeEnd={onSolarChangeEnd}
              onClose={closeTimeAndFocus}
            />
          )}
        </section>
      </section>

      {/* 场景（#595 常驻展开 5 套标准全屋场景，取消折叠浮层） */}
      <section className="share-rail-item share-scenes" data-picker="scene" data-slot="scene-rail">
        <i aria-hidden className="share-scenes-rule" />
        <small className="share-scenes-heading" aria-hidden="true">
          场景
        </small>
        <nav aria-label="全屋场景" className="share-scene-list" data-slot="scene-list">
          {SHARE_SCENES.map((option) => {
            const active = option.id === scene.id
            return (
              <button
                key={option.id}
                type="button"
                className="share-scene-btn"
                data-value={option.id}
                data-scene-id={option.sceneId}
                aria-pressed={active}
                title={option.summary}
                onClick={() => {
                  setTimeOpen(false)
                  onSceneSelect(option)
                }}
              >
                <strong>{option.label}</strong>
              </button>
            )
          })}
        </nav>
      </section>
    </fieldset>
  )
}
