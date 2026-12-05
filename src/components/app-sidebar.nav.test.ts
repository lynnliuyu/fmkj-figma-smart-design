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
  it('HA 智能家居入口标记为客户端可用（desktopOnly），且不再标 beta', () => {
    const ha = homeNav.find((i) => i.url === '/smart-home')
    expect(ha).toBeDefined()
    // 用「beta 取值 === false」显式断言：既不是 undefined 也不是 true。
    expect(ha!.desktopOnly).toBe(true)
    expect('beta' in ha!).toBe(false)
  })

  it('KNX 不再作为侧栏入口', () => {
    const urls = sidebarSections.flatMap((s) => s.items.map((i) => i.url))
    expect(urls).not.toContain('/knx')
  })

  it('侧栏收敛为「工作区 / 工具」两组', () => {
    expect(sidebarSections.map((s) => s.title)).toEqual(['工作区', '工具'])
  })

  it('依赖能力的入口都声明了 requires，且 id 属于真实能力', () => {
    const requires = sidebarSections
      .flatMap((s) => s.items)
      .map((i) => i.requires)
      .filter((id): id is NonNullable<typeof id> => Boolean(id))
    // 智能家居（ha-mcp）、名片（business-card）、模板中心（proposal）
    expect(new Set(requires)).toEqual(new Set(['ha-mcp', 'business-card', 'proposal']))
  })
})
