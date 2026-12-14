// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

import { PendingQuotePrices } from './pending-quote-prices'
import { deletedQuoteProductName } from '@/lib/quotes'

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
})

describe('PendingQuotePrices（#647 纯空格行名兜底）', () => {
  it('空列表不渲染任何节点', async () => {
    await act(async () => {
      root.render(<PendingQuotePrices lines={[]} />)
    })
    expect(container.innerHTML).toBe('')
  })

  it('纯空格与空白行名经 trim 后回退为已删除产品兜底名称', async () => {
    await act(async () => {
      root.render(
        <PendingQuotePrices
          lines={[
            { key: 'ws-only', name: '   \t\n ', sku: null, quantity: 2, unit: '台' },
            { key: 'ws-with-sku', name: '   ', sku: 'AQ-001', quantity: 1, unit: '个' },
            { key: 'ws-sku', name: '', sku: '   ', quantity: 3, unit: '套' },
          ]}
        />,
      )
    })

    const items = Array.from(container.querySelectorAll('li'))
    expect(items).toHaveLength(3)
    expect(items[0]?.querySelector('span')?.textContent).toBe(deletedQuoteProductName())
    expect(items[1]?.querySelector('span')?.textContent).toBe(
      `${deletedQuoteProductName()} · AQ-001`,
    )
    expect(items[2]?.querySelector('span')?.textContent).toBe(deletedQuoteProductName())
  })

  it('正常行名自动去首尾空格，且已是带 SKU 的已删除产品兜底名时不重复追加 SKU', async () => {
    await act(async () => {
      root.render(
        <PendingQuotePrices
          lines={[
            { key: 'normal', name: '  吸顶网关  ', sku: '  GW-02  ', quantity: 1, unit: '台' },
            {
              key: 'deleted-sku',
              name: `  ${deletedQuoteProductName('OLD-99')}  `,
              sku: 'OLD-99',
              quantity: 4,
              unit: '只',
            },
          ]}
        />,
      )
    })

    const items = Array.from(container.querySelectorAll('li'))
    expect(items).toHaveLength(2)
    expect(items[0]?.querySelector('span')?.textContent).toBe('吸顶网关 · GW-02')
    expect(items[1]?.querySelector('span')?.textContent).toBe(deletedQuoteProductName('OLD-99'))
  })
})
