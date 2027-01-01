// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createDomHarness } from '@/test-utils/ui-fixtures'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => vi.fn(),
}))

vi.mock('./actions', () => ({
  setShareSettings: vi.fn(async () => ({
    ok: true as const,
    config: {
      enabled: true,
      hasPassword: false,
      token: 'tok-123',
      role: 'read' as const,
      expiresAt: null,
    },
  })),
}))

import { ShareSettings } from './share-settings'

const BASE_CONFIG = {
  enabled: true,
  hasPassword: false,
  token: 'tok-123',
  role: 'read' as const,
  expiresAt: null,
}

describe('ShareSettings embedded（#870 分享弹窗安全设置默认折叠与精简文案）', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('默认折叠，仅展示一行汇总与「安全设置」，展开后无冗长多行说明', async () => {
    const dom = createDomHarness()
    dom.render(
      <ShareSettings projectId="p1" config={BASE_CONFIG} embedded defaultExpanded={false} />,
    )

    expect(dom.el.textContent).toContain('永久有效 · 无需密码')
    const toggle = dom.q<HTMLButtonElement>('[data-slot="share-security-toggle"]')
    expect(toggle?.textContent).toContain('安全设置')
    expect(toggle?.getAttribute('aria-expanded')).toBe('false')
    expect(dom.q('#share-expires')).toBeNull()
    expect(dom.q('#share-password')).toBeNull()

    await act(async () => {
      toggle?.click()
    })
    expect(toggle?.getAttribute('aria-expanded')).toBe('true')
    expect(dom.q('#share-expires')).not.toBeNull()
    expect(dom.q('#share-password')).not.toBeNull()
    expect(dom.el.textContent).toContain('保存设置')
    expect(dom.el.textContent).not.toContain('到期后家人或电工打开链接会看到')
    expect(dom.el.textContent).not.toContain('密码只保存摘要，无法找回')
    expect(dom.el.textContent).not.toContain('只影响免登录分享链接，不改变你本人的编辑权限')

    dom.unmount()
  })
})
