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

function makeFloor(width: number, height: number): OverviewFloorSheet {
  return {
    id: 'sheet-1',
    name: '1F 平面图',
    floorTag: '1F',
    url: '/api/media/file/std-sheet-my58zfj0-original.png',
    standardizedUrl: '/api/media/file/std-sheet-my58zfj0-original.png',
    originalUrl: '/api/media/file/orig-plan.png',
    hasStandardizedBackdrop: true,
    width,
    height,
    mmPerUnit: null,
    hasTwin3d: false,
    pointCount: 2,
    areaCount: 0,
    points: [
      { id: 'p1', deviceType: 'downlight', code: 'L1', rx: 0.2, ry: 0.3 },
      { id: 'p2', deviceType: 'switch-1', code: 'K1', rx: 0.8, ry: 0.4 },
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
          anchorRx: 0.2,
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
          anchorRx: 0.8,
          anchorRy: 0.4,
          product: null,
        },
      ],
      totalGroups: 2,
    },
  }
}

describe('Issue #823 老板实盘三连反馈回归门禁', () => {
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

  it('1) 生产库同构 URL（https://fmkj.top/api/media/file/std-sheet-my58zfj0-original.png）被识别为合法标准复刻图', () => {
    const overview = buildProjectVisualOverview({
      projectId: '8cbbca56-4864-437d-a629-b0722def2da3',
      projectName: '实测-160平大横厅改造（Mr.Wang）',
      pointMap: {
        elements: [
          {
            id: 'el-sheet-1',
            type: 'image',
            x: 0,
            y: 0,
            width: 1174,
            height: 1200,
            fileId: 'file-1',
            customData: {
              kind: 'sheet',
              sheetId: 'sheet-1',
              name: '1F',
              activeBackdrop: 'standardized',
              originalImageUrl: 'https://fmkj.top/api/media/file/orig-160.png',
              standardizedImageUrl:
                'https://fmkj.top/api/media/file/std-sheet-my58zfj0-original.png',
            },
          },
        ],
        files: {
          'file-1': {
            id: 'file-1',
            mimeType: 'image/png',
            dataURL: 'https://fmkj.top/api/media/file/std-sheet-my58zfj0-original.png',
          },
        },
      },
      twin3d: null,
      quotes: [],
      contract: null,
      share: OFF_SHARE,
      twin3dEnabled: false,
    })

    const floor = overview.floors[0]!
    expect(floor.hasStandardizedBackdrop).toBe(true)
    expect(floor.standardizedUrl).toBe('/api/media/file/std-sheet-my58zfj0-original.png')
    expect(floor.url).toBe('/api/media/file/std-sheet-my58zfj0-original.png')
    expect(floor.originalUrl).toBe('/api/media/file/orig-160.png')
  })

  it('1) 规范复刻保存与点位图更新全链路强制动态渲染与缓存失效（防旧 RSC 快照）', () => {
    expect(read('src/lib/floorplan-standardize.ts')).toContain(
      'revalidatePath(`/projects/${projectId}`)',
    )
    expect(read('src/app/(frontend)/(workspace)/projects/[id]/point-map/data/route.ts')).toContain(
      'revalidatePath(`/projects/${id}`)',
    )
    expect(
      read('src/app/(frontend)/(workspace)/projects/[id]/point-map/use-point-map-session.tsx'),
    ).toMatch(/setAllowOriginalFallback\(false\)[\s\S]*?router\.refresh\(\)/)

    for (const rel of [
      'src/app/(frontend)/(workspace)/projects/[id]/page.tsx',
      'src/app/(frontend)/(workspace)/projects/[id]/point-map/page.tsx',
      'src/app/(frontend)/(workspace)/projects/[id]/proposal/page.tsx',
      'src/app/(frontend)/print/projects/[id]/proposal/page.tsx',
    ]) {
      expect(read(rel)).toContain("export const dynamic = 'force-dynamic'")
    }
    expect(read('src/components/workspace-shell.tsx')).toContain('prefetch={false}')
  })

  it('2) 方案书与打印工具栏解除 desktop-drag-region 拦截弹层点击，且弹窗按需挂载、print 异步触发', () => {
    const css = read('src/app/(frontend)/styles.css')
    for (const token of [
      'dialog,',
      "[role='dialog']",
      "[role='menu']",
      '[data-astryx-layer-root]',
      '.astryx-dropdown-menu',
      '.astryx-popover',
    ]) {
      expect(css).toContain(token)
    }

    const toolbar = read('src/components/print-toolbar.tsx')
    expect(toolbar).toContain('window.setTimeout(() => window.print(), 0)')
    expect(toolbar.indexOf('<PdfExportResultDialog')).toBeGreaterThan(
      toolbar.indexOf('desktop-print-toolbar'),
    )

    const picker = read('src/plugins/proposal/template-picker.tsx')
    expect(picker).toContain('{open ? (')
    expect(picker).toContain('data-no-drag="true"')

    const ws = read('src/app/(frontend)/(workspace)/projects/[id]/proposal/proposal-workspace.tsx')
    expect(ws).toContain('{shareOpen ? (')
    expect(ws).toContain('data-no-drag="true"')
  })

  it('3) 1174×1200 近正方形户型不再误触 max-w-md；真正瘦高竖图（≥1.35）仍温和限宽', async () => {
    await act(async () => {
      root.render(<Overview2dStage floor={makeFloor(1174, 1200)} allowZoomTrigger={false} />)
    })
    const squareBox = container.querySelector('[data-slot="overview-2d-plan-box"]')
    expect(squareBox?.className).toContain('max-w-[780px]')
    expect(squareBox?.className).not.toContain('max-w-md')

    await act(async () => {
      root.render(<Overview2dStage floor={makeFloor(600, 1200)} allowZoomTrigger={false} />)
    })
    const tallBox = container.querySelector('[data-slot="overview-2d-plan-box"]')
    expect(tallBox?.className).toContain('max-w-[540px]')
  })
})
