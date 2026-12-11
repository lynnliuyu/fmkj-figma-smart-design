import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const listMocks = vi.hoisted(() => ({
  user: { id: 'u-1', name: '测试设计师' },
  quotesFindArgs: null as Record<string, unknown> | null,
  quotesDocs: [] as Array<Record<string, unknown>>,
}))

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string
    children: React.ReactNode
    className?: string
  }) => React.createElement('a', { href, ...rest }, children),
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: vi.fn(async () => listMocks.user) },
}))

vi.mock('@/lib/services/client-feedback-service', () => ({
  loadProjectFeedback: vi.fn(async () => []),
}))

vi.mock('./quote-controls', () => ({
  DeleteQuoteButton: () => null,
  GenerateQuoteForm: () => null,
}))

vi.mock('./set-final-button', () => ({
  SetFinalQuoteButton: () => null,
}))

vi.mock('./client-feedback-list', () => ({
  ClientFeedbackList: () => null,
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    findByID: vi.fn(async ({ collection }: { collection: string }) => {
      if (collection === 'projects') {
        return {
          id: 'p-quotes-list',
          name: '报价列表实测项目',
          owner: 'u-1',
          collaborators: [],
          status: 'active',
          pointCount: 4,
          updatedAt: '2026-12-12T03:00:00.000Z',
          finalQuote: null,
        }
      }
      return null
    }),
    find: vi.fn(async (args: Record<string, unknown>) => {
      if (args.collection === 'quotes') {
        listMocks.quotesFindArgs = args
        // 模拟 Payload select 投影：只返回查询显式请求的字段，确保缺选字段时测试必败
        const select = (args.select ?? {}) as Record<string, unknown>
        const docs = listMocks.quotesDocs.map((doc) => {
          const projected: Record<string, unknown> = { id: doc.id }
          for (const key of Object.keys(select)) {
            if (select[key]) projected[key] = doc[key]
          }
          return projected
        })
        return { docs }
      }
      return { docs: [] }
    }),
  })),
}))

import ProjectQuotesPage from './page'

beforeEach(() => {
  listMocks.quotesFindArgs = null
  listMocks.quotesDocs = [
    {
      id: 'q-blank',
      title: '空白草稿',
      status: 'draft',
      total: 0,
      productTotal: 0,
      feeTotal: 0,
      discount: 0,
      items: [],
      fees: [],
      updatedAt: '2026-12-12T03:04:00.000Z',
    },
    {
      id: 'q-product',
      title: '商品草稿',
      status: 'draft',
      total: 246.9,
      productTotal: 246.9,
      feeTotal: 0,
      discount: 0,
      items: [{ id: 'item-1' }],
      fees: [],
      updatedAt: '2026-12-12T03:03:00.000Z',
    },
    {
      id: 'q-fee',
      title: '仅费用草稿',
      status: 'draft',
      total: 68.5,
      productTotal: 0,
      feeTotal: 68.5,
      discount: 0,
      items: [],
      fees: [{ id: 'fee-1' }],
      updatedAt: '2026-12-12T03:02:00.000Z',
    },
    {
      id: 'q-gift',
      title: '#445 零元赠品草稿',
      status: 'draft',
      total: 0,
      productTotal: 0,
      feeTotal: 0,
      discount: 0,
      items: [{ id: 'gift-1' }],
      fees: [],
      updatedAt: '2026-12-12T03:01:00.000Z',
    },
  ]
})

describe('ProjectQuotesPage (/projects/[id]/quotes) 报价列表金额展示 (#475 r3)', () => {
  it('同屏正确区分空白草稿（—）、商品草稿（¥246.90）、仅费用草稿（¥68.50）与 #445 零元赠品非空草稿（¥0.00）', async () => {
    const element = await ProjectQuotesPage({
      params: Promise.resolve({ id: 'p-quotes-list' }),
      searchParams: Promise.resolve({}),
    })
    const html = renderToStaticMarkup(element)

    // 确认 getProjectDeals 投影查询显式选出了 items/fees/discount 轻量字段
    expect(listMocks.quotesFindArgs?.select).toMatchObject({
      title: true,
      status: true,
      total: true,
      discount: true,
      items: { id: true },
      fees: { id: true },
    })

    // 逐行核对每份报价对应的金额文案
    const rows = html.match(/<li[\s\S]*?<\/li>/g) ?? []
    expect(rows).toHaveLength(4)

    const blankRow = rows.find((r) => r.includes('空白草稿'))!
    const productRow = rows.find((r) => r.includes('商品草稿'))!
    const feeRow = rows.find((r) => r.includes('仅费用草稿'))!
    const giftRow = rows.find((r) => r.includes('#445 零元赠品草稿'))!

    expect(blankRow).toContain('>—<')
    expect(blankRow).not.toContain('¥0.00')

    expect(productRow).toContain('¥246.90')
    expect(productRow).not.toContain('>—<')

    expect(feeRow).toContain('¥68.50')
    expect(feeRow).not.toContain('>—<')

    expect(giftRow).toContain('¥0.00')
    expect(giftRow).not.toContain('>—<')
  })
})
