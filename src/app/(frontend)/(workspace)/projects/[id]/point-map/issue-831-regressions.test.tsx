// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

import { SheetView } from '@/board/canvas/layers'
import type { BoardDoc, SheetObj } from '@/board/core/types'
import { formatReadableSheetName, isHashLikeSheetName } from '@/lib/point-scene'

import { rescaleSheetToAspect } from './sheet-aspect'

const ROOT = process.cwd()
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8')

describe('Issue #831 点位编辑页比例防变形、hash 标题美化与规范底图 1:1 切图', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.restoreAllMocks()
  })

  it('1) rescaleSheetToAspect 校正非方形原图并等比映射点位/灯带/区域（rx/ry 零漂移）', () => {
    const doc: BoardDoc = {
      objects: [
        {
          kind: 'sheet',
          id: 'sh-el-1',
          sheetId: 'sheet-1',
          name: 'c519c063a71f9da651ca2e68bf99b150',
          x: 0,
          y: 0,
          w: 1200,
          h: 800,
          fileId: 'f1',
          mmPerUnit: null,
        },
        {
          kind: 'symbol',
          id: 'pt-1',
          symbolId: 'switch-1',
          x: 600, // rx = 0.5
          y: 400, // ry = 0.5
          angle: 0,
          code: 'K1',
          sizeCm: null,
          real: false,
          data: {
            deviceType: 'switch-1',
            path: [
              { x: 300, y: 200 }, // rx = 0.25, ry = 0.25
              { x: 900, y: 600 }, // rx = 0.75, ry = 0.75
            ],
          },
        },
        {
          kind: 'area',
          id: 'ar-1',
          x: 120, // rx = 0.1
          y: 80, // ry = 0.1
          w: 480, // rw = 0.4
          h: 320, // rh = 0.4
          poly: [
            { x: 120, y: 80 },
            { x: 600, y: 80 },
            { x: 600, y: 400 },
          ],
          name: '客厅',
          areaType: 'living',
        },
      ],
    }

    // 真实正方形户型图（1000×1000），原画板被拉扁成 1200×800
    const healedSquare = rescaleSheetToAspect(doc, 'sheet-1', 1000, 1000)!
    expect(healedSquare).not.toBeNull()
    const sh = healedSquare.objects.find((o) => o.kind === 'sheet') as SheetObj
    expect(sh.w).toBe(1200)
    expect(sh.h).toBe(1200)

    const pt = healedSquare.objects.find((o) => o.kind === 'symbol')!
    if (pt.kind === 'symbol') {
      expect(pt.x / sh.w).toBeCloseTo(0.5, 4)
      expect(pt.y / sh.h).toBeCloseTo(0.5, 4)
      const pathPts = pt.data.path as { x: number; y: number }[]
      expect(pathPts[0]!.x / sh.w).toBeCloseTo(0.25, 4)
      expect(pathPts[0]!.y / sh.h).toBeCloseTo(0.25, 4)
      expect(pathPts[1]!.x / sh.w).toBeCloseTo(0.75, 4)
      expect(pathPts[1]!.y / sh.h).toBeCloseTo(0.75, 4)
    }

    const ar = healedSquare.objects.find((o) => o.kind === 'area')!
    if (ar.kind === 'area') {
      expect(ar.x / sh.w).toBeCloseTo(0.1, 4)
      expect(ar.y / sh.h).toBeCloseTo(0.1, 4)
      expect(ar.w / sh.w).toBeCloseTo(0.4, 4)
      expect(ar.h / sh.h).toBeCloseTo(0.4, 4)
      expect(ar.poly?.[2]).toEqual({ x: 600, y: 600 })
    }

    // 比例已一致（误差 ≤ 4%）时不重复改写
    expect(rescaleSheetToAspect(healedSquare, 'sheet-1', 1000, 1000)).toBeNull()
  })

  it('2) SheetView 与 export.ts 强制 preserveAspectRatio="xMidYMid meet"，且原始 hash 标题美化为可读名称', async () => {
    expect(isHashLikeSheetName('c519c063a71f9da651ca2e68bf99b150')).toBe(true)
    expect(isHashLikeSheetName('一层平面图')).toBe(false)
    expect(formatReadableSheetName('c519c063a71f9da651ca2e68bf99b150', 0)).toBe('一层平面图')
    expect(formatReadableSheetName('主卧层', 1)).toBe('主卧层')

    const sheet: SheetObj = {
      kind: 'sheet',
      id: 's1',
      sheetId: 'sheet-1',
      name: 'c519c063a71f9da651ca2e68bf99b150',
      x: 0,
      y: 0,
      w: 1200,
      h: 800,
      fileId: 'f1',
      mmPerUnit: null,
    }
    await act(async () => {
      root.render(
        <svg>
          <SheetView
            s={sheet}
            sheetIndex={0}
            href="/api/media/file/plan.png"
            opacity={0.8}
            titleColor="#333"
          />
        </svg>,
      )
    })
    const img = container.querySelector('image')
    expect(img?.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet')
    expect(container.querySelector('text')?.textContent).toBe('一层平面图')

    expect(read('src/board/canvas/export.ts')).toContain('preserveAspectRatio="xMidYMid meet"')
    expect(read('src/board/canvas/export.ts')).not.toContain('preserveAspectRatio="none"')
  })

  it('3) 编辑页已配准规范底图切原图时不隐藏点位，且支持免费「对齐墙体」调用 /point-map/realign', () => {
    const editorSrc = read(
      'src/app/(frontend)/(workspace)/projects/[id]/point-map/point-map-editor.tsx',
    )
    expect(editorSrc).toContain('session.activeBackdrop.wallAligned !== true')
    expect(editorSrc).toContain('rescaleSheetToAspect(')

    const sessionSrc = read(
      'src/app/(frontend)/(workspace)/projects/[id]/point-map/use-point-map-session.tsx',
    )
    expect(sessionSrc).toContain('/point-map/realign')
    expect(sessionSrc).toContain('实墙已 1:1 对齐，点位精准保留')

    const toolbarSrc = read(
      'src/app/(frontend)/(workspace)/projects/[id]/point-map/editor-toolbar.tsx',
    )
    expect(toolbarSrc).toContain('point-map-realign-wall-button')
    expect(toolbarSrc).toContain('point-map-backdrop-toggle')
  })
})
