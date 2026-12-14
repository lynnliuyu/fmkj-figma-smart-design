'use client'

import { useCallback, useEffect, useState } from 'react'

import { DEFAULT_SYMBOL_SIZE } from '../core/symbols'
import type { ViewSettings } from '../core/types'

export const VIEW_SETTINGS_STORAGE_KEY = 'fmkj:board:view:v1'

export type ViewSettingsPatch = Omit<Partial<ViewSettings>, 'layers'> & {
  layers?: Partial<ViewSettings['layers']>
}

export const DEFAULT_VIEW: ViewSettings = {
  grid: true,
  rulers: true,
  labels: false,
  symbolStyle: 'plan',
  // 图标风格缺省就是今天的彩色图标；旧视图没有这个字段，读出来也是它
  iconStyle: 'default',
  symbolSize: DEFAULT_SYMBOL_SIZE,
  sheetOpacity: 0.72,
  sheetStyle: 'cad',
  layers: { sheet: true, area: true, shape: true, symbol: true },
  coverageMode: 'selected',
  overlays: { 'display-effects': true },
}

export function mergeViewSettings(base: ViewSettings, patch: ViewSettingsPatch): ViewSettings {
  return {
    ...base,
    ...patch,
    layers: { ...base.layers, ...patch.layers },
    overlays: { ...base.overlays, ...patch.overlays },
  }
}

export function parseStoredViewSettings(raw: string | null): ViewSettings {
  if (!raw) return DEFAULT_VIEW
  try {
    const saved = JSON.parse(raw) as Partial<ViewSettings> | null
    if (!saved || typeof saved !== 'object') return DEFAULT_VIEW
    const { coverage: legacyCoverage, ...overlays } = saved.overlays ?? {}
    const mode = saved.coverageMode
    const coverageMode =
      mode === 'all' || mode === 'selected' || mode === 'off'
        ? mode
        : legacyCoverage === true && overlays['display-effects'] !== undefined
          ? 'all'
          : DEFAULT_VIEW.coverageMode
    const savedLayers = saved.layers && typeof saved.layers === 'object' ? saved.layers : undefined
    return {
      ...DEFAULT_VIEW,
      ...saved,
      layers: {
        sheet:
          typeof savedLayers?.sheet === 'boolean' ? savedLayers.sheet : DEFAULT_VIEW.layers.sheet,
        area: typeof savedLayers?.area === 'boolean' ? savedLayers.area : DEFAULT_VIEW.layers.area,
        shape:
          typeof savedLayers?.shape === 'boolean' ? savedLayers.shape : DEFAULT_VIEW.layers.shape,
        symbol:
          typeof savedLayers?.symbol === 'boolean'
            ? savedLayers.symbol
            : DEFAULT_VIEW.layers.symbol,
      },
      coverageMode,
      overlays: { ...DEFAULT_VIEW.overlays, ...overlays },
    }
  } catch {
    /* 忽略损坏的设置 */
    return DEFAULT_VIEW
  }
}

/** 视图设置存在本机（按浏览器记住），不写进图纸 */
export function useViewSettings() {
  const [view, setView] = useState<ViewSettings>(DEFAULT_VIEW)
  useEffect(() => {
    try {
      setView(parseStoredViewSettings(localStorage.getItem(VIEW_SETTINGS_STORAGE_KEY)))
    } catch {
      /* 存储不可用时保持默认设置 */
    }
  }, [])
  const update = useCallback(
    (patch: ViewSettingsPatch | ((prev: ViewSettings) => ViewSettingsPatch)) => {
      setView((v) => {
        const resolved = typeof patch === 'function' ? patch(v) : patch
        const next = mergeViewSettings(v, resolved)
        try {
          localStorage.setItem(VIEW_SETTINGS_STORAGE_KEY, JSON.stringify(next))
        } catch {
          /* 存储不可用时只在本次生效 */
        }
        return next
      })
    },
    [],
  )
  return [view, update] as const
}
