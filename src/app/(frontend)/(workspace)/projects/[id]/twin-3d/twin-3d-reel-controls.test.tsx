// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  Twin3dOutboundReelError,
  Twin3dOutboundReelProgress,
  Twin3dOutboundReelReady,
} from '@/lib/twin3d-payload'
import {
  createDomHarness,
  makeSampleTwinShellPayload,
  makeSheetPreview,
  makeTwin3dWorkspaceProps,
} from '@/test-utils/commerce-fixtures'

const toastMock = vi.fn()
const startReelRecordingMock = vi.fn(() => 'reel_test_1')
const cancelReelRecordingMock = vi.fn(() => true)

let lastOnReelProgress: ((msg: Twin3dOutboundReelProgress) => void) | undefined
let lastOnReelReady: ((msg: Twin3dOutboundReelReady) => void) | undefined
let lastOnReelError: ((msg: Twin3dOutboundReelError) => void) | undefined

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}))
vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement('img', { src, alt, className }),
}))
vi.mock('@astryxdesign/core/Toast', () => ({ useToast: () => toastMock }))
vi.mock('@/components/twin-3d/Twin3dIframeHost', () => ({
  Twin3dIframeHost: React.forwardRef(function MockReelHost(
    props: {
      payload: { projectName?: string } | null
      onReady?: () => void
      onReelProgress?: (msg: Twin3dOutboundReelProgress) => void
      onReelReady?: (msg: Twin3dOutboundReelReady) => void
      onReelError?: (msg: Twin3dOutboundReelError) => void
    },
    ref,
  ) {
    lastOnReelProgress = props.onReelProgress
    lastOnReelReady = props.onReelReady
    lastOnReelError = props.onReelError
    const onReadyRef = React.useRef(props.onReady)
    onReadyRef.current = props.onReady
    React.useImperativeHandle(ref, () => ({
      highlightPoints: vi.fn(),
      setViewMode: vi.fn(),
      setTheme: vi.fn(),
      setSmartPanelOpen: vi.fn(),
      controlFirstPersonTour: vi.fn(),
      setWifiCoverage: vi.fn(),
      requestSnapshot: vi.fn(),
      startReelRecording: startReelRecordingMock,
      cancelReelRecording: cancelReelRecordingMock,
      isReady: () => true,
    }))
    React.useEffect(() => {
      onReadyRef.current?.()
    }, [])
    return <div data-slot="twin3d-iframe-host">{props.payload?.projectName ?? '3D'}</div>
  }),
}))

import { buildReelFilename } from './twin-3d-reel-controls'
import { Twin3dWorkspace } from './twin-3d-workspace'

const dom = createDomHarness()
const SAMPLE_SHELL = makeSampleTwinShellPayload()

beforeEach(() => {
  dom.mount()
  toastMock.mockReset()
  startReelRecordingMock.mockClear()
  cancelReelRecordingMock.mockClear()
  lastOnReelProgress = undefined
  lastOnReelReady = undefined
  lastOnReelError = undefined
})

afterEach(() => {
  dom.unmountSync()
  vi.restoreAllMocks()
})

describe('Issue #750 · 客户端 3D「一键录制 10 秒漫游视频」菜单、进度胶囊、下载与取消/降级闭环', () => {
  it('buildReelFilename 自动清洗非法字符并严格按实际 MIME 匹配 .mp4 / .webm 后缀', () => {
    expect(buildReelFilename('湖山赋/独栋:8-101', 'mp4')).toBe(
      '湖山赋-独栋-8-101-3D智控漫游-10s.mp4',
    )
    expect(buildReelFilename('  ', 'webm')).toBe('全屋智能方案-3D智控漫游-10s.webm')
  })

  it('点击「录制 10 秒漫游视频」收起菜单与顶栏、展示画布外底部进度胶囊，完成自动下载并提示可直发微信', () => {
    const createObjectURL = vi.fn(() => 'blob:reel-mp4-url')
    const revokeObjectURL = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true })
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined)
    let downloadedName = ''
    const origAppend = document.body.append.bind(document.body)
    vi.spyOn(document.body, 'append').mockImplementation((...nodes) => {
      for (const n of nodes) {
        if (n instanceof HTMLAnchorElement && n.download) downloadedName = n.download
      }
      return origAppend(...nodes)
    })

    dom.renderSync(
      <Twin3dWorkspace
        {...makeTwin3dWorkspaceProps({
          projectId: 'proj-reel-1',
          projectName: '湖山赋别墅',
          initialPayload: SAMPLE_SHELL,
          sheetPreview: makeSheetPreview({
            sheetName: '一层',
            imageUrl: '/demo-plans/gy-1f-light.png',
          }),
        })}
      />,
    )

    // 1. 「更多」下拉菜单中紧挨保存封面快照展示「录制 10 秒漫游视频 (10s · MP4)」
    dom.clickSlot('twin3d-tools-menu-trigger')
    const recordBtn = dom.slot<HTMLButtonElement>('twin3d-record-reel')
    expect(recordBtn).not.toBeNull()
    expect(recordBtn?.textContent).toContain('录制 10 秒漫游视频')
    expect(recordBtn?.textContent).toContain('10s · MP4')

    // 2. 点击触发录制：自动收起菜单、隐让顶栏/右栏、底部浮现进度胶囊
    dom.click(recordBtn)
    expect(startReelRecordingMock).toHaveBeenCalledWith({ durationSec: 10, fps: 30 })
    expect(dom.slot('twin3d-tools-menu')).toBeNull()
    expect(dom.q('.t3d-stage')?.getAttribute('data-reel-recording')).toBe('true')
    expect(dom.slot('twin3d-frameless-topbar')?.getAttribute('aria-hidden')).toBe('true')
    expect(dom.slot('twin3d-right-rail')?.getAttribute('data-hidden')).toBe('true')
    expect(dom.slotText('twin3d-reel-progress-pill')).toContain('正在录制 3D 漫游视频 0.0s / 10s')

    // 3. 接收实时进度刷新
    act(() => {
      lastOnReelProgress?.({
        protocol: '1.0',
        kind: 'eevee:reel_progress',
        requestId: 'reel_test_1',
        elapsedSec: 4.2,
        durationSec: 10,
        progress: 0.42,
        stage: 'focus',
        sceneCue: 'cinema',
      })
    })
    expect(dom.slotText('twin3d-reel-progress-pill')).toContain('4.2s / 10s')

    // 4. 接收 reel_ready（Transferable ArrayBuffer）：触发一键下载、恢复 UI、弹出微信分享轻提示
    act(() => {
      lastOnReelReady?.({
        protocol: '1.0',
        kind: 'eevee:reel_ready',
        requestId: 'reel_test_1',
        mimeType: 'video/mp4;codecs=avc1.42E01E',
        extension: 'mp4',
        durationSec: 10,
        width: 1440,
        height: 900,
        sizeBytes: 12,
        buffer: new ArrayBuffer(12),
      })
    })
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(anchorClickSpy).toHaveBeenCalledTimes(1)
    expect(downloadedName).toBe('湖山赋别墅-3D智控漫游-10s.mp4')
    expect(dom.slot('twin3d-reel-progress-pill')).toBeNull()
    expect(dom.q('.t3d-stage')?.getAttribute('data-reel-recording')).toBe('false')
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        body: '已保存 10 秒 3D 漫游视频，可直接发微信给业主',
      }),
    )
  })

  it('支持中途点击取消与不支持环境友好中文降级提示', () => {
    dom.renderSync(
      <Twin3dWorkspace
        {...makeTwin3dWorkspaceProps({
          projectId: 'proj-reel-2',
          projectName: '汤臣一品',
          initialPayload: SAMPLE_SHELL,
          sheetPreview: makeSheetPreview({
            sheetName: '一层',
            imageUrl: '/demo-plans/gy-1f-light.png',
          }),
        })}
      />,
    )

    // 1. 中途点击「取消」
    dom.clickSlot('twin3d-tools-menu-trigger')
    dom.clickSlot('twin3d-record-reel')
    expect(dom.slot('twin3d-reel-progress-pill')).not.toBeNull()
    dom.clickSlot('twin3d-reel-cancel-button')
    expect(cancelReelRecordingMock).toHaveBeenCalledWith('reel_test_1')
    expect(dom.slot('twin3d-reel-progress-pill')).toBeNull()
    expect(toastMock).not.toHaveBeenCalled()

    // 2. 不支持环境降级错误：清理状态并弹友好中文错误提示
    dom.clickSlot('twin3d-tools-menu-trigger')
    dom.clickSlot('twin3d-record-reel')
    act(() => {
      lastOnReelError?.({
        protocol: '1.0',
        kind: 'eevee:reel_error',
        requestId: 'reel_test_1',
        code: 'unsupported',
        error: '当前浏览器暂不支持本地视频录制，建议使用 Eevee 桌面客户端或新版 Chrome / Edge',
      })
    })
    expect(dom.slot('twin3d-reel-progress-pill')).toBeNull()
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'error',
        body: expect.stringContaining('暂不支持本地视频录制'),
      }),
    )
  })
})
