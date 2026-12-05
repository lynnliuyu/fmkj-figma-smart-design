/**
 * 公开页顶部导航的条目。
 *
 * 放在非客户端模块里：`LandingNav` 需要 state（移动端菜单），而页脚与其它服务端组件
 * 也读同一份 NAV —— 直接从 `'use client'` 模块 import 常量会被编译成 client reference
 * 代理，服务端拿到的是函数而不是数组（实测构建期 `NAV.slice is not a function`）。
 */
export const NAV = [
  { label: '点位图', href: '/#plan' },
  { label: '方案模板库', href: '/templates' },
  { label: '报价单', href: '/#quote' },
  { label: '合同与文档', href: '/#delivery' },
  { label: '图例与产品库', href: '/catalog' },
  { label: '文档', href: '/docs' },
  { label: '下载', href: '/download' },
] as const
