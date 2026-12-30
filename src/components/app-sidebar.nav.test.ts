import { describe, expect, it } from 'vitest'

import { homeNav, sidebarSections } from './app-sidebar'

/**
 * 侧边栏入口配置的纯数据回归。
 *
 * 2026-12-05（#291）：KNX 空占位页从侧栏移除（`/knx` 301 到 `/smart-home`）；
 * 每个入口可以声明 `requires`（提供它的能力 id），能力被关闭时入口随之隐藏。
 * 这些断言只在 nav 常量层面，避免为测试硬改组件结构与渲染。
 */
describe('侧边栏导航配置', () => {
  it('HA 入口更名为 HomeAssistant，保持客户端可用（desktopOnly）与 requires 契约且不标 beta', () => {
    const ha = homeNav.find((i) => i.url === '/smart-home')
    expect(ha).toBeDefined()
    expect(ha!.label).toBe('HomeAssistant')
    expect(ha!.desktopOnly).toBe(true)
    expect(ha!.requires).toBe('ha-mcp')
    expect('beta' in ha!).toBe(false)
  })

  it('KNX、名片、独立项目页与模板中心不再作为侧栏主导航入口，工作区与工具组极简收敛 (#617)', () => {
    const urls = sidebarSections.flatMap((s) => s.items.map((i) => i.url))
    expect(urls).not.toContain('/knx')
    expect(urls).not.toContain('/capabilities/business-card')
    expect(urls).not.toContain('/projects')
    expect(urls).not.toContain('/capabilities/templates')

    const workSection = sidebarSections.find((s) => s.title === '工作区')
    expect(workSection?.items.map((i) => ({ label: i.label, url: i.url }))).toEqual([
      { label: '产品库', url: '/products' },
    ])

    const toolsSection = sidebarSections.find((s) => s.title === '工具')
    expect(toolsSection?.items.map((i) => ({ label: i.label, url: i.url }))).toEqual([
      { label: 'HomeAssistant', url: '/smart-home' },
    ])
    expect(urls).not.toContain('/capabilities/tools')
    expect(urls).not.toContain('/settings')
  })

  it('侧栏收敛为「工作区 / 工具」两组', () => {
    expect(sidebarSections.map((s) => s.title)).toEqual(['工作区', '工具'])
  })

  it('依赖能力的入口都声明了 requires，且 id 属于真实能力', () => {
    const requires = sidebarSections
      .flatMap((s) => s.items)
      .map((i) => i.requires)
      .filter((id): id is NonNullable<typeof id> => Boolean(id))
    // HomeAssistant（ha-mcp）；模板中心从侧栏隐藏（原路由保留兼容）
    expect(new Set(requires)).toEqual(new Set(['ha-mcp']))
  })
})
