// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { AiFloatingBubble } from './ai-floating-bubble'
import { AI_PAGE_ACTION, type AiPageActionDetail } from '@/lib/ai-bridge'
import { aiPageSuggestions, projectIdFromPath } from '@/lib/ai-page-context'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/navigation', () => ({
  usePathname: () => '/projects/p1/point-map',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('next/dynamic', () => ({
  default:
    () =>
    ({ onClose }: { onClose: () => void }) => (
      <button type="button" onClick={onClose}>
        关闭 AI 会话
      </button>
    ),
}))

it('keeps the same conversation mounted when the floating window closes and reopens', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () =>
      root.render(
        <AiFloatingBubble
          session={{ plugins: [], projects: [], credits: 10, configured: true, userId: 'u1' }}
        />,
      ),
    )
    const trigger = container.querySelector<HTMLButtonElement>('[data-slot="ai-floating-bubble"]')!
    const panel = container.querySelector<HTMLElement>('[data-slot="ai-floating-window"]')!
    expect(panel.inert).toBe(true)
    await act(async () => trigger.click())
    const close = panel.querySelector('button')!
    expect(panel.inert).toBe(false)
    await act(async () => close.click())
    expect(panel.inert).toBe(true)
    expect(document.activeElement).toBe(trigger)
    await act(async () => trigger.click())
    expect(panel.querySelector('button')).toBe(close)
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

it('keeps local point-map actions available when the AI plugin is disabled', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const action = vi.fn((event: Event) => event.preventDefault())
  window.addEventListener(AI_PAGE_ACTION, action)
  try {
    await act(async () => root.render(<AiFloatingBubble localOnly />))
    const trigger = container.querySelector<HTMLButtonElement>('[data-slot="ai-floating-bubble"]')!
    await act(async () => trigger.click())
    expect(container.textContent).not.toContain('AI 精装彩平')
    const generate = Array.from(container.querySelectorAll('button')).find(
      (button) =>
        button.textContent?.includes('智能生成点位') ||
        button.getAttribute('aria-label')?.includes('智能生成点位'),
    )
    expect(generate).toBeDefined()
    await act(async () => generate!.click())
    expect((action.mock.calls[0]?.[0] as CustomEvent<AiPageActionDetail>).detail).toEqual({
      action: 'generate-points',
      projectId: 'p1',
    })
  } finally {
    window.removeEventListener(AI_PAGE_ACTION, action)
    await act(async () => root.unmount())
    container.remove()
  }
})

it.each([
  ['/', '新建项目并上传户型图'],
  ['/products', '查产品型号与参考价'],
  ['/projects/p1', '生成方案书'],
  ['/projects/p1/point-map', '智能生成点位'],
  ['/projects/p1/quotes/q1', '从点位同步报价'],
  ['/projects/p1/quote', '从点位同步报价'],
  ['/quotes', '从点位同步报价'],
  ['/projects/p1/archive', '生成交付验收清单'],
  ['/projects/p1/after-sales', '登记售后记录'],
])('shows the relevant capability on %s', (pathname, label) => {
  expect(aiPageSuggestions(pathname)[0]?.label).toBe(label)
})

it('uses the visited project for local actions and excludes the new-project route', () => {
  expect(projectIdFromPath('/projects/new')).toBeNull()
  expect(aiPageSuggestions('/projects/p2/point-map')).toContainEqual(
    expect.objectContaining({
      label: '强弱电布线',
      href: '/print/projects/p2/wiring',
    }),
  )
})
