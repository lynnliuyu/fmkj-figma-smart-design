import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'

it('小程序不显示模型菜单，旧缓存和技能模板无法改变发送模型', async () => {
  const folder = new URL('../../../miniprogram/pages/ai/', import.meta.url)
  const markup = readFileSync(new URL('index.wxml', folder), 'utf8')
  expect(markup).not.toMatch(/选择 AI 模型|openModelSheet|selectModel/)
  const streamNdjson = vi.fn(() => ({ done: Promise.resolve() }))
  const dependencies = {
    streamNdjson,
    requireLogin: () => true,
    getMeta: async () => ({
      ai: true,
      aiModels: [{ id: 'gemini-4-neon' }],
      aiTemplates: [
        { id: 'plan', name: '模板', prompt: '报价', recommendedModelId: 'gemini-4-neon' },
      ],
    }),
    buildMessage: (text: string) => text,
    toast: vi.fn(),
    setTabBarHidden: vi.fn(),
  }
  const readStorage = vi.fn(() => 'gemini-4-neon')
  const module: { exports?: unknown } = {}
  let definition: Record<string, unknown> = {}
  runInNewContext(readFileSync(new URL('index.js', folder), 'utf8'), {
    module,
    Page: (value: typeof definition) => {
      definition = value
    },
    require: () => dependencies,
    wx: { getStorageSync: readStorage, pageScrollTo: vi.fn() },
    getApp: () => ({ globalData: {} }),
  })
  const page = definition as {
    data: Record<string, unknown>
    refreshMeta: (force: boolean) => Promise<void>
    selectTemplate: (event: unknown) => void
    send: () => void
    setData: (data: Record<string, unknown>) => void
  }
  page.setData = (patch) => {
    Object.assign(page.data, patch)
  }
  page.data.credits = 10
  await page.refreshMeta(false)
  page.selectTemplate({ currentTarget: { dataset: { id: 'plan' } } })
  page.send()
  expect(readStorage).not.toHaveBeenCalled()
  expect(streamNdjson).toHaveBeenCalledWith(
    '/ai/chat',
    expect.objectContaining({ modelId: 'auto' }),
    expect.any(Function),
  )
})
