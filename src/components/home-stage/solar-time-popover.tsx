'use client'

import { Badge } from '@astryxdesign/core/Badge'
import { Divider } from '@astryxdesign/core/Divider'
import { Slider } from '@astryxdesign/core/Slider'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { Check, Film, House, MoonStar, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react'
import type { KeyboardEvent, RefObject } from 'react'

import { STANDARD_TWIN3D_SCENES, type StandardTwin3dSceneSpec } from '@/lib/twin3d-standard-scenes'

import {
  SOLAR_MAX_HOUR,
  SOLAR_MIN_HOUR,
  SOLAR_STEP,
  TIMES,
  formatSolarHour,
  isDarkSolarTheme,
  resolveSolarPeriod,
  type SolarTimePreset,
} from './solar-time'

const SCENE_ICONS: Record<StandardTwin3dSceneSpec['iconKey'], LucideIcon> = {
  home: House,
  sparkles: Sparkles,
  film: Film,
  moon: MoonStar,
  shield: ShieldCheck,
}

export const STANDARD_SCENE_OPTIONS = STANDARD_TWIN3D_SCENES.map((scene) => ({
  ...scene,
  icon: SCENE_ICONS[scene.iconKey],
}))

export type StandardSceneOption = (typeof STANDARD_SCENE_OPTIONS)[number]

export const SOLAR_MARKS = [
  { value: 6, label: '06:00' },
  { value: 12, label: '12:00' },
  { value: 18, label: '18:00' },
  { value: 23.5, label: '23:30' },
]

export function SolarTimePopover({
  solarHour,
  listId,
  listRef,
  panelRef,
  panelClassName,
  spectrumClassName,
  listClassName,
  listAriaLabel,
  onPresetSelect,
  onSolarChange,
  onSolarChangeEnd,
  onClose,
  onPanelKeyDown,
}: {
  solarHour: number
  listId: string
  listRef: RefObject<HTMLUListElement | null>
  panelRef?: RefObject<HTMLElement | null>
  panelClassName: string
  spectrumClassName: string
  listClassName: string
  listAriaLabel: string
  onPresetSelect: (preset: SolarTimePreset) => void
  onSolarChange: (hour: number) => void
  onSolarChangeEnd: (hour: number) => void
  onClose: () => void
  onPanelKeyDown?: (event: KeyboardEvent<HTMLElement>) => void
}) {
  const period = resolveSolarPeriod(solarHour)
  const isDark = isDarkSolarTheme(period.theme)
  const timeText = formatSolarHour(solarHour)

  return (
    <section
      ref={panelRef}
      data-slot="solar-time-popover"
      className={panelClassName}
      onKeyDown={onPanelKeyDown}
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
          <i aria-hidden className={spectrumClassName} />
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
        ref={listRef}
        id={listId}
        className={listClassName}
        role="listbox"
        aria-label={listAriaLabel}
      >
        {TIMES.map((option, index) => (
          <li
            key={option.id}
            role="option"
            tabIndex={-1}
            data-value={option.id}
            aria-selected={option.id === period.id}
            onClick={() => {
              onClose()
              onPresetSelect(option)
            }}
            onKeyDown={(event) => {
              const { key } = event
              if (key === 'Escape') onClose()
              else if (key === 'Enter' || key === ' ') event.currentTarget.click()
              else if (key === 'ArrowUp' || key === 'ArrowDown') {
                const step = key === 'ArrowUp' ? -1 : 1
                const next = (index + step + TIMES.length) % TIMES.length
                listRef.current?.querySelectorAll<HTMLElement>('[role="option"]')[next]?.focus()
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
  )
}
