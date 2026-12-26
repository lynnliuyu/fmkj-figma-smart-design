'use client'

import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/Stack'
import {
  ArrowRight,
  Box,
  ChevronDown,
  Cloud,
  CloudRain,
  CloudSnow,
  Footprints,
  Pause,
  Play,
  Smartphone,
  Sun,
  VolumeX,
} from 'lucide-react'
import Link from 'next/link'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

import { DesktopBackButton } from '@/components/desktop-back-button'
import { APP_NAME } from '@/lib/brand'

import { TIMES, formatSolarHour, resolveSolarPeriod, type SolarTimePreset } from './solar-time'
import { SolarTimePopover, STANDARD_SCENE_OPTIONS } from './solar-time-popover'
import { HOME_DEMOS, type HomeDemoId } from './villa-stage-data'

export { TIMES }
export const SCENES = STANDARD_SCENE_OPTIONS

export const WEATHER = [
  { id: 'clear', label: '晴', detail: '澄澈天光 · 物理日影清晰投射', icon: Sun },
  { id: 'cloudy', label: '阴', detail: '柔光漫射 · 建筑质感柔和舒展', icon: Cloud },
  { id: 'rain', label: '雨', detail: '雨幕微光 · 室外湿度与天光联动', icon: CloudRain },
  { id: 'snow', label: '雪', detail: '飘雪冬境 · 室内暖意对比升温', icon: CloudSnow },
] as const

export type WeatherOption = (typeof WEATHER)[number]

/** 天气一键循环：晴 → 阴 → 雨 → 雪 → 晴 */
export function nextWeather(current: WeatherOption): WeatherOption {
  const index = WEATHER.findIndex((option) => option.id === current.id)
  return WEATHER[(index + 1) % WEATHER.length]
}

function useOutsideDismiss(
  open: boolean,
  setOpen: (next: boolean) => void,
  triggerRef: React.RefObject<HTMLElement | null>,
  panelRef: React.RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      const path = event.composedPath()
      if (!path.includes(triggerRef.current!) && !path.includes(panelRef.current!)) {
        setOpen(false)
      }
    }
    const frame = triggerRef.current?.closest('main')?.querySelector('iframe')?.contentDocument
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    frame?.addEventListener('pointerdown', outside, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      frame?.removeEventListener('pointerdown', outside, true)
    }
  }, [open, panelRef, setOpen, triggerRef])
}

export function SmartControlRailButton({
  open,
  onToggle,
}: {
  open: boolean
  onToggle: () => void
}) {
  return (
    <section className="gallery-picker" data-picker="smart">
      <button
        type="button"
        className="gallery-select"
        data-action="smart-control-toggle"
        aria-expanded={open}
        aria-label={open ? '收起智控面板' : '展开智控面板'}
        onClick={onToggle}
      >
        <Smartphone aria-hidden className="size-3.5" strokeWidth={1.6} data-icon="smartphone" />
        <strong>智控</strong>
        <ChevronDown aria-hidden className="size-3" strokeWidth={1.5} />
      </button>
    </section>
  )
}

export function SolarTimePicker({
  solarHour,
  onPresetSelect,
  onSolarChange,
  onSolarChangeEnd,
  open: controlledOpen,
  onOpenChange,
}: {
  solarHour: number
  onPresetSelect: (preset: SolarTimePreset) => void
  onSolarChange: (hour: number) => void
  onSolarChangeEnd: (hour: number) => void
  open?: boolean
  onOpenChange?: (next: boolean) => void
}) {
  const [internalOpen, setInternalOpen] = useState(false)
  const open = controlledOpen ?? internalOpen
  const setOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(open) : next
    if (controlledOpen === undefined) setInternalOpen(resolved)
    onOpenChange?.(resolved)
  }
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const listId = useId()
  const period = resolveSolarPeriod(solarHour)
  const timeText = formatSolarHour(solarHour)
  const PeriodIcon = period.icon

  useOutsideDismiss(open, setOpen, trigger, panel)

  useEffect(() => {
    if (!open) return
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
  }, [open])

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  return (
    <section className="gallery-picker" data-picker="time">
      <button
        ref={trigger}
        type="button"
        className="gallery-select"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            setOpen(true)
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
          listRef={list}
          panelRef={panel}
          panelClassName="gallery-menu gallery-solar-popover"
          spectrumClassName="gallery-solar-spectrum"
          listClassName="gallery-solar-presets"
          listAriaLabel="时间"
          onPresetSelect={onPresetSelect}
          onSolarChange={onSolarChange}
          onSolarChangeEnd={onSolarChangeEnd}
          onClose={close}
          onPanelKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              close()
            }
          }}
        />
      )}
    </section>
  )
}

/**
 * 顶栏无框「天气」：点击即按 晴 → 阴 → 雨 → 雪 循环切换，不再弹出下拉菜单。
 * 纯细线图标 + 文字，无展开箭头。
 */
export function WeatherCycleButton({
  weather,
  onCycle,
}: {
  weather: WeatherOption
  onCycle: () => void
}) {
  const Icon = weather.icon
  const next = nextWeather(weather)
  return (
    <button
      type="button"
      className="gallery-weather"
      data-weather-cycle={weather.id}
      aria-label={`天气：${weather.label}，点击切换为${next.label}`}
      title="点击切换天气"
      onClick={onCycle}
    >
      <small aria-hidden>天气</small>
      <Icon aria-hidden className="size-3.5" strokeWidth={1.5} />
      <strong aria-hidden>{weather.label}</strong>
    </button>
  )
}

/** 顶栏一线无框「演示」：纯图标 + 文字，播放中以主色与呼吸点提示（#579） */
export function PlaybackButton({ playing, onToggle }: { playing: boolean; onToggle: () => void }) {
  const Icon = playing ? Pause : Play
  const label = playing ? '暂停播放' : '自动播放'
  return (
    <button
      type="button"
      className="gallery-play"
      aria-label={label}
      title={label}
      aria-pressed={playing}
      onClick={onToggle}
    >
      {playing ? (
        <i aria-hidden className="gallery-play-pulse" />
      ) : (
        <Icon aria-hidden className="size-3" fill="currentColor" strokeWidth={1.5} />
      )}
      <strong aria-hidden>{playing ? '暂停' : '演示'}</strong>
    </button>
  )
}

/** 顶栏一线无框「漫游」：第一人称 6 幕智能生活沉浸体验入口（#667） */
export function FirstPersonTourButton({
  active,
  onToggle,
}: {
  active: boolean
  onToggle: () => void
}) {
  const label = active ? '退出第一人称漫游' : '第一人称漫游'
  return (
    <button
      type="button"
      className="gallery-play gallery-tour"
      data-action="first-person-tour-toggle"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onToggle}
    >
      {active ? (
        <i aria-hidden className="gallery-play-pulse" />
      ) : (
        <Footprints aria-hidden className="size-3.5" strokeWidth={1.6} />
      )}
      <strong aria-hidden>{active ? '退出' : '漫游'}</strong>
    </button>
  )
}

/** 顶栏极简无框氛围背景音乐开关（#626）：播放态呈现 3 条极柔和微动声波条，静音/待机态呈现简约静音细线图标 */
export function AmbientAudioButton({
  playing,
  muted,
  onToggle,
}: {
  playing: boolean
  muted: boolean
  onToggle: () => void
}) {
  const label = playing ? '静音背景音乐' : '开启背景音乐'
  const state = playing ? 'playing' : muted ? 'muted' : 'standby'
  return (
    <button
      type="button"
      className="gallery-audio"
      data-ambient-audio-toggle="true"
      data-audio-state={state}
      aria-label={label}
      title={label}
      aria-pressed={playing}
      onClick={onToggle}
    >
      {playing ? (
        <i aria-hidden className="gallery-audio-bars">
          <i className="gallery-audio-bar" />
          <i className="gallery-audio-bar" />
          <i className="gallery-audio-bar" />
        </i>
      ) : (
        <VolumeX aria-hidden className="size-3.5" strokeWidth={1.5} />
      )}
    </button>
  )
}

/**
 * 纯净 3D 沉浸展示页顶栏（#809）：左段品牌 + 户型，
 * 中段居中时间 / 天气 / 演示 / 漫游 / 智控 / 音乐，
 * 右段仅保留唯一 1 个克制高对比胶囊行动按钮：
 * - 网页端：「开启我的旅程」→ `/home`
 * - Electron 桌面端：「进入工作台」→ `/projects`
 */
export function GalleryHeader({
  demo,
  onDemo,
  desktopAllowed,
  children,
}: {
  demo: HomeDemoId
  onDemo: (demo: HomeDemoId) => void
  desktopAllowed: boolean
  /** 顶栏中段：时间 / 天气 / 演示 / 漫游 / 智控 / 音乐 */
  children?: ReactNode
}) {
  return (
    <header className="gallery-header" data-slot="gallery-topbar">
      <section className="gallery-topbar-start">
        <DesktopBackButton tone="gallery" iconOnly fallbackHref="/home" />
        <HStack vAlign="center" gap={1.5} className="gallery-brand">
          <Box aria-hidden className="gallery-brand-mark size-4" strokeWidth={1.5} />
          <Heading level={1} weight="semibold" className="gallery-brand-title">
            {APP_NAME}
          </Heading>
        </HStack>

        <nav aria-label="切换样板" className="gallery-demos">
          {HOME_DEMOS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className="gallery-demo"
              aria-pressed={id === demo}
              data-demo-select={id}
              onClick={() => onDemo(id)}
            >
              {label}
            </button>
          ))}
        </nav>
      </section>

      {children}

      <HStack vAlign="center" gap={0} className="gallery-header-actions">
        {desktopAllowed ? (
          <Link href="/projects" className="gallery-cta-pill" data-action="enter-workbench">
            进入工作台
            <ArrowRight aria-hidden className="size-3.5" strokeWidth={1.75} />
          </Link>
        ) : (
          <Link href="/home" className="gallery-cta-pill" data-action="enter-home">
            开启我的旅程
            <ArrowRight aria-hidden className="size-3.5" strokeWidth={1.75} />
          </Link>
        )}
      </HStack>
    </header>
  )
}
