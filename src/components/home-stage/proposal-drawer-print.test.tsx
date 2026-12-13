// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'

import { ProposalDrawer } from './proposal-drawer'
import type { QuoteEcosystemId, QuoteViewMode } from './stage-data'

function Drawer() {
  const [ecosystem, setEcosystem] = useState<QuoteEcosystemId>('mijia_practical')
  const [mode, setMode] = useState<QuoteViewMode>('owner')
  return (
    <ProposalDrawer
      isDarkChrome={false}
      ecosystemId={ecosystem}
      quoteMode={mode}
      onEcosystemChange={setEcosystem}
      onQuoteModeChange={setMode}
      onClose={() => {}}
      onPreviewAutomationScript={() => {}}
    />
  )
}

it('shows only the active document and keeps its print link in sync', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(Element.prototype, 'animate').mockReturnValue({
    cancel() {},
    finish() {},
    pause() {},
    play() {},
    finished: Promise.resolve(),
  } as unknown as Animation)
  const container = document.createElement('div')
  const root = createRoot(container)
  const click = async (selector: string) => {
    const element = container.querySelector<HTMLElement>(selector)
    expect(element, selector).not.toBeNull()
    await act(async () => element!.click())
  }
  const expectDocument = (tab: string, href: string) => {
    expect(container.querySelectorAll('a')).toHaveLength(1)
    expect(
      container.querySelector(`a[href="${href}"][target="_blank"][rel="noopener noreferrer"]`),
    ).not.toBeNull()
    expect(container.querySelector(`[data-slot="proposal-tab-${tab}"]`)).not.toBeNull()
    expect(container.textContent).not.toMatch(/施工交底|质保|三阶段付款|可联动既有家电/)
  }
  const visibleTabText = (tab: Element) => {
    const clone = tab.cloneNode(true) as HTMLElement
    clone.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove())
    return (clone.textContent ?? '').trim()
  }
  try {
    await act(async () => root.render(<Drawer />))
    expect(container.querySelector('h2')?.textContent).toBe('报价与方案')
    expect(Array.from(container.querySelectorAll('[role="tab"]'), visibleTabText)).toEqual([
      '报价',
      '方案',
    ])
    expectDocument('quote', '/demo/print/quote?eco=mijia&mode=owner')
    expect(container.textContent).toContain('¥29,535')
    expect(container.querySelector('[data-slot="proposal-wechat-strip"]')?.textContent).toContain(
      '扫码加微信获取完整方案',
    )
    expect(container.querySelector('[data-slot="proposal-wechat-qr-expanded"]')).toBeNull()
    await click('[data-action="proposal-wechat-toggle"]')
    expect(
      container.querySelector('[data-slot="proposal-wechat-qr-expanded"] img')?.getAttribute('src'),
    ).toBe('/brand/wechat-contact-qr.jpg')
    await click('[data-action="proposal-wechat-toggle"]')
    expect(container.querySelector('[data-slot="proposal-wechat-qr-expanded"]')).toBeNull()
    await click('[data-proposal-tab="automation"]')
    expectDocument('automation', '/demo/print/proposal?eco=mijia')
    expect(container.textContent).not.toContain('¥')
    expect(container.querySelectorAll('[data-preview-script]')).toHaveLength(6)
    await click('[data-proposal-tab="quote"]')
    await click('[data-ecosystem-btn="aqara_flagship"]')
    expectDocument('quote', '/demo/print/quote?eco=aqara&mode=owner')
    await click('[data-quote-mode-btn="integrator"]')
    expectDocument('quote', '/demo/print/quote?eco=aqara&mode=integrator')
    expect(container.textContent).not.toMatch(/人民币大写|¥/)
    await click('[data-proposal-tab="automation"]')
    expectDocument('automation', '/demo/print/proposal?eco=aqara')
  } finally {
    await act(async () => root.unmount())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
