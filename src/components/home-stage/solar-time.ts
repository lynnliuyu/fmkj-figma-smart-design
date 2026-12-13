import { Moon, Sun, Sunrise, Sunset, type LucideIcon } from 'lucide-react'

import type { Twin3dStudioTheme } from '@/lib/twin3d-payload'

export const SOLAR_MIN_HOUR = 6.0
export const SOLAR_MAX_HOUR = 23.5
export const SOLAR_STEP = 0.1

export type SolarTimeId = 'dawn' | 'day' | 'sunset' | 'night'

export interface SolarTimePreset {
  id: SolarTimeId
  label: string
  icon: LucideIcon
  theme: Twin3dStudioTheme
  solarHour: number
  logDetail: string
}

export const TIMES: readonly SolarTimePreset[] = [
  {
    id: 'day',
    label: '日间',
    icon: Sun,
    theme: 'sunny',
    solarHour: 11.2,
    logDetail: '自然天光漫射 · 室内主灯节能待机',
  },
  {
    id: 'sunset',
    label: '黄昏',
    icon: Sunset,
    theme: 'sunset',
    solarHour: 17.6,
    logDetail: '斜阳掠过客厅 · 暖色氛围灯带预热',
  },
  {
    id: 'night',
    label: '夜晚',
    icon: Moon,
    theme: 'night',
    solarHour: 21.3,
    logDetail: '入夜自动亮灯 · 3000K 归家暖光模式',
  },
  {
    id: 'dawn',
    label: '晨曦',
    icon: Sunrise,
    theme: 'mist',
    solarHour: 6.4,
    logDetail: '东向晨光轻启 · 窗帘柔光唤醒',
  },
] as const

export const DEFAULT_SOLAR_PRESET: SolarTimePreset = TIMES[2]

export function clampSolarHour(hour: number): number {
  if (!Number.isFinite(hour)) return DEFAULT_SOLAR_PRESET.solarHour
  const clamped = Math.min(SOLAR_MAX_HOUR, Math.max(SOLAR_MIN_HOUR, hour))
  return Math.round(clamped * 100) / 100
}

export function formatSolarHour(hour: number): string {
  const safe = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : DEFAULT_SOLAR_PRESET.solarHour
  const totalMinutes = Math.round(safe * 60) % (24 * 60)
  const hh = Math.floor(totalMinutes / 60)
  const mm = totalMinutes % 60
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

export function themeFromSolarHour(hour: number): Twin3dStudioTheme {
  const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : DEFAULT_SOLAR_PRESET.solarHour
  if (h >= 6.0 && h < 8.8) return 'mist'
  if (h >= 8.8 && h < 16.4) return 'sunny'
  if (h >= 16.4 && h < 19.3) return 'sunset'
  return 'night'
}

export function isDarkSolarTheme(theme: Twin3dStudioTheme): boolean {
  return theme === 'night' || theme === 'sunset'
}

export function resolveSolarPeriod(hour: number): SolarTimePreset {
  const theme = themeFromSolarHour(hour)
  switch (theme) {
    case 'mist':
      return TIMES[3]
    case 'sunny':
      return TIMES[0]
    case 'sunset':
      return TIMES[1]
    case 'night':
    default:
      return TIMES[2]
  }
}
