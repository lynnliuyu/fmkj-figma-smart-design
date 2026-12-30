import { expect, it } from 'vitest'
import { aiPageSuggestions, projectIdFromPath } from '@/lib/ai-page-context'

it.each([
  ['/', '新建项目并上传户型图'],
  ['/products', '查产品型号与参考价'],
  ['/projects/p1', '生成方案书'],
  ['/projects/p1/point-map', '智能生成点位'],
  ['/projects/p1/quotes/q1', '从点位同步报价'],
  ['/projects/p1/quote', '从点位同步报价'],
  ['/quotes', '从点位同步报价'],
  ['/projects/p1/proposal', '生成交付验收清单'],
  ['/projects/p1/archive', '生成交付验收清单'],
  ['/projects/p1/after-sales', '登记售后记录'],
])('shows the relevant capability on %s', (pathname, label) => {
  expect(aiPageSuggestions(pathname)[0]?.label).toBe(label)
})

it('uses the visited project for local actions and excludes the new-project route and removed wiring shortcut', () => {
  expect(projectIdFromPath('/projects/new')).toBeNull()
  const suggestions = aiPageSuggestions('/projects/p2/point-map')
  expect(suggestions).toContainEqual(
    expect.objectContaining({
      label: '同步点位到报价单',
      action: 'sync-quote',
    }),
  )
  expect(suggestions.some((s) => s.label === '强弱电布线')).toBe(false)
  expect(suggestions.some((s) => 'href' in s && s.href.includes('/wiring'))).toBe(false)
})
