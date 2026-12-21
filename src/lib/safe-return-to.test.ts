import { describe, expect, it } from 'vitest'

import {
  appendReturnTo,
  labelForReturnTo,
  resolveContextualBack,
  sanitizeReturnTo,
} from './safe-return-to'

const PID = '11111111-1111-4111-8111-111111111111'

describe('Issue #783 · safe-return-to 开放重定向防护与智能来源返回', () => {
  it('sanitizeReturnTo 仅放行同源站内相对路径，拦截全部外域、协议、反斜杠、控制符与编码绕过', () => {
    for (const ok of [
      `/projects/${PID}`,
      `/projects/${PID}/point-map?sheet=s1`,
      `/projects/${PID}/proposal`,
      `/projects/${PID}/quotes/q-1`,
      '/capabilities/tools',
    ]) {
      expect(sanitizeReturnTo(ok, '/projects'), ok).toBe(ok)
    }

    for (const bad of [
      '',
      '   ',
      'https://evil.example.com/phish',
      'http://evil.example.com',
      '//evil.example.com/phish',
      '///evil.example.com',
      '/\\evil.example.com',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '/%2f/evil.example.com',
      '/%252f%252fevil.example.com',
      '/%5cevil.example.com',
      '/projects/foo\r\nSet-Cookie:evil=1',
      '/projects/foo\u0000bar',
      '/projects/../admin',
      '/login?from=/projects',
      '/auth/logout',
      '/api/projects/1/cad-dxf',
      'projects/no-leading-slash',
      `/${'a'.repeat(600)}`,
    ]) {
      expect(sanitizeReturnTo(bad, '/fallback'), bad).toBe('/fallback')
    }
  })

  it('appendReturnTo 安全附加 ?from= 并保留既有参数，非法来源自动丢弃', () => {
    expect(
      appendReturnTo(`/print/projects/${PID}/proposal?template=qixu`, `/projects/${PID}`),
    ).toBe(
      `/print/projects/${PID}/proposal?template=qixu&from=${encodeURIComponent(`/projects/${PID}`)}`,
    )
    expect(
      appendReturnTo(`/print/projects/${PID}/wiring`, `/projects/${PID}/point-map?sheet=f1`),
    ).toBe(
      `/print/projects/${PID}/wiring?from=${encodeURIComponent(`/projects/${PID}/point-map?sheet=f1`)}`,
    )
    expect(appendReturnTo(`/print/projects/${PID}/wiring`, 'https://evil.example.com')).toBe(
      `/print/projects/${PID}/wiring`,
    )
  })

  it('resolveContextualBack 与 labelForReturnTo 根据来源精准返回并匹配自然人话文案', () => {
    expect(
      resolveContextualBack({
        from: `/projects/${PID}`,
        fallbackHref: `/projects/${PID}/proposal`,
      }),
    ).toEqual({ href: `/projects/${PID}`, label: '返回项目信息' })

    expect(
      resolveContextualBack({
        from: `/projects/${PID}/point-map?sheet=sh-1`,
        fallbackHref: `/projects/${PID}/proposal`,
      }),
    ).toEqual({ href: `/projects/${PID}/point-map?sheet=sh-1`, label: '返回点位图' })

    expect(
      resolveContextualBack({
        from: `/projects/${PID}/quotes/q-99`,
        fallbackHref: `/projects/${PID}/proposal`,
      }),
    ).toEqual({ href: `/projects/${PID}/quotes/q-99`, label: '返回报价单' })

    expect(
      resolveContextualBack({
        from: `/projects/${PID}/proposal`,
        fallbackHref: `/projects/${PID}`,
      }),
    ).toEqual({ href: `/projects/${PID}/proposal`, label: '返回方案页' })

    // 历史 /archive 来源归一化回规范 /proposal 路由
    expect(
      resolveContextualBack({
        from: `/projects/${PID}/archive`,
        fallbackHref: `/projects/${PID}`,
      }),
    ).toEqual({ href: `/projects/${PID}/proposal`, label: '返回方案页' })

    // 新标签直开或恶意 from 回退默认上级页
    expect(
      resolveContextualBack({
        from: '//evil.example.com',
        fallbackHref: `/projects/${PID}/proposal`,
        fallbackLabel: '返回方案页',
      }),
    ).toEqual({ href: `/projects/${PID}/proposal`, label: '返回方案页' })

    expect(labelForReturnTo('/home')).toBe('返回首页')
    expect(labelForReturnTo('/')).toBe('返回 3D 演示')
    expect(labelForReturnTo('/capabilities/tools')).toBe('返回实用小工具')
    expect(labelForReturnTo('/unknown-page', '返回项目')).toBe('返回项目')
  })
})
