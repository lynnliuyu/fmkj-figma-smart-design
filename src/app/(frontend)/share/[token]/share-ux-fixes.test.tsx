// @vitest-environment happy-dom
import fs from 'node:fs'
import path from 'node:path'
import * as React from 'react'
import { act } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement('img', { src, alt, className }),
}))

vi.mock('./actions', () => ({
  submitIntent: vi.fn(async () => ({ ok: true, intentTotal: 34344, deferredCount: 0 })),
}))

import { PlanDemo } from '@/components/landing/plan-demo'
import { ProposalShowcase } from '@/components/landing/proposal-showcase'
import type { CompanyInfo } from '@/lib/cached-data'
import { DEVICE_TYPES } from '@/lib/device-types'
import type { LandingShowcase } from '@/lib/landing-showcase'

import { ClientDecisionPanel, type CompareQuote } from './client-decision-panel'

const COMPANY: CompanyInfo = {
  name: '繁梦空间',
  slogan: '全屋智能方案 · 设计 · 安装 · 售后',
  phone: '18874232381',
  email: 'hi@fmkj.top',
  address: '杭州市滨江区',
  qrCaption: '扫码添加微信',
  quoteNotes: null,
  contractTerms: null,
  printProductImages: true,
  documentDefaults: {},
  disabledPlugins: [],
  logo: null,
  qrCode: null,
}

function makeShowcase(overrides?: Partial<LandingShowcase>): LandingShowcase {
  return {
    isDemo: false,
    project: {
      name: '西班牙泳池别墅-客户全流程实测',
      customer: '陈先生',
      community: '海湾独栋',
      address: '',
      platform: '米家',
    },
    sheets: [
      {
        id: 'sh-1',
        name: '一层平面图',
        floor: '一层',
        url: '/demo-plans/gy-1f-light.png',
        points: [
          { id: 'p-1', type: 'switch-2', code: 'K1', rx: 0.3, ry: 0.4, room: '客厅' },
          { id: 'p-2', type: 'ev-charger', code: 'EV1', rx: 0.7, ry: 0.2, room: '车库' },
          { id: 'p-3', type: 'garage-door-ctrl', code: 'Q1', rx: 0.75, ry: 0.25, room: '车库' },
        ],
        areas: [{ id: 'a-1', name: '客厅', x0: 0.1, y0: 0.1, x1: 0.5, y1: 0.5 }],
      },
    ],
    pointCount: 3,
    roomCount: 2,
    quote: {
      title: '西班牙泳池别墅 智能家居报价',
      status: 'draft',
      isFinalized: false,
      lines: [
        {
          type: 'switch-2',
          name: '领普墙壁开关 双开',
          sku: 'LINP-S2',
          unit: '个',
          price: 128,
          qty: 1,
          image: null,
          brandName: '领普',
        },
      ],
      fees: [],
      discount: 0,
      productTotal: 128,
      total: 128,
      quoteCount: 1,
    },
    library: { products: 728, brands: 27 },
    ...overrides,
  }
}

describe('P0-1 /share/[token] 真实项目去误标、缺失图标补齐与零 React #418 水合差异 (#475)', () => {
  it('真实客户项目绝不渲染「示例项目」或 QX-DEMO，且草稿报价绝不渲染绿色「已确认」', () => {
    const data = makeShowcase({ isDemo: false })
    const planHtml = renderToStaticMarkup(React.createElement(PlanDemo, { data }))
    expect(planHtml).not.toContain('示例项目')
    expect(planHtml).not.toContain('已确认')
    expect(planHtml).toContain('草稿')

    const proposalHtml = renderToStaticMarkup(
      React.createElement(ProposalShowcase, { data, company: COMPANY }),
    )
    expect(proposalHtml).not.toContain('QX-DEMO')
  })

  it('仅当报价为已确认（accepted / confirmed）或已定稿（isFinalized）时才渲染「已确认」；示例项目仍保留「示例项目」标记', () => {
    const confirmedData = makeShowcase({
      isDemo: false,
      quote: { ...makeShowcase().quote!, status: 'accepted', isFinalized: false },
    })
    const confirmedHtml = renderToStaticMarkup(
      React.createElement(PlanDemo, { data: confirmedData }),
    )
    expect(confirmedHtml).not.toContain('示例项目')
    expect(confirmedHtml).toContain('已确认')

    const finalizedDraft = makeShowcase({
      isDemo: false,
      quote: { ...makeShowcase().quote!, status: 'draft', isFinalized: true },
    })
    expect(renderToStaticMarkup(React.createElement(PlanDemo, { data: finalizedDraft }))).toContain(
      '已确认',
    )

    const demoData = makeShowcase({ isDemo: true })
    const demoHtml = renderToStaticMarkup(React.createElement(PlanDemo, { data: demoData }))
    expect(demoHtml).toContain('示例项目')
  })

  it('全部 36 种设备类型（含 ev-charger 与 garage-door-ctrl）在 public/point-markers/ 均存在合法 SVG 文件', () => {
    const dir = path.join(process.cwd(), 'public', 'point-markers')
    expect(DEVICE_TYPES.some((t) => t.value === 'ev-charger')).toBe(true)
    expect(DEVICE_TYPES.some((t) => t.value === 'garage-door-ctrl')).toBe(true)

    for (const dt of DEVICE_TYPES) {
      const filePath = path.join(dir, `${dt.value}.svg`)
      expect(fs.existsSync(filePath), `缺失点位图标：${filePath}`).toBe(true)
      const svg = fs.readFileSync(filePath, 'utf8')
      expect(svg).toContain('<svg')
      expect(svg).toContain('</svg>')
    }
  })

  it('ClientDecisionPanel 无嵌套 <label>，且 SSR + hydrateRoot 零水合报错（防 React #418）', async () => {
    const quotes: CompareQuote[] = [
      {
        id: 'q-1',
        title: '智能家居报价',
        total: 34344,
        productTotal: 34344,
        feeTotal: 0,
        discount: 0,
        isMain: true,
        lines: [
          {
            itemId: 'item-1',
            category: 'switch',
            categoryName: '开关',
            name: '领普智能开关 T2',
            sku: 'LINP-T2',
            unit: '个',
            qty: 6,
            amount: 768,
            brandName: '领普',
          },
        ],
      },
    ]

    const element = React.createElement(ClientDecisionPanel, {
      shareToken: 'tok-real-villa',
      quotes,
      companyName: '繁梦空间',
      defaultName: '陈先生',
      canSubmit: true,
    })

    const ssrHtml = renderToString(element)
    const host = document.createElement('div')
    host.innerHTML = ssrHtml
    document.body.append(host)

    // 检查 DOM 中不存在非法嵌套的 <label>（HTML5 非法嵌套会导致 React #418）
    expect(host.querySelector('label label')).toBeNull()

    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const animateSpy = vi.spyOn(Element.prototype, 'animate').mockReturnValue({
      cancel() {},
      finish() {},
      pause() {},
      play() {},
      finished: Promise.resolve(),
    } as unknown as Animation)
    const hydrationErrors: unknown[] = []
    let root: ReturnType<typeof hydrateRoot> | null = null
    try {
      await act(async () => {
        root = hydrateRoot(host, element, {
          onRecoverableError: (err) => hydrationErrors.push(err),
        })
      })
      expect(hydrationErrors).toEqual([])
      expect(consoleErrorSpy).not.toHaveBeenCalled()
    } finally {
      if (root) {
        await act(async () => {
          root!.unmount()
        })
      }
      animateSpy.mockRestore()
      consoleErrorSpy.mockRestore()
      host.remove()
    }
  })
})
