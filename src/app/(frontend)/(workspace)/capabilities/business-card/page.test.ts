import { describe, expect, it, vi } from 'vitest'

const { mockRedirect } = vi.hoisted(() => ({
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  }),
}))

vi.mock('next/navigation', () => ({
  redirect: mockRedirect,
}))

import BusinessCardRedirectPage from './page'

describe('/capabilities/business-card 重定向 (#845 选项 A)', () => {
  it('访问原名片路由时安全重定向回 /home', () => {
    expect(() => BusinessCardRedirectPage()).toThrow('NEXT_REDIRECT:/home')
  })
})
