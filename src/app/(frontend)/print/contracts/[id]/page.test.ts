import { describe, expect, it, vi } from 'vitest'

const { mockRedirect } = vi.hoisted(() => ({
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  }),
}))

vi.mock('next/navigation', () => ({
  redirect: mockRedirect,
}))

import PrintContractRedirectPage from './page'

describe('/print/contracts/[id] 重定向 (#845 选项 A)', () => {
  it('访问原合同打印路由时安全重定向回 /home', () => {
    expect(() => PrintContractRedirectPage()).toThrow('NEXT_REDIRECT:/home')
  })
})
