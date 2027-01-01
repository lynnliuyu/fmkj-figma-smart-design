// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}))
vi.mock('../quotes/actions', () => ({
  syncQuoteFromPointMap: vi.fn(),
}))

import { SheetView } from '@/board/canvas/layers'
import { useBoardHistory } from '@/board/core/history'
import type { BoardDoc, BoardFile, SheetObj } from '@/board/core/types'
import { decodeScene } from '@/board/packs/smart-home/codec'
import { formatReadableSheetName, isHashLikeSheetName, type StoredScene } from '@/lib/point-scene'

import { rescaleSheetToAspect } from './sheet-aspect'
import { usePointMapSession } from './use-point-map-session'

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
    expect(formatReadableSheetName('建面89.5平米一层', 0)).toBe('建面89.5平米一层')
    expect(formatReadableSheetName('一层平面图.png', 0)).toBe('一层平面图')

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

  it('3) 编辑页已配准规范底图切原图时不隐藏点位，前端移除「对齐墙体」按钮但保留 /point-map/realign 后端接口 (#876)', () => {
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
    expect(toolbarSrc).not.toContain('point-map-realign-wall-button')
    expect(toolbarSrc).not.toContain('对齐墙体')
    expect(toolbarSrc).toContain('point-map-backdrop-toggle')

    const canvasPaneSrc = read(
      'src/app/(frontend)/(workspace)/projects/[id]/point-map/editor-canvas-pane.tsx',
    )
    expect(canvasPaneSrc).not.toContain('point-map-banner-realign-wall')
    expect(canvasPaneSrc).not.toContain('对齐墙体')
  })

  it('4) R1 回归：存在未保存修改时 runRealignWall 必先触发保存；保存失败则中止且保留 dirty 不发 /realign', async () => {
    const initialScene: StoredScene = {
      elements: [
        {
          id: 'el-sh-1',
          type: 'image',
          x: 0,
          y: 0,
          width: 1200,
          height: 1200,
          fileId: 'f1',
          customData: {
            kind: 'sheet',
            sheetId: 'sheet-1',
            name: '一层平面图',
            originalImageUrl: '/api/media/file/orig.png',
            standardizedImageUrl: '/api/media/file/std.png',
            activeBackdrop: 'standardized',
          },
        },
      ],
      files: {
        f1: { id: 'f1', dataURL: '/api/media/file/std.png', mimeType: 'image/png', created: 1 },
      },
    }

    const calls: string[] = []
    let saveShouldFail = true
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      calls.push(url)
      if (url.includes('/point-map/data')) {
        return saveShouldFail
          ? Response.json({ ok: false, error: '保存失败' }, { status: 500 })
          : Response.json({ ok: true, savedAt: '2026-12-28T10:00:00.000Z', revision: 'rev-2' })
      }
      if (url.includes('/point-map/realign')) {
        return Response.json({
          ok: true,
          aligned: true,
          url: '/api/media/file/std-aligned.png',
          standardizedImageUrl: '/api/media/file/std-aligned.png',
          mediaId: 'm-aligned',
          revision: 'rev-3',
          savedAt: '2026-12-28T10:01:00.000Z',
          message: '已完成实墙对齐',
        })
      }
      return Response.json({ ok: true })
    })
    vi.stubGlobal('fetch', fetchMock)

    let latestSession: ReturnType<typeof usePointMapSession> | null = null
    const showToast = vi.fn()
    function Harness() {
      const board = useBoardHistory(() => decodeScene(initialScene))
      const [files, setFiles] = React.useState<Record<string, BoardFile>>(initialScene.files)
      const filesRef = React.useRef(files)
      filesRef.current = files
      const activeSheet = board.doc.objects.find((o) => o.kind === 'sheet') as SheetObj
      const session = usePointMapSession({
        projectId: 'p-831',
        initialScene,
        serverUpdatedAt: '2026-12-28T09:59:00.000Z',
        serverRevision: 'rev-1',
        needsSave: true, // 模拟存在未保存改动
        readOnly: false,
        scope: 'all',
        aiCopilot: false,
        standardizeCost: 2,
        cropFile: null,
        board,
        files,
        filesRef,
        setFiles,
        setSelection: vi.fn(),
        setDefaults: vi.fn(),
        fitSheet: vi.fn(),
        activeSheet,
        activeSheetId: activeSheet.sheetId,
        sheetCount: 1,
        scopedPointCount: 0,
        quotesCount: 0,
        showToast: showToast as never,
      })
      latestSession = session
      return null
    }

    await act(async () => {
      root.render(<Harness />)
      await Promise.resolve()
    })
    expect(latestSession!.dirty).toBe(true)

    // 情况 1：保存失败 -> 中止 /realign，dirty 必须保持 true 不丢编辑
    await act(async () => {
      await latestSession!.runRealignWall()
    })
    expect(calls.some((u) => u.includes('/point-map/data'))).toBe(true)
    expect(calls.some((u) => u.includes('/point-map/realign'))).toBe(false)
    expect(latestSession!.dirty).toBe(true)
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'error', body: expect.stringContaining('未保存编辑已保留') }),
    )

    // 情况 2：保存成功 -> 严格先保存后调 /realign
    calls.length = 0
    saveShouldFail = false
    await act(async () => {
      await latestSession!.runRealignWall()
    })
    const saveIdx = calls.findIndex((u) => u.includes('/point-map/data'))
    const realignIdx = calls.findIndex((u) => u.includes('/point-map/realign'))
    expect(saveIdx).toBeGreaterThanOrEqual(0)
    expect(realignIdx).toBeGreaterThan(saveIdx)
  })
})
