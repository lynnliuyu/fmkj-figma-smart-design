// @vitest-environment happy-dom
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))

vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement('img', { src, alt, className }),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => vi.fn(),
}))

vi.mock('./actions', () => ({
  saveProductQuick: vi.fn(),
}))

import type { CatalogProduct } from '@/lib/cached-data'

import { ProductDetailDrawer } from './product-detail-drawer'

const BASE_PRODUCT: CatalogProduct = {
  id: 'prod-drawer-1',
  name: 'Yeelight 易来青空灯 Pro',
  shortName: '青空灯 Pro',
  sku: 'YL-SKY-PRO',
  price: 2599,
  marketPrice: 2999,
  stock: 10,
  unit: '盏',
  deviceType: 'panel-light',
  brand: { id: 'b1', name: 'Yeelight 易来', slug: 'yeelight', logo: null },
  category: { id: 'c1', name: '灯具', slug: 'lighting' },
  platforms: ['米家'],
  status: 'inactive',
  image: null,
  hasJdLink: true,
  hasTaobao: false,
  tags: [],
  description: '模拟自然晴空光影。',
  updatedAt: '2026-12-13T00:00:00.000Z',
}

describe('ProductDetailDrawer (#570)', () => {
  it('无论产品 status 为 active 或 inactive，均不渲染「在售 / 已下架」徽章并保留外链与展示信息', () => {
    for (const status of ['active', 'inactive'] as const) {
      const html = renderToStaticMarkup(
        React.createElement(ProductDetailDrawer, {
          product: { ...BASE_PRODUCT, status },
          canEdit: false,
          isAdmin: false,
          onClose: () => {},
          onSaved: () => {},
        }),
      )
      expect(html).toContain('Yeelight 易来青空灯 Pro')
      expect(html).toContain('href="/go/p/prod-drawer-1"')
      expect(html).toContain('去京东查看')
      expect(html).not.toContain('在售')
      expect(html).not.toContain('已下架')
    }
  })
})
