import { describe, expect, it, vi } from 'vitest'

const { mockRedirect } = vi.hoisted(() => ({
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  }),
}))

vi.mock('next/navigation', () => ({
  redirect: mockRedirect,
}))

import CadEditorRedirectPage from './page'

describe('/capabilities/cad 重定向 (#845 选项 A)', () => {
  it('无 project 参数时重定向至 /home；有 project 参数时重定向回对应项目详情页', async () => {
    await expect(CadEditorRedirectPage({})).rejects.toThrow('NEXT_REDIRECT:/home')
    await expect(
      CadEditorRedirectPage({ searchParams: Promise.resolve({ project: 'p/1' }) }),
    ).rejects.toThrow('NEXT_REDIRECT:/projects/p%2F1')
  })
})
