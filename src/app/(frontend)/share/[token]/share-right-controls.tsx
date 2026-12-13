'use client'

import { Badge } from '@astryxdesign/core/Badge'
import { Divider } from '@astryxdesign/core/Divider'
import { Slider } from '@astryxdesign/core/Slider'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import {
  Check,
  ChevronDown,
  Film,
  House,
  MoonStar,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import {
  SOLAR_MAX_HOUR,
  SOLAR_MIN_HOUR,
  SOLAR_STEP,
  TIMES,
  formatSolarHour,
  isDarkSolarTheme,
  resolveSolarPeriod,
  type SolarTimePreset,
} from '@/components/home-stage/solar-time'
import { STANDARD_TWIN3D_SCENES, type StandardTwin3dSceneSpec } from '@/lib/twin3d-standard-scenes'

const SCENE_ICONS: Record<StandardTwin3dSceneSpec['iconKey'], LucideIcon> = {
  home: House,
  sparkles: Sparkles,
  film: Film,
  moon: MoonStar,
  shield: ShieldCheck,
}

export const SHARE_SCENES = STANDARD_TWIN3D_SCENES.map((scene) => ({
  ...scene,
  icon: SCENE_ICONS[scene.iconKey],
}))

export type ShareSceneOption = (typeof SHARE_SCENES)[number]

const SOLAR_MARKS = [
  { value: 6, label: '06:00' },
  { value: 12, label: '12:00' },
  { value: 18, label: '18:00' },
  { value: 23.5, label: '23:30' },
]

type ActivePopover = 'time' | 'scene' | null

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
 * 右侧边缘无框控制列（仅 3D 态显示，与新版官网首页 #589 智控·时间·场景 三合一纵列对齐）：
 * - 垂直右对齐「智控」「时间（21:18 夜晚 ⌄）」与「场景（归家欢迎 ⌄）」；
 * - 点击「智控」切换 3D 智控面板并互斥收起时间/场景浮层；
 * - 支持 Esc 关闭、点外部或 iframe 关闭，右侧报价抽屉打开时平滑隐退。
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
  const [openPopover, setOpenPopover] = useState<ActivePopover>(null)
  const railRef = useRef<HTMLFieldSetElement>(null)
  const smartTriggerRef = useRef<HTMLButtonElement>(null)
  const timeTriggerRef = useRef<HTMLButtonElement>(null)
  const sceneTriggerRef = useRef<HTMLButtonElement>(null)
  const timeListRef = useRef<HTMLUListElement>(null)
  const sceneListRef = useRef<HTMLUListElement>(null)
  const timeListId = useId()
  const sceneListId = useId()

  const period = resolveSolarPeriod(solarHour)
  const isDark = isDarkSolarTheme(period.theme)
  const timeText = formatSolarHour(solarHour)
  const PeriodIcon = period.icon
  const SceneIcon = scene.icon

  // 抽屉打开导致右侧列隐退时，同步关闭展开的浮层
  useEffect(() => {
    if (hidden) setOpenPopover(null)
  }, [hidden])

  // 智控面板打开时互斥收起时间/场景浮层
  useEffect(() => {
    if (smartOpen) setOpenPopover(null)
  }, [smartOpen])

  // 点击外部或 iframe、以及全局 Esc 关闭浮层或智控面板
  useEffect(() => {
    if (hidden || (!openPopover && !smartOpen)) return
    const handleOutside = (event: Event) => {
      if (!openPopover) return
      const path = event.composedPath()
      if (railRef.current && !path.includes(railRef.current)) {
        setOpenPopover(null)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        const target =
          openPopover === 'time'
            ? timeTriggerRef.current
            : openPopover === 'scene'
              ? sceneTriggerRef.current
              : smartTriggerRef.current
        setOpenPopover(null)
        if (smartOpen) onCloseSmartPanel()
        target?.focus()
      }
    }
    const frame = railRef.current?.closest('main')?.querySelector('iframe')?.contentDocument
    if (openPopover) {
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
  }, [hidden, openPopover, smartOpen, onCloseSmartPanel])

  useEffect(() => {
    if (openPopover === 'time') {
      timeListRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
    } else if (openPopover === 'scene') {
      sceneListRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
    }
  }, [openPopover])

  const closeAndFocus = (which: 'time' | 'scene') => {
    setOpenPopover(null)
    if (which === 'time') timeTriggerRef.current?.focus()
    else sceneTriggerRef.current?.focus()
  }

  return (
    <fieldset
      ref={railRef}
      disabled={disabled}
      aria-label="智控、时间与场景"
      aria-hidden={hidden || undefined}
      data-slot="share-right-controls"
      data-hidden={hidden ? 'true' : 'false'}
      className="share-right-rail"
    >
      {/* 智控（全屋智控面板开关，与 #589 首页右侧三合一纵列对齐） */}
      <section className="share-rail-item" data-picker="smart-panel">
        <button
          ref={smartTriggerRef}
          type="button"
          className="share-rail-trigger"
          data-action="toggle-smart-panel"
          aria-pressed={smartOpen}
          aria-label="全屋智控"
          onClick={() => {
            setOpenPopover(null)
            onToggleSmartPanel()
          }}
        >
          <small>全屋</small>
          <SlidersHorizontal aria-hidden className="size-3.5" strokeWidth={1.5} />
          <strong>智控</strong>
        </button>
      </section>

      {/* 时间（24h 连续日照轨迹 + 4 时段快捷项） */}
      <section className="share-rail-item" data-picker="time">
        <button
          ref={timeTriggerRef}
          type="button"
          className="share-rail-trigger"
          aria-haspopup="listbox"
          aria-expanded={openPopover === 'time'}
          aria-controls={openPopover === 'time' ? timeListId : undefined}
          onClick={() => {
            onCloseSmartPanel()
            setOpenPopover((prev) => (prev === 'time' ? null : 'time'))
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault()
              onCloseSmartPanel()
              setOpenPopover('time')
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

        {openPopover === 'time' && (
          <section
            data-slot="solar-time-popover"
            className="share-rail-popover share-rail-solar-popover"
          >
            <VStack gap={3} padding={1.5}>
              <HStack vAlign="center" hAlign="between" gap={2}>
                <VStack gap={0.5}>
                  <Text type="supporting" color="secondary" weight="medium">
                    24h 日照轨迹
                  </Text>
                  <Text type="large" weight="semibold" hasTabularNumbers>
                    {timeText}
                  </Text>
                </VStack>
                <Badge variant={isDark ? 'blue' : 'orange'} label={period.label} />
              </HStack>

              <VStack gap={1.5} className="pb-3">
                <i aria-hidden className="share-solar-spectrum" />
                <Slider
                  label="日照时间"
                  isLabelHidden
                  value={solarHour}
                  min={SOLAR_MIN_HOUR}
                  max={SOLAR_MAX_HOUR}
                  step={SOLAR_STEP}
                  formatValue={formatSolarHour}
                  valueDisplay="none"
                  marks={SOLAR_MARKS}
                  onChange={(val: number) => onSolarChange(val)}
                  onChangeEnd={(val: number) => onSolarChangeEnd(val)}
                />
              </VStack>
            </VStack>

            <Divider />

            <ul
              ref={timeListRef}
              id={timeListId}
              className="share-popover-list share-solar-presets"
              role="listbox"
              aria-label="时间时段"
            >
              {TIMES.map((option, index) => (
                <li
                  key={option.id}
                  role="option"
                  tabIndex={-1}
                  data-value={option.id}
                  aria-selected={option.id === period.id}
                  onClick={() => {
                    closeAndFocus('time')
                    onPresetTime(option)
                  }}
                  onKeyDown={(event) => {
                    const { key } = event
                    if (key === 'Escape') closeAndFocus('time')
                    else if (key === 'Enter' || key === ' ') event.currentTarget.click()
                    else if (key === 'ArrowUp' || key === 'ArrowDown') {
                      const step = key === 'ArrowUp' ? -1 : 1
                      const next = (index + step + TIMES.length) % TIMES.length
                      const options =
                        timeListRef.current?.querySelectorAll<HTMLElement>('[role="option"]')
                      options?.[next]?.focus()
                    } else return
                    event.preventDefault()
                  }}
                >
                  <option.icon aria-hidden size={16} strokeWidth={1.6} />
                  <Text type="label" color="inherit">
                    {option.label}
                  </Text>
                  <Text
                    type="code"
                    size="sm"
                    color="secondary"
                    hasTabularNumbers
                    className="ms-auto text-[11px]"
                  >
                    {formatSolarHour(option.solarHour)}
                  </Text>
                  {option.id === period.id && <Check aria-hidden size={14} strokeWidth={2} />}
                </li>
              ))}
            </ul>
          </section>
        )}
      </section>

      {/* 场景（5 套标准全屋场景） */}
      <section className="share-rail-item" data-picker="scene">
        <button
          ref={sceneTriggerRef}
          type="button"
          className="share-rail-trigger"
          aria-haspopup="listbox"
          aria-expanded={openPopover === 'scene'}
          aria-controls={openPopover === 'scene' ? sceneListId : undefined}
          onClick={() => {
            onCloseSmartPanel()
            setOpenPopover((prev) => (prev === 'scene' ? null : 'scene'))
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault()
              onCloseSmartPanel()
              setOpenPopover('scene')
            }
          }}
        >
          <small>场景</small>
          <SceneIcon aria-hidden className="size-3.5" strokeWidth={1.5} />
          <strong>{scene.label}</strong>
          <ChevronDown aria-hidden className="size-3" strokeWidth={1.5} />
        </button>

        {openPopover === 'scene' && (
          <ul
            ref={sceneListRef}
            id={sceneListId}
            data-slot="scene-popover"
            className="share-rail-popover share-popover-list"
            role="listbox"
            aria-label="全屋场景"
          >
            {SHARE_SCENES.map((option, index) => (
              <li
                key={option.id}
                role="option"
                tabIndex={-1}
                data-value={option.id}
                aria-selected={option.id === scene.id}
                onClick={() => {
                  closeAndFocus('scene')
                  onSceneSelect(option)
                }}
                onKeyDown={(event) => {
                  const { key } = event
                  if (key === 'Escape') closeAndFocus('scene')
                  else if (key === 'Enter' || key === ' ') event.currentTarget.click()
                  else if (key === 'ArrowUp' || key === 'ArrowDown') {
                    const step = key === 'ArrowUp' ? -1 : 1
                    const next = (index + step + SHARE_SCENES.length) % SHARE_SCENES.length
                    const options =
                      sceneListRef.current?.querySelectorAll<HTMLElement>('[role="option"]')
                    options?.[next]?.focus()
                  } else return
                  event.preventDefault()
                }}
              >
                <option.icon aria-hidden size={16} strokeWidth={1.6} />
                <Text type="label" color="inherit">
                  {option.label}
                </Text>
                {option.id === scene.id && <Check aria-hidden size={14} strokeWidth={2} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </fieldset>
  )
}
