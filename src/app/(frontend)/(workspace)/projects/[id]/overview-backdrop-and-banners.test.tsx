// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { Overview2dStage } from './overview-2d-stage'
import { buildProjectVisualOverview, type OverviewFloorSheet } from './overview-summary'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function makeFloorSheetScene({
  activeBackdrop,
  standardizedImageUrl,
  standardizedFileId,
  originalImageUrl,
}: {
  activeBackdrop: 'original' | 'standardized'
  standardizedImageUrl?: string
  standardizedFileId?: string
  originalImageUrl?: string
}) {
  return {
    elements: [
      {
        id: 'el-sheet-1',
        type: 'image',
        x: 0,
        y: 0,
        width: 1000,
        height: 800,
        fileId: 'file-orig-1',
        customData: {
          kind: 'sheet',
          sheetId: 'sheet-1',
          name: '1F',
          activeBackdrop,
          ...(standardizedImageUrl ? { standardizedImageUrl } : {}),
          ...(standardizedFileId ? { standardizedFileId } : {}),
          ...(originalImageUrl ? { originalImageUrl } : {}),
        },
      },
    ],
    files: {
      'file-orig-1': {
        id: 'file-orig-1',
        mimeType: 'image/png',
        dataURL: '/api/media/file/orig-plan.png',
      },
      ...(standardizedFileId
        ? {
            [standardizedFileId]: {
              id: standardizedFileId,
              mimeType: 'image/png',
              dataURL: '/api/media/file/std-from-file.png',
            },
          }
        : {}),
    },
  }
}

const OFF_SHARE = {
  status: 'off' as const,
  active: false,
  hasPassword: false,
  expired: false,
  label: '未开启',
  detail: '',
}

describe('项目概览标准复刻图优先 & 底部服务横幅贴底 (#817 追加项 3 & 4)', () => {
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

  it('点位图切过原图对比（activeBackdrop=original）时，概览仍优先返回标准复刻图并提供可切换原图', () => {
    const overview = buildProjectVisualOverview({
      projectId: 'proj-1',
      projectName: '测试项目',
      pointMap: makeFloorSheetScene({
        activeBackdrop: 'original',
        originalImageUrl: '/api/media/file/orig-plan.png',
        standardizedImageUrl: '/api/media/file/std-plan.png',
      }),
      twin3d: null,
      quotes: [],
      contract: null,
      share: OFF_SHARE,
      twin3dEnabled: false,
    })

    expect(overview.floors).toHaveLength(1)
    const floor = overview.floors[0]!
    expect(floor.url).toBe('/api/media/file/std-plan.png')
    expect(floor.standardizedUrl).toBe('/api/media/file/std-plan.png')
    expect(floor.originalUrl).toBe('/api/media/file/orig-plan.png')
    expect(floor.hasStandardizedBackdrop).toBe(true)
  })

  it('仅存在 standardizedFileId（或 standardizedImageUrl 非法）时，回退到 standardizedFileUrl', () => {
    const overview = buildProjectVisualOverview({
      projectId: 'proj-1',
      projectName: '测试项目',
      pointMap: makeFloorSheetScene({
        activeBackdrop: 'original',
        standardizedImageUrl: 'https://evil.example/hijack.png',
        standardizedFileId: 'file-std-1',
        originalImageUrl: '/api/media/file/orig-plan.png',
      }),
      twin3d: null,
      quotes: [],
      contract: null,
      share: OFF_SHARE,
      twin3dEnabled: false,
    })

    const floor = overview.floors[0]!
    expect(floor.url).toBe('/api/media/file/std-from-file.png')
    expect(floor.standardizedUrl).toBe('/api/media/file/std-from-file.png')
    expect(floor.originalUrl).toBe('/api/media/file/orig-plan.png')
    expect(floor.hasStandardizedBackdrop).toBe(true)
  })

  it('无标准复刻图的老项目标记 hasStandardizedBackdrop=false，并渲染温和「去规范复刻」提示', async () => {
    const overview = buildProjectVisualOverview({
      projectId: 'proj-old',
      projectName: '老项目',
      pointMap: makeFloorSheetScene({
        activeBackdrop: 'original',
      }),
      twin3d: null,
      quotes: [],
      contract: null,
      share: OFF_SHARE,
      twin3dEnabled: false,
    })

    const rawFloor = overview.floors[0]!
    expect(rawFloor.url).toBe('/api/media/file/orig-plan.png')
    expect(rawFloor.hasStandardizedBackdrop).toBe(false)

    await act(async () => {
      root.render(
        <Overview2dStage
          floor={rawFloor}
          standardizeHref="/projects/proj-old/point-map?sheet=sheet-1"
          allowZoomTrigger={false}
        />,
      )
    })

    const hint = container.querySelector('[data-slot="overview-raw-floorplan-hint"]')
    expect(hint?.textContent).toContain('当前为原始户型图')
    const link = container.querySelector<HTMLAnchorElement>(
      '[data-slot="overview-raw-floorplan-link"]',
    )
    expect(link?.getAttribute('href')).toBe('/projects/proj-old/point-map?sheet=sheet-1')
  })

  it('标准复刻图与 demo 未标图（undefined）均不显示原始图提示，且支持原图切换', async () => {
    const stdFloor: OverviewFloorSheet = {
      id: 'sheet-1',
      name: '1F',
      floorTag: '1F',
      url: '/api/media/file/std-plan.png',
      standardizedUrl: '/api/media/file/std-plan.png',
      originalUrl: '/api/media/file/orig-plan.png',
      hasStandardizedBackdrop: true,
      width: 1000,
      height: 800,
      mmPerUnit: null,
      hasTwin3d: false,
      pointCount: 0,
      areaCount: 0,
      points: [],
      areas: [],
      callouts: { left: [], right: [], totalGroups: 0 },
    }

    await act(async () => {
      root.render(<Overview2dStage floor={stdFloor} allowZoomTrigger={false} />)
    })
    expect(container.querySelector('[data-slot="overview-raw-floorplan-hint"]')).toBeNull()
    expect(
      container.querySelector('image')?.getAttribute('href') ??
        container.querySelector('img')?.getAttribute('src'),
    ).toBe('/api/media/file/std-plan.png')

    await act(async () => {
      root.render(
        <Overview2dStage floor={stdFloor} backdropMode="original" allowZoomTrigger={false} />,
      )
    })
    expect(
      container.querySelector('image')?.getAttribute('href') ??
        container.querySelector('img')?.getAttribute('src'),
    ).toBe('/api/media/file/orig-plan.png')

    const demoFloor: OverviewFloorSheet = {
      ...stdFloor,
      standardizedUrl: undefined,
      originalUrl: undefined,
      hasStandardizedBackdrop: undefined,
      url: '/demo-plans/demo.png',
    }
    await act(async () => {
      root.render(<Overview2dStage floor={demoFloor} allowZoomTrigger={false} />)
    })
    expect(container.querySelector('[data-slot="overview-raw-floorplan-hint"]')).toBeNull()
  })

  it('quotes / project-overview / proposal-workspace 三页底部服务横幅组均使用 flex-1 + mt-auto 沉稳贴底', () => {
    const rootDir = process.cwd()
    for (const [rel, expectedClass] of [
      [
        'src/app/(frontend)/(workspace)/projects/[id]/quotes/page.tsx',
        'mt-auto flex flex-col gap-3 pt-8',
      ],
      [
        'src/app/(frontend)/(workspace)/projects/[id]/project-overview.tsx',
        'mt-auto flex flex-col gap-3 pt-8',
      ],
      [
        'src/app/(frontend)/(workspace)/projects/[id]/proposal/proposal-workspace.tsx',
        'mt-auto flex flex-col gap-3 pt-10 print:hidden',
      ],
    ] as const) {
      const source = readFileSync(path.join(rootDir, rel), 'utf8')
      expect(source).toContain('flex-1')
      expect(source).toContain('data-slot="page-bottom-service-banners"')
      expect(source).toContain(expectedClass)
    }
  })
})
