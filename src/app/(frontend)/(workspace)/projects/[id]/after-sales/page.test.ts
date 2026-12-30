import { describe, expect, it, vi } from 'vitest'

const { mockRedirect } = vi.hoisted(() => ({
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  }),
}))

vi.mock('next/navigation', () => ({
  redirect: mockRedirect,
}))

import ProjectAfterSalesRedirectPage from './page'

describe('/projects/[id]/after-sales 重定向 (#845 选项 A)', () => {
  it('访问原售后路由时安全重定向回项目详情页', async () => {
    await expect(
      ProjectAfterSalesRedirectPage({ params: Promise.resolve({ id: 'proj-9' }) }),
    ).rejects.toThrow('NEXT_REDIRECT:/projects/proj-9')
  })
})
