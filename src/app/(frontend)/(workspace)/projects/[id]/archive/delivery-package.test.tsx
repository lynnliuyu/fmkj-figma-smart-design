// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { toastMock, downloadBlobMock, zipFilesMock, renderPagesMock, buildPdfMock } = vi.hoisted(
  () => ({
    toastMock: vi.fn(),
    downloadBlobMock: vi.fn(),
    zipFilesMock: vi.fn(() => new Blob(['zip-bytes'], { type: 'application/zip' })),
    renderPagesMock: vi.fn(async () => []),
    buildPdfMock: vi.fn(() => new Blob(['pdf-bytes'], { type: 'application/pdf' })),
  }),
)

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string
    children?: React.ReactNode
    [k: string]: unknown
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => toastMock,
}))
vi.mock('./actions', () => ({
  setDeliverables: vi.fn(async () => ({ ok: true as const })),
}))
vi.mock('@/lib/export-pdf', () => ({
  buildPdfFromJpegs: buildPdfMock,
  downloadBlob: downloadBlobMock,
  renderPagesToJpegs: renderPagesMock,
}))
vi.mock('@/lib/zip', () => ({
  zipFiles: zipFilesMock,
}))

import { createDomHarness } from '@/test-utils/pointmap-fixtures'

import { DeliveryPackage, type DeliveryDoc } from './delivery-package'

const dom = createDomHarness()

const BASE_DOCS: DeliveryDoc[] = [
  {
    key: 'plans',
    title: '点位图',
    note: '10 个点位',
    url: '/print/projects/p1/plans',
    defaultOn: false,
  },
  {
    key: 'cad-dxf',
    kind: 'dxf',
    title: '施工 CAD 图纸（.dxf）',
    note: '8 图层 UTF-8 · 仅 ZIP 附带',
    url: '/api/projects/p1/cad-dxf',
    previewUrl: '/capabilities/cad?project=p1',
    defaultOn: true,
  },
]

beforeEach(() => {
  toastMock.mockReset()
  downloadBlobMock.mockReset()
  zipFilesMock.mockClear()
  renderPagesMock.mockClear()
  buildPdfMock.mockClear()
  dom.setup()
})

afterEach(async () => {
  await dom.teardown()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('DeliveryPackage · 归档交付包集成施工 CAD (.dxf) (#770)', () => {
  it('合并 PDF 仅选 .dxf 时给出友好提示且不抛错，下载 ZIP 正确拉取并打包 .dxf', async () => {
    const dxfPayload = new TextEncoder().encode('0\r\nSECTION\r\n2\r\nHEADER\r\n0\r\nEOF\r\n')
    const fetchMock = vi.fn(
      async () =>
        new Response(dxfPayload, {
          status: 200,
          headers: { 'Content-Type': 'application/dxf; charset=utf-8' },
        }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await dom.mount(
      <DeliveryPackage
        projectId="p1"
        projectName="静安府 160㎡"
        editable
        docs={BASE_DOCS}
        quotes={[]}
        finalQuote={{ id: null, sourceLabel: null, locked: false }}
        cover={{ company: '繁梦空间', customer: '王先生', address: '静安区', date: '2026-12-20' }}
      />,
    )

    // 行内链接指向 /capabilities/cad?project=p1
    const cadLink = document.querySelector<HTMLAnchorElement>(
      'a[href="/capabilities/cad?project=p1"]',
    )
    expect(cadLink).not.toBeNull()
    expect(cadLink?.textContent).toContain('打开 CAD')

    const buttons = [...document.querySelectorAll<HTMLButtonElement>('button')]
    const pdfBtn = buttons.find((b) => b.textContent?.includes('合并 PDF'))
    const zipBtn = buttons.find((b) => b.textContent?.includes('下载 ZIP'))
    expect(pdfBtn).toBeTruthy()
    expect(zipBtn).toBeTruthy()

    // 1. 仅选 .dxf 点击「合并 PDF」安全提示并跳过
    await act(async () => {
      pdfBtn!.click()
    })
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.stringContaining('下载 ZIP'),
      }),
    )
    expect(downloadBlobMock).not.toHaveBeenCalled()

    // 2. 点击「下载 ZIP」拉取 /api/projects/p1/cad-dxf 并打进 ZIP
    await act(async () => {
      zipBtn!.click()
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/p1/cad-dxf', {
      credentials: 'same-origin',
    })
    expect(zipFilesMock).toHaveBeenCalledTimes(1)
    const entries = (zipFilesMock.mock.calls as unknown[][])[0]?.[0] as {
      name: string
      data: Uint8Array
    }[]
    expect(entries.some((e) => e.name.endsWith('-强弱电施工图.dxf') && e.data.byteLength > 0)).toBe(
      true,
    )
    expect(downloadBlobMock).toHaveBeenCalledWith(expect.any(Blob), '静安府 160㎡-交付资料包.zip')
  })
})
