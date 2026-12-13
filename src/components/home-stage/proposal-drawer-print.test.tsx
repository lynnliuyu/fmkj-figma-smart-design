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

it('updates the quote and delivery print links from the live selection', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  const root = createRoot(container)
  const click = async (selector: string) => {
    const element = container.querySelector<HTMLElement>(selector)
    expect(element, selector).not.toBeNull()
    await act(async () => element!.click())
  }
  const expectLinks = (eco: string, mode: string, tab: string) => {
    const quote = `/demo/print/quote?eco=${eco}&mode=${mode}`
    const proposal = `/demo/print/proposal?eco=${eco}`
    for (const href of [quote, proposal]) {
      const selector = `a[href="${href}"][target="_blank"][rel="noopener noreferrer"]`
      expect(container.querySelectorAll(selector)).toHaveLength(1)
      expect(container.querySelector(`[data-slot="proposal-tab-${tab}"]`)).not.toBeNull()
    }
  }
  try {
    await act(async () => root.render(<Drawer />))
    expectLinks('mijia', 'owner', 'quote')
    expect(container.textContent).toContain('FMKJ-Q-DEMO-MJ')
    expect(container.textContent).toContain('人民币大写 贰万玖仟伍佰叁拾伍元整')
    await click('[data-ecosystem-btn="aqara_flagship"]')
    await click('[data-quote-mode-btn="integrator"]')
    expectLinks('aqara', 'integrator', 'quote')
    expect(container.textContent).toContain('FMKJ-Q-DEMO-AQ')
    expect(container.textContent).not.toMatch(/人民币大写|¥/)
    await click('[data-proposal-tab="delivery"]')
    expectLinks('aqara', 'integrator', 'delivery')
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
