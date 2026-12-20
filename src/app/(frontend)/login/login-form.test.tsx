// @vitest-environment happy-dom
import * as React from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { APP_DESCRIPTION } from '@/lib/brand'

import { LoginForm } from './login-form'

describe('LoginForm 纯业主 B2C 文案与首单 30 积分提示 (#786)', () => {
  it('注册模式展示 1 次 3D 实景体验（30 积分 = 20 欢迎礼 + 10 邮箱绑定），彻底移除 110 积分与 B2B 话术', () => {
    const html = renderToString(
      <LoginForm redirectTo="/projects" qrAvailable={false} initialMode="register" />,
    )
    expect(html).toContain('1 次 3D 实景体验（30 积分）')
    expect(html).toContain('首单规范复刻')
    expect(html).toContain('20 欢迎礼 + 10 邮箱绑定')
    expect(html).toContain('2D 手动布点、避坑体检、预算与 CAD 导出永久免费')
    expect(html).not.toContain('110 积分')
    expect(html).not.toContain('报价单联系人')
  })

  it('极速出方案入口（from=/express）展示最新 30 积分 3D 首单体验引导', () => {
    const html = renderToString(
      <LoginForm redirectTo="/express" qrAvailable={false} initialMode="login" />,
    )
    expect(html).toContain('1 次 3D 实景体验（30 积分）')
    expect(html).toContain('2D 手动布点、避坑体检、预算与 CAD 导出永久免费')
    expect(html).not.toContain('110 积分')
  })

  it('微信扫码登录页展示新用户首登即赠 1 次 3D 实景体验（30 积分）提示，品牌简介去集成商化', () => {
    const html = renderToString(
      <LoginForm redirectTo="/projects" qrAvailable={true} initialMode="login" />,
    )
    expect(html).toContain('新用户首登即赠 1 次 3D 实景体验（30 积分）')
    expect(html).not.toContain('110 积分')
    expect(APP_DESCRIPTION).toContain('上传你家户型图')
    expect(APP_DESCRIPTION).not.toContain('个人和团队的智能家居设计报价平台')
    expect(APP_DESCRIPTION).not.toContain('合同和归档')
  })
})
