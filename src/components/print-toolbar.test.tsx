// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}))

import { PdfExportResultDialog } from './pdf-export-dialog'
import { PrintToolbar } from './print-toolbar'

describe('PrintToolbar & PdfExportResultDialog (#528 D6)', () => {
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

  it('PrintToolbar 外层挂载 desktop-drag-region 与 desktop-print-toolbar 避让类', async () => {
    await act(async () => {
      root.render(
        <PrintToolbar
          back={{ href: '/projects', label: '返回项目' }}
          groups={[]}
          exportName="报价单"
        />,
      )
    })

    const bar = container.querySelector('[data-slot="print-toolbar"]')
    expect(bar).not.toBeNull()
    expect(bar?.classList.contains('desktop-drag-region')).toBe(true)
    expect(bar?.classList.contains('desktop-print-toolbar')).toBe(true)
  })

  it('PdfExportResultDialog「新窗口打开 PDF」携带 target="_blank" 与 rel="noopener noreferrer"', async () => {
    await act(async () => {
      root.render(
        <PdfExportResultDialog
          result={{
            kind: 'pdf',
            fileName: '报价单.pdf',
            pageCount: 2,
            sizeKb: 120,
            blob: null,
            downloadUrl: 'https://fmkj.top/print/export-file?id=1',
            previewUrl: 'https://fmkj.top/print/export-file?id=1&inline=1',
            previewImages: [],
          }}
          onClose={() => {}}
          copied={false}
          onSaveWithPicker={() => {}}
          onCopyLink={() => {}}
        />,
      )
    })

    const link = document.body.querySelector<HTMLAnchorElement>(
      'a[href="https://fmkj.top/print/export-file?id=1&inline=1"]',
    )
    expect(link).not.toBeNull()
    expect(link?.getAttribute('target')).toBe('_blank')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
  })
})
