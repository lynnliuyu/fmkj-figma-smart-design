// @vitest-environment happy-dom
import * as React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement('img', { src, alt, className }),
}))

import { auditIgnoreStorageKey } from '@/lib/point-map-audit'
import { SHEET } from '@/lib/sheet-spec'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { createDomHarness } from '@/test-utils/commerce-fixtures'

import { Twin3dPointsDrawer } from './twin-3d-points-drawer'

const dom = createDomHarness()

function makePayload(withConflict: boolean): EeveeProjectTwinPayload {
  return {
    projectId: 'proj-3d-audit',
    projectName: '静安豪庭 3D',
    sheet: { id: 'sh-1', name: '一层', width: SHEET.width, height: SHEET.height, x: 0, y: 0 },
    areas: [
      {
        id: 'a1',
        name: '客厅',
        areaType: 'living',
        x: 0,
        y: 0,
        width: SHEET.width,
        height: SHEET.height,
      },
    ],
    points: withConflict
      ? [
          {
            id: 'pt-door-sw',
            code: 'K1',
            deviceType: 'switch-2',
            rx: 1900 / 10000,
            ry: 420 / 8000,
            areaId: 'a1',
            productName: 'Aqara 零火双键开关',
          },
          {
            id: 'pt-light',
            code: 'L1',
            deviceType: 'ceiling-light',
            rx: 5000 / 10000,
            ry: 4000 / 8000,
            areaId: 'a1',
            productName: '客厅吸顶灯',
          },
          {
            id: 'pt-ap',
            code: 'N1',
            deviceType: 'ac-router',
            rx: 8000 / 10000,
            ry: 6000 / 8000,
            areaId: 'a1',
            productName: 'AC 路由',
          },
          {
            id: 'pt-radar',
            code: 'S1',
            deviceType: 'motion-sensor',
            rx: 5200 / 10000,
            ry: 4200 / 8000,
            areaId: 'a1',
            productName: '人体存在雷达',
          },
        ]
      : [
          {
            id: 'pt-ap',
            code: 'N1',
            deviceType: 'ac-router',
            rx: 5000 / 10000,
            ry: 4000 / 8000,
            areaId: 'a1',
            productName: 'AC 路由',
          },
          {
            id: 'pt-radar',
            code: 'S1',
            deviceType: 'motion-sensor',
            rx: 6000 / 10000,
            ry: 4000 / 8000,
            areaId: 'a1',
            productName: '人体存在雷达',
          },
        ],
    shell: {
      walls: [
        { id: 'w-n', start: [0, 0], end: [10000, 0], thickness: 200, type: 'exterior' },
        { id: 'w-e', start: [10000, 0], end: [10000, 8000], thickness: 200, type: 'exterior' },
        { id: 'w-s', start: [10000, 8000], end: [0, 8000], thickness: 200, type: 'exterior' },
        { id: 'w-w', start: [0, 8000], end: [0, 0], thickness: 200, type: 'exterior' },
      ],
      openings: [
        {
          id: 'door-1',
          wallId: 'w-n',
          type: 'entry_door',
          offsetAlongWall: 2000,
          width: 960,
          hingeAt: 'start',
          swingSide: 'right',
          openAngleDeg: 90,
        },
      ],
      rooms: withConflict
        ? [
            {
              id: 'r1',
              name: '客厅',
              type: 'living',
              polygon: [
                [0, 0],
                [10000, 0],
                [10000, 8000],
                [0, 8000],
              ],
            },
          ]
        : [],
      furniture: [],
    },
  }
}

beforeEach(() => {
  window.localStorage.clear()
  dom.mount()
})

afterEach(() => {
  dom.unmount()
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('Issue #768 · 3D「点位」抽屉顶部 1 行安静避坑体检摘要与聚焦联动', () => {
  it('无冲突时仅在「点位」抽屉顶部显示 1 行安静「体检 ✓」且不抢镜', () => {
    const payload = makePayload(false)
    dom.renderSync(
      <Twin3dPointsDrawer
        projectId="proj-3d-audit"
        isFinalized={false}
        payload={payload}
        points={payload.points ?? []}
        areaNameById={new Map([['a1', '客厅']])}
        selectedPointId={null}
        selectedPoint={null}
        onSelectPoint={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    const summary = dom.slot('twin3d-audit-summary')
    expect(summary).not.toBeNull()
    expect(summary?.getAttribute('data-audit-status')).toBe('clean')
    expect(summary?.textContent).toContain('体检 ✓')
    expect(dom.slot('twin3d-audit-list')).toBeNull()
  })

  it('有冲突时展示折叠摘要，展开点击联动聚焦对应 3D 点位且忽略持久化同步', () => {
    const payload = makePayload(true)
    const onSelectPoint = vi.fn()
    dom.renderSync(
      <Twin3dPointsDrawer
        projectId="proj-3d-audit"
        isFinalized={false}
        payload={payload}
        points={payload.points ?? []}
        areaNameById={new Map([['a1', '客厅']])}
        selectedPointId={null}
        selectedPoint={null}
        onSelectPoint={onSelectPoint}
        onClose={vi.fn()}
      />,
    )

    const summary = dom.slot('twin3d-audit-summary')!
    expect(summary.getAttribute('data-audit-status')).toBe('error')
    expect(summary.textContent).toContain('1 阻塞')

    // 默认折叠不占空间，点击展开
    expect(dom.slot('twin3d-audit-list')).toBeNull()
    dom.clickSlot('twin3d-audit-summary-toggle')
    const list = dom.slot('twin3d-audit-list')!
    expect(list).not.toBeNull()

    // 点击门弧冲突条目 -> 联动聚焦 3D 点位 pt-door-sw，且不破坏原列表 button[data-point-id]
    const doorItem = list.querySelector('[data-audit-finding-id="door-swing:pt-door-sw:door-1"]')!
    expect(doorItem).not.toBeNull()
    dom.click(doorItem.querySelector<HTMLButtonElement>('[data-slot="twin3d-audit-focus"]'))
    expect(onSelectPoint).toHaveBeenCalledWith('pt-door-sw')

    // 确认原有列表按钮 data-point-id 仍唯一对应点位清单行
    expect(dom.container.querySelectorAll('button[data-point-id="pt-door-sw"]').length).toBe(1)

    // 点击忽略后持久化到 localStorage
    dom.click(doorItem.querySelector<HTMLButtonElement>('[data-slot="twin3d-audit-ignore"]'))
    expect(window.localStorage.getItem(auditIgnoreStorageKey('proj-3d-audit'))).toContain(
      'door-swing:pt-door-sw:door-1',
    )
    expect(
      dom.container.querySelector('[data-audit-finding-id="door-swing:pt-door-sw:door-1"]'),
    ).toBeNull()
  })
})
