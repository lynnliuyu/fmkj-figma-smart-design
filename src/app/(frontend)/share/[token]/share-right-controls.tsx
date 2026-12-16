'use client'

import { ChevronDown, Smartphone } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'

import {
  formatSolarHour,
  resolveSolarPeriod,
  type SolarTimePreset,
} from '@/components/home-stage/solar-time'
import { SolarTimePopover } from '@/components/home-stage/solar-time-popover'

export interface ShareSolarTimePickerProps {
  solarHour: number
  disabled: boolean
  open: boolean
  onOpenChange: (next: boolean) => void
  onPresetSelect: (preset: SolarTimePreset) => void
  onSolarChange: (hour: number) => void
  onSolarChangeEnd: (hour: number) => void
}

/**
 * 顶栏居中无框「时间」日照轨迹选择器（与官网首页 `SolarTimePicker` 100% 视觉与交互统一）：
 * - 位于顶部居中控制条，与「天气」「3D | 2D」和谐同排；
 * - 向下展开 24h 连续日照滑条 + 4 时段快捷项，支持点外部/3D iframe/Esc 关闭，与全屋智控/抽屉互斥。
 */
export function ShareSolarTimePicker({
  solarHour,
  disabled,
  open,
  onOpenChange,
  onPresetSelect,
  onSolarChange,
  onSolarChangeEnd,
}: ShareSolarTimePickerProps) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()

  const period = resolveSolarPeriod(solarHour)
  const timeText = formatSolarHour(solarHour)
  const PeriodIcon = period.icon

  useEffect(() => {
    if (!open) return
    const handleOutside = (event: Event) => {
      const path = event.composedPath()
      if (!path.includes(triggerRef.current!) && !path.includes(panelRef.current!)) {
        onOpenChange(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onOpenChange(false)
        triggerRef.current?.focus()
      }
    }
    const frame = triggerRef.current?.closest('main')?.querySelector('iframe')?.contentDocument
    document.addEventListener('pointerdown', handleOutside, true)
    document.addEventListener('focusin', handleOutside, true)
    document.addEventListener('keydown', handleKeyDown)
    frame?.addEventListener('pointerdown', handleOutside, true)
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true)
      document.removeEventListener('focusin', handleOutside, true)
      document.removeEventListener('keydown', handleKeyDown)
      frame?.removeEventListener('pointerdown', handleOutside, true)
    }
  }, [open, onOpenChange])

  useEffect(() => {
    if (open) {
      listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
    }
  }, [open])

  const closeAndFocus = () => {
    onOpenChange(false)
    triggerRef.current?.focus()
  }

  return (
    <section className="share-time-picker" data-picker="time">
      <button
        ref={triggerRef}
        type="button"
        className="share-time-btn"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => onOpenChange(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            onOpenChange(true)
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

      {open && (
        <SolarTimePopover
          solarHour={solarHour}
          listId={listId}
          listRef={listRef}
          panelRef={panelRef}
          panelClassName="share-rail-popover share-solar-popover"
          spectrumClassName="share-solar-spectrum"
          listClassName="share-popover-list share-solar-presets"
          listAriaLabel="时间时段"
          onPresetSelect={onPresetSelect}
          onSolarChange={onSolarChange}
          onSolarChangeEnd={onSolarChangeEnd}
          onClose={closeAndFocus}
          onPanelKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              closeAndFocus()
            }
          }}
        />
      )}
    </section>
  )
}

export interface ShareRightControlsProps {
  disabled: boolean
  hidden: boolean
  smartOpen: boolean
  onToggleSmartPanel: () => void
}

/**
 * 右侧极简无框「全屋 智控」入口（仅 3D 态显示，与官网首页官方显示 100% 对齐）：
 * - 已彻底移除右侧外部「时间」与「场景」列表（时间位于顶栏居中，场景内置于钛金属 iPhone 三生态内）；
 * - 展开钛金属 iPhone（`smartOpen === true`）或打开右侧报价抽屉时整列平滑隐退并置 `inert`，确保零遮挡、零叠字。
 */
export function ShareRightControls({
  disabled,
  hidden,
  smartOpen,
  onToggleSmartPanel,
}: ShareRightControlsProps) {
  return (
    <fieldset
      disabled={disabled}
      inert={hidden}
      aria-label="全屋智控"
      aria-hidden={hidden || undefined}
      data-slot="share-right-controls"
      data-hidden={hidden ? 'true' : 'false'}
      className="share-right-rail"
    >
      <section className="share-rail-actions">
        <section className="share-rail-item" data-picker="smart-panel">
          <button
            type="button"
            className="share-rail-trigger"
            data-action="toggle-smart-panel"
            aria-expanded={smartOpen}
            aria-pressed={smartOpen}
            aria-label={smartOpen ? '收起全屋智控' : '展开全屋智控'}
            onClick={onToggleSmartPanel}
          >
            <small>全屋</small>
            <Smartphone aria-hidden className="size-3.5" strokeWidth={1.6} data-icon="smartphone" />
            <strong>智控</strong>
            <ChevronDown aria-hidden className="size-3" strokeWidth={1.5} />
          </button>
        </section>
      </section>
    </fieldset>
  )
}
