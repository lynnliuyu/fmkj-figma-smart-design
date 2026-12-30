import { describe, expect, it, vi } from 'vitest'

const { mockRedirect } = vi.hoisted(() => ({
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  }),
}))

vi.mock('next/navigation', () => ({
  redirect: mockRedirect,
}))

import WiringScheduleRedirectPage from './page'

describe('/print/projects/[id]/wiring 重定向 (#845)', () => {
  it('访问原水电交底单路由时安全重定向回项目详情页并对 id 编码', async () => {
    await expect(
      WiringScheduleRedirectPage({ params: Promise.resolve({ id: 'proj-42' }) }),
    ).rejects.toThrow('NEXT_REDIRECT:/projects/proj-42')
    expect(mockRedirect).toHaveBeenCalledWith('/projects/proj-42')

    await expect(
      WiringScheduleRedirectPage({ params: Promise.resolve({ id: 'a/b' }) }),
    ).rejects.toThrow('NEXT_REDIRECT:/projects/a%2Fb')
  })
})
