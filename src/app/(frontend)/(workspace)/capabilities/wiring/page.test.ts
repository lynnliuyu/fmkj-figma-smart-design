import { describe, expect, it, vi } from 'vitest'

const { mockRedirect } = vi.hoisted(() => ({
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  }),
}))

vi.mock('next/navigation', () => ({
  redirect: mockRedirect,
}))

import WiringPlannerRedirectPage from './page'

describe('/capabilities/wiring 重定向 (#845 选项 A)', () => {
  it('访问原水电布线图路由时安全重定向到 /home', () => {
    expect(() => WiringPlannerRedirectPage()).toThrow('NEXT_REDIRECT:/home')
    expect(mockRedirect).toHaveBeenCalledWith('/home')
  })
})
