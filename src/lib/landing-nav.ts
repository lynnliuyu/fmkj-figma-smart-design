/**
 * 公开页顶部导航与页脚共用的核心闭环入口。
 *
 * 放在非客户端模块里：`LandingNav` 需要 state（移动端菜单），而页脚与其它服务端组件
 * 也读同一份 NAV —— 直接从 `'use client'` 模块 import 常量会被编译成 client reference
 * 代理，服务端拿到的是函数而不是数组（实测构建期 `NAV.slice is not a function`）。
 */
export const NAV = [
  { label: '首页', href: '/home' },
  { label: '3D 演示', href: '/' },
  { label: '智能生态', href: '/ecosystems' },
  { label: '方案手册', href: '/guide' },
  { label: '接单大厅', href: '/install-hall' },
  { label: '专业版', href: '/download' },
] as const
