// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => vi.fn(),
}))

vi.mock('./actions', () => ({
  claimTaskCredit: vi.fn(async () => ({ ok: true as const, message: 'ok' })),
}))

import {
  formatMembershipCredits,
  formatMembershipDateTime,
  MembershipClient,
} from './membership-client'

describe('MembershipClient 水合一致性与格式化 (#584)', () => {
  let container: HTMLDivElement
  let root: Root | null = null

  beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
  })

  afterEach(async () => {
    if (root) {
      await act(async () => root!.unmount())
      root = null
    }
    container.remove()
    vi.restoreAllMocks()
  })

  it('formatMembershipDateTime 与 formatMembershipCredits 输出完全确定性（不随宿主 locale/时区漂移）', () => {
    // 2026-12-13T06:45:00.000Z → 东八区 12-13 14:45
    expect(formatMembershipDateTime('2026-12-13T06:45:00.000Z')).toBe('12-13 14:45')
    // 跨日边界：2026-12-13T18:05:00.000Z → 东八区 12-14 02:05
    expect(formatMembershipDateTime('2026-12-13T18:05:00.000Z')).toBe('12-14 02:05')
    expect(formatMembershipDateTime('invalid-date')).toBe('—')

    expect(formatMembershipCredits(0)).toBe('0')
    expect(formatMembershipCredits(1280)).toBe('1,280')
    expect(formatMembershipCredits(1000000)).toBe('1,000,000')
    expect(formatMembershipCredits(-2500)).toBe('-2,500')
  })

  it('SSR 渲染与客户端 hydrateRoot 完全一致，0 React #418 水合报错', async () => {
    const props = {
      initial: {
        aiCredits: 1280,
        upgradeHint: '兑换码充值即刻到账',
        ledger: [
          {
            id: 'row-1',
            delta: -2,
            balanceAfter: 1280,
            reason: 'AI 视觉智能布点',
            model: 'gemini-4-neon',
            createdAt: '2026-12-13T06:45:00.000Z',
          },
          {
            id: 'row-2',
            delta: 100,
            balanceAfter: 1282,
            reason: '兑换码充值',
            model: null,
            createdAt: '2026-12-13T18:05:00.000Z',
          },
        ],
        creditTasks: [
          {
            id: 'first_quote' as const,
            title: '完成首份项目报价',
            description: '生成任意项目报价即可领取奖励',
            credits: 10,
            ledgerReason: '完成首份项目报价',
            mode: 'auto' as const,
            claimed: false,
            eligible: true,
          },
        ],
      },
    }

    // 模拟服务端与客户端处于不同 toLocaleString 实现：SSR 使用默认实现，水合阶段篡改 Date.prototype.toLocaleString
    const ssrHtml = renderToString(<MembershipClient {...props} />)
    expect(ssrHtml).toContain('1,280')
    expect(ssrHtml).toContain('12-13 14:45')
    expect(ssrHtml).toContain('12-14 02:05')

    container.innerHTML = ssrHtml
    const localeSpy = vi
      .spyOn(Date.prototype, 'toLocaleString')
      .mockReturnValue('DIFFERENT_CLIENT_LOCALE')
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const recoverableErrors: unknown[] = []

    await act(async () => {
      root = hydrateRoot(container, <MembershipClient {...props} />, {
        onRecoverableError: (err) => recoverableErrors.push(err),
      })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(localeSpy).not.toHaveBeenCalled()
    expect(recoverableErrors).toEqual([])
    expect(errorSpy).not.toHaveBeenCalled()
  })
})
