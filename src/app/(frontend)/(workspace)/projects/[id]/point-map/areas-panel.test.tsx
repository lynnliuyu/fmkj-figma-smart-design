// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AreaAnalysis } from '@/lib/area-analysis'
import type { AreaInfo, SheetInfo } from '@/lib/point-scene'

import { AreasPanel } from './editor-panels'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

function mount(node: React.ReactNode) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root!.render(node)
  })
  return container
}

afterEach(() => {
  if (root) {
    act(() => {
      root!.unmount()
    })
    root = null
  }
  if (container) {
    container.remove()
    container = null
  }
})

const sheet: SheetInfo = {
  id: 's1',
  elementId: 'el-s1',
  index: 0,
  name: '一层平面图',
  x: 0,
  y: 0,
  width: 1000,
  height: 800,
  fileId: null,
  url: null,
  missing: false,
}

const makeArea = (id: string, name: string, areaType: AreaInfo['areaType']): AreaInfo => ({
  id,
  name,
  areaType,
  sheetId: 's1',
  x: 0,
  y: 0,
  width: 200,
  height: 200,
  poly: null,
})

const makeAnalysis = (
  area: AreaInfo,
  total: number,
  score: number,
  missingCount: number,
): AreaAnalysis => ({
  areaId: area.id,
  areaIds: [area.id],
  name: area.name,
  areaType: area.areaType,
  typeLabel: area.name,
  devices: [],
  total,
  met: [],
  missing: Array.from({ length: missingCount }, (_, i) => ({
    label: `缺项${i + 1}`,
    reason: '测试建议',
    level: 'recommended' as const,
  })),
  warnings: [],
  scenes: [],
  score,
})

describe('AreasPanel（Issue #628 回归：展示真实房间名称与点位数）', () => {
  it('渲染每个房间的真实名称、点位数、评分徽标与「有建议」提示，且不出现字面「点位数统计」', () => {
    const living = makeArea('a-living', '客厅', 'living')
    const master = makeArea('a-master', '主卧', 'bedroom')
    const bath = makeArea('a-bath', '客卫', 'bathroom')
    const analysis = new Map<string, AreaAnalysis>([
      [living.id, makeAnalysis(living, 12, 100, 0)],
      [master.id, makeAnalysis(master, 6, 75, 1)],
      [bath.id, makeAnalysis(bath, 0, 0, 2)],
    ])
    const onFocus = vi.fn()

    const host = mount(
      <AreasPanel
        sheets={[sheet]}
        areas={[living, master, bath]}
        analysis={analysis}
        unassigned={0}
        selectedAreaId={living.id}
        onAdd={vi.fn()}
        onFocus={onFocus}
        readOnly={false}
      />,
    )

    const text = host.textContent ?? ''
    expect(text).not.toContain('点位数统计')

    expect(text).toContain('客厅')
    expect(text).toContain('12 点')
    expect(text).toContain('100%')

    expect(text).toContain('主卧')
    expect(text).toContain('6 点')
    expect(text).toContain('75%')
    expect(text).toContain('卧室')

    expect(text).toContain('客卫')
    expect(text).toContain('0 点')
    expect(text).toContain('0%')
    expect(text).toContain('卫生间')

    // 仅存在非 optional 建议的房间才显示「有建议」
    const buttons = [...host.querySelectorAll('section button')]
    expect(buttons).toHaveLength(3)
    expect(buttons[0].textContent).not.toContain('有建议')
    expect(buttons[1].textContent).toContain('有建议')
    expect(buttons[2].textContent).toContain('有建议')
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true')

    act(() => {
      buttons[1].dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onFocus).toHaveBeenCalledWith('a-master')
  })

  it('无 roomInsights 分析数据时仍正常展示真实房间名称且不显示虚假 0% 徽标', () => {
    const study = makeArea('a-study', '南向大书房', 'study')
    const host = mount(
      <AreasPanel
        sheets={[sheet]}
        areas={[study]}
        analysis={new Map()}
        unassigned={0}
        selectedAreaId={null}
        onAdd={vi.fn()}
        onFocus={vi.fn()}
        readOnly
      />,
    )

    const text = host.textContent ?? ''
    expect(text).not.toContain('点位数统计')
    expect(text).toContain('南向大书房')
    expect(text).toContain('书房')
    expect(text).not.toContain('0%')
  })
})
