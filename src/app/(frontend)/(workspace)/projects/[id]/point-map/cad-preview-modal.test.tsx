// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const {
  destroyMock,
  openDocumentMock,
  setLayerOnMock,
  sendStringMock,
  createInstanceMock,
  tryGetInstanceMock,
} = vi.hoisted(() => ({
  destroyMock: vi.fn(async () => {}),
  openDocumentMock: vi.fn<
    (fileName: string, data: ArrayBuffer, opts?: Record<string, unknown>) => Promise<boolean>
  >(async () => true),
  setLayerOnMock: vi.fn(() => true),
  sendStringMock: vi.fn(),
  createInstanceMock: vi.fn(),
  tryGetInstanceMock: vi.fn(),
}))

vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('@mlightcad/cad-simple-viewer', () => ({
  AcEdOpenMode: { Read: 0, Write: 1 },
  AcApOpenViewMode: { Extents: 1 },
  AcApI18n: { setCurrentLocale: vi.fn() },
  acedApplyUiTheme: vi.fn(),
  readLayoutBackgroundColor: vi.fn(() => 0xffffff),
  AcApDocManager: {
    tryGetInstance: tryGetInstanceMock,
    createInstance: createInstanceMock,
  },
}))

import { buildConstructionDxf, CONSTRUCTION_CAD_LAYERS } from '@/lib/dxf-construction-export'
import { buildPointMapScene, createDomHarness } from '@/test-utils/pointmap-fixtures'

import { CadPreviewModal } from './cad-preview-modal'

const dom = createDomHarness()

beforeEach(() => {
  destroyMock.mockClear()
  openDocumentMock.mockClear()
  setLayerOnMock.mockClear()
  sendStringMock.mockClear()
  tryGetInstanceMock.mockReset().mockReturnValue(null)
  createInstanceMock.mockReset().mockReturnValue({
    openDocument: openDocumentMock,
    destroy: destroyMock,
    sendStringToExecute: sendStringMock,
    curDocument: {
      database: {},
      layerService: {
        getLayerSummaries: () =>
          CONSTRUCTION_CAD_LAYERS.map((l) => ({
            name: l.name,
            current: '',
            on: 'Yes',
            frozen: 'No',
            locked: 'No',
            color: String(l.aci),
          })),
        setLayerOn: setLayerOnMock,
      },
    },
  })
  dom.setup()
})

afterEach(async () => {
  await dom.teardown()
  vi.restoreAllMocks()
})

describe('CadPreviewModal · 在线 8 图层施工 CAD 预览 (#770)', () => {
  it('打开弹窗以只读模式加载 8 图层，支持图层显隐切换、一键下载，关闭卸载时销毁引擎', async () => {
    const result = buildConstructionDxf({
      projectName: '静安府 160㎡',
      scene: buildPointMapScene({
        mmPerUnit: 10,
        points: [
          ['switch-2', 160, 180],
          ['ceiling-ap', 340, 240],
          ['curtain-track', 460, 320],
        ],
      }),
    })
    const onClose = vi.fn()
    const onDownload = vi.fn()

    await dom.mount(<CadPreviewModal result={result} onClose={onClose} onDownload={onDownload} />)
    // 等待异步动态 import + openDocument 完成
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(createInstanceMock).toHaveBeenCalledTimes(1)
    expect(openDocumentMock).toHaveBeenCalledTimes(1)
    expect(openDocumentMock.mock.calls[0]?.[2]).toMatchObject({ mode: 0, openViewMode: 1 })

    const layerBtns = document.querySelectorAll<HTMLButtonElement>(
      '[data-slot="cad-preview-layer-item"]',
    )
    expect(layerBtns.length).toBe(8)
    for (const def of CONSTRUCTION_CAD_LAYERS) {
      expect(
        document.querySelector(
          `[data-slot="cad-preview-layer-item"][data-layer-name="${def.name}"]`,
        ),
      ).not.toBeNull()
    }

    // 切换第 3 个图层可见性
    await act(async () => {
      layerBtns[2]!.click()
    })
    expect(setLayerOnMock).toHaveBeenCalledWith('03_智能开关中控', false, {
      switchCurrentLayer: true,
    })

    // 点击下载按钮
    const dlBtn = document.querySelector<HTMLButtonElement>(
      '[data-slot="cad-preview-download-dxf"]',
    )
    expect(dlBtn).not.toBeNull()
    await act(async () => {
      dlBtn!.click()
    })
    expect(onDownload).toHaveBeenCalledTimes(1)

    // 卸载时销毁 viewer 单例
    await dom.teardown()
    expect(destroyMock).toHaveBeenCalledTimes(1)
  })
})
