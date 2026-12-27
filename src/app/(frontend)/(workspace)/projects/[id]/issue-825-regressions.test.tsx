// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => vi.fn(),
}))

import { Overview2dLightbox } from './overview-2d-lightbox'
import { Overview2dStage } from './overview-2d-stage'
import { buildProjectVisualOverview, type OverviewFloorSheet } from './overview-summary'
import { OverviewVisualBoard } from './overview-visual-board'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ROOT = process.cwd()
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8')

const OFF_SHARE = {
  status: 'off' as const,
  active: false,
  hasPassword: false,
  expired: false,
  label: '未开启',
  detail: '',
}

function makeFloor(overrides?: Partial<OverviewFloorSheet>): OverviewFloorSheet {
  return {
    id: 'sheet-1',
    name: '1F 平面图',
    floorTag: '1F',
    url: '/api/media/file/std-legacy.png',
    standardizedUrl: '/api/media/file/std-legacy.png',
    originalUrl: '/api/media/file/orig.png',
    hasStandardizedBackdrop: true,
    wallAligned: null,
    width: 1280,
    height: 1308,
    mmPerUnit: null,
    hasTwin3d: false,
    pointCount: 2,
    areaCount: 0,
    points: [
      { id: 'p1', deviceType: 'downlight', code: 'L1', rx: 0.25, ry: 0.3 },
      { id: 'p2', deviceType: 'switch-1', code: 'K1', rx: 0.78, ry: 0.42 },
    ],
    areas: [],
    callouts: {
      left: [
        {
          key: 'type:downlight',
          side: 'left',
          count: 1,
          pointIds: ['p1'],
          deviceType: 'downlight',
          moduleKey: 'lighting',
          categoryName: '筒灯',
          categoryColor: '#d97706',
          anchorPointId: 'p1',
          anchorRx: 0.25,
          anchorRy: 0.3,
          product: null,
        },
      ],
      right: [
        {
          key: 'type:switch-1',
          side: 'right',
          count: 1,
          pointIds: ['p2'],
          deviceType: 'switch-1',
          moduleKey: 'switch',
          categoryName: '单开',
          categoryColor: '#2563eb',
          anchorPointId: 'p2',
          anchorRx: 0.78,
          anchorRy: 0.42,
          product: null,
        },
      ],
      totalGroups: 2,
    },
    ...overrides,
  }
}

describe('Issue #825 项目总览三项修复回归门禁', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    }
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
  })

  it('1) 右侧方案预览卡使用 flex-1 撑满齐底（主站 + Demo）', () => {
    const overviewSrc = read('src/app/(frontend)/(workspace)/projects/[id]/project-overview.tsx')
    expect(overviewSrc).toContain('h-auto min-h-[372px] flex-1 sm:h-auto lg:h-auto')
    expect(overviewSrc).not.toContain('h-[340px] sm:h-[360px] lg:h-[372px]')

    const demoCss = read('src/app/(frontend)/demo/demo-detail.css')
    expect(demoCss).toContain('flex: 1 1 0%;')
    expect(demoCss).toContain('height: auto;')
    expect(demoCss).toContain('min-height: 372px;')
  })

  it('2) Lightbox 改为真实布局宽度缩放（无 scale/will-change-transform 位图拉伸）并解除 planBox max-w 限宽', async () => {
    const floor = makeFloor()
    await act(async () => {
      root.render(
        <Overview2dLightbox
          open
          projectName="实测项目"
          floors={[floor]}
          selectedFloorId="sheet-1"
          onSelectFloor={() => {}}
          onClose={() => {}}
        />,
      )
    })

    const layer = container.querySelector('[data-slot="lightbox-transform-layer"]') as HTMLElement
    expect(layer).toBeTruthy()
    expect(layer.getAttribute('data-zoom-mode')).toBe('layout-width')
    expect(layer.className).not.toContain('will-change-transform')
    expect(layer.style.transform).not.toContain('scale(')
    const w1 = parseFloat(layer.style.width)

    const zoomIn = container.querySelector('[data-slot="lightbox-zoom-in"]') as HTMLButtonElement
    await act(async () => {
      zoomIn.click()
      zoomIn.click()
      zoomIn.click()
      zoomIn.click()
    })
    const w2 = parseFloat(layer.style.width)
    expect(w2).toBeCloseTo(w1 * 2, -1)
    expect(layer.style.transform).not.toContain('scale(')

    const planBox = container.querySelector('[data-slot="overview-2d-plan-box"]')
    expect(planBox?.className).toContain('max-w-none')

    // 确认卡片预览态 dim 已抬升清晰度
    await act(async () => {
      root.render(<Overview2dStage floor={floor} allowZoomTrigger={false} />)
    })
    const imgEl = container.querySelector('svg image')
    expect(Number(imgEl?.getAttribute('opacity'))).toBeGreaterThanOrEqual(0.9)
  })

  it('3) 存量未配准标准图暴露 wallAligned=null 并显示免费「对齐墙体」入口；已配准图隐藏该按钮', async () => {
    const legacyOverview = buildProjectVisualOverview({
      projectId: 'p-825',
      projectName: '测试项目',
      pointMap: {
        elements: [
          {
            id: 's1',
            type: 'image',
            x: 0,
            y: 0,
            width: 1280,
            height: 1308,
            fileId: 'f1',
            customData: {
              kind: 'sheet',
              sheetId: 'sheet-1',
              name: '1F',
              originalImageUrl: '/api/media/file/orig.png',
              standardizedImageUrl: '/api/media/file/std-legacy.png',
              activeBackdrop: 'standardized',
            },
          },
        ],
        files: {
          f1: { id: 'f1', mimeType: 'image/png', dataURL: '/api/media/file/std-legacy.png' },
        },
      },
      twin3d: null,
      quotes: [],
      contract: null,
      share: OFF_SHARE,
      twin3dEnabled: false,
    })
    expect(legacyOverview.floors[0]?.wallAligned).toBeNull()

    await act(async () => {
      root.render(
        <OverviewVisualBoard
          projectId="p-825"
          projectName="测试项目"
          summary={legacyOverview}
          readOnly={false}
        />,
      )
    })
    expect(container.querySelector('[data-slot="overview-realign-wall-btn"]')).toBeTruthy()

    const alignedOverview = {
      ...legacyOverview,
      floors: [{ ...legacyOverview.floors[0]!, wallAligned: true }],
    }
    await act(async () => {
      root.render(
        <OverviewVisualBoard
          projectId="p-825"
          projectName="测试项目"
          summary={alignedOverview}
          readOnly={false}
        />,
      )
    })
    expect(container.querySelector('[data-slot="overview-realign-wall-btn"]')).toBeNull()
  })
})
