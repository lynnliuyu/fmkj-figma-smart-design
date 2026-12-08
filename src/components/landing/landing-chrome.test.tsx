import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/image', () => ({
  default: ({ alt, src }: { alt?: string; src?: string }) =>
    React.createElement('img', { alt: alt ?? '', src: src ?? '' }),
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: Record<string, unknown> & { href: string }) =>
    React.createElement('a', { href, ...rest }, children as React.ReactNode),
}))

import { COMPANY_NAME, ICP_FILING, ICP_FILING_URL } from '@/lib/brand'

import { LandingFooter } from './landing-chrome'

describe('LandingFooter ICP compliance', () => {
  it('renders ICP filing number linking to MIIT in both default and warm-blueprint tones', () => {
    for (const tone of ['default', 'warm-blueprint'] as const) {
      const html = renderToStaticMarkup(<LandingFooter tone={tone} />)
      expect(html).toContain(COMPANY_NAME)
      expect(html).toContain(ICP_FILING)
      expect(html).toContain(`href="${ICP_FILING_URL}"`)
    }
  })
})
