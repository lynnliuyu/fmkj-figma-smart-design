// @vitest-environment happy-dom
import * as React from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { LoginForm } from './login-form'

describe('LoginForm 新用户注册赠送 110 积分提示文案 (#603)', () => {
  it('注册模式展示 110 积分（100 欢迎礼 + 10 邮箱绑定）且不再展示旧版 10 积分文案', () => {
    const html = renderToString(
      <LoginForm redirectTo="/projects" qrAvailable={false} initialMode="register" />,
    )
    expect(html).toContain('110 积分')
    expect(html).toContain('100 欢迎礼 + 10 邮箱绑定')
    expect(html).toContain('免费跑通首套 2D 点位、报价与 3D 漫游')
    expect(html).not.toContain('新邮箱注册赠送')
  })

  it('极速出方案入口（from=/express）展示最新 110 积分赠送引导', () => {
    const html = renderToString(
      <LoginForm redirectTo="/express" qrAvailable={false} initialMode="login" />,
    )
    expect(html).toContain('110 积分')
    expect(html).toContain('100 欢迎礼 + 10 邮箱绑定')
    expect(html).toContain('3D 漫游')
    expect(html).not.toContain('新邮箱注册赠送')
  })

  it('微信扫码登录页展示新用户首登即赠 110 积分提示', () => {
    const html = renderToString(
      <LoginForm redirectTo="/projects" qrAvailable={true} initialMode="login" />,
    )
    expect(html).toContain('新用户首登即赠 110 积分')
  })
})
