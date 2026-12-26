// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const loadSampleCatalogMock = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => React.createElement('img', { src, alt }),
}))

vi.mock('next/dynamic', () => ({
  default: () =>
    function MockOwnerPlannerCanvas() {
      return <div data-slot="mock-owner-planner-canvas" />
    },
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => vi.fn(),
}))

vi.mock('./actions', () => ({
  loadExpressSampleCatalogAction: () => loadSampleCatalogMock(),
}))

import { ExpressMinimalUpload } from './_components/express-minimal-upload'

describe('/express 极简上传页按需加载与零假数据边界', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    loadSampleCatalogMock.mockReset()
    loadSampleCatalogMock.mockResolvedValue([])
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
  })

  it('首屏不预拉取产品库、无硬编码假报价，仅在打开 118㎡ 示范弹窗时按需请求白名单目录', async () => {
    await act(async () => {
      root.render(<ExpressMinimalUpload isLoggedIn={false} standardizeCost={2} twin3dCost={30} />)
    })

    expect(loadSampleCatalogMock).not.toHaveBeenCalled()
    expect(host.textContent).not.toMatch(/29,?535|50,?203|14,?522|25,?545|REF-|XLSX-CLEAN/)

    const btn = host.querySelector<HTMLButtonElement>('[data-slot="express-try-sample-btn"]')
    expect(btn).not.toBeNull()
    await act(async () => {
      btn?.click()
    })

    expect(loadSampleCatalogMock).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).toContain('待选型')
  })
})
