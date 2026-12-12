import { describe, expect, it } from 'vitest'

import {
  analyticsPathLabel,
  inferDownloadTarget,
  isIgnoredAnalyticsPath,
  isKnownCrawlerUserAgent,
  normalizeAnalyticsPath,
  parseAnalyticsEventPayload,
  redactAnalyticsText,
} from '@/lib/analytics-schema'

describe('analytics-schema 白名单与隐私脱敏校验', () => {
  it('规范化路径：剥离查询参数并屏蔽分享口令与 UUID', () => {
    expect(normalizeAnalyticsPath('/share/secret-token-999999999999?ref=wx')).toBe('/share/[token]')
    expect(
      normalizeAnalyticsPath('/projects/550e8400-e29b-41d4-a716-446655440000/point-map?tab=1'),
    ).toBe('/projects/[id]/point-map')
    expect(normalizeAnalyticsPath('/download/?utm=abc')).toBe('/download')
    expect(normalizeAnalyticsPath('/')).toBe('/')
    expect(normalizeAnalyticsPath('https://fmkj.top/asset-lab?debug=1')).toBe('/asset-lab')
    expect(normalizeAnalyticsPath('/../etc/passwd')).toBeNull()
    expect(normalizeAnalyticsPath('javascript:alert(1)')).toBeNull()
  })

  it('过滤 /admin、/api、/_next 及主流爬虫 UA，但保留正常浏览器与自动化测试 UA', () => {
    expect(isIgnoredAnalyticsPath('/admin')).toBe(true)
    expect(isIgnoredAnalyticsPath('/admin/collections/users')).toBe(true)
    expect(isIgnoredAnalyticsPath('/api/analytics/event')).toBe(true)
    expect(isIgnoredAnalyticsPath('/download')).toBe(false)

    expect(isKnownCrawlerUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1)')).toBe(true)
    expect(isKnownCrawlerUserAgent('Mozilla/5.0 (compatible; Baiduspider/2.0)')).toBe(true)
    expect(isKnownCrawlerUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe(false)
  })

  it('严格脱敏错误文本中的邮箱、手机号、微信 OpenID/UnionID、密码字段、JWT/Bearer、密钥、IPv4 与 IPv6', () => {
    const raw =
      'Failed for alice@example.com phone 13812345678 from 192.168.1.9 with Bearer abc.def.ghi and eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.sig123456 ?token=supersecret'
    const redacted = redactAnalyticsText(raw)
    expect(redacted).not.toContain('alice@example.com')
    expect(redacted).not.toContain('13812345678')
    expect(redacted).not.toContain('192.168.1.9')
    expect(redacted).not.toContain('supersecret')
    expect(redacted).not.toContain('eyJhbGci')
    expect(redacted).toContain('[EMAIL]')
    expect(redacted).toContain('[PHONE]')
    expect(redacted).toContain('[IP]')
    expect(redacted.length).toBeLessThanOrEqual(240)

    // PR #516 独立复核红线回归：微信 OpenID（裸 28 位与前缀）、密码字段（多形态）、IPv6（全量/压缩/方括号/IPv4映射/中文紧邻）
    const piiDiag =
      'openid=o6_bmjrPTlm6_2sgVt7hMZOPfL2M bare oX9kLm2NoPqRs3TuVwXyZ0123456 wx_openid_test_516 password=MySecretPass99! "userPassword":"TopSecret88" 密码：Abc123456 ip=2001:0db8:85a3:0000:0000:8a2e:0370:7334 来源：fe80::1ff:fe23:4567:890a%en0 [2001:db8::42]:443 ::ffff:192.0.2.128 ::1'
    const redactedDiag = redactAnalyticsText(piiDiag, 500)
    for (const secret of [
      'o6_bmjrPTlm6_2sgVt7hMZOPfL2M',
      'oX9kLm2NoPqRs3TuVwXyZ0123456',
      'wx_openid_test_516',
      'MySecretPass99!',
      'TopSecret88',
      'Abc123456',
      '2001:0db8:85a3:0000:0000:8a2e:0370:7334',
      'fe80::1ff:fe23:4567:890a',
      '2001:db8::42',
      '192.0.2.128',
    ]) {
      expect(redactedDiag).not.toContain(secret)
    }
    expect(redactedDiag).toContain('[OPENID]')
    expect(redactedDiag).toContain('[REDACTED]')
    expect(redactedDiag).toContain('[IP]')

    // 正常时间戳与栈帧行号不被误伤
    expect(redactAnalyticsText('TypeError at 23:54:33 in app.ts:128:14')).toBe(
      'TypeError at 23:54:33 in app.ts:128:14',
    )
  })

  it('正确识别安装包下载目标并解析合法/非法事件载荷', () => {
    expect(inferDownloadTarget('/downloads/desktop/FanmengSpace-Setup-1.5.2.exe')).toBe('win-nsis')
    expect(inferDownloadTarget('/downloads/desktop/FanmengSpace-1.5.2-arm64.dmg')).toBe('mac-arm64')
    expect(inferDownloadTarget('/downloads/desktop/FanmengSpace-1.5.2-x64.dmg')).toBe('mac-x64')
    expect(analyticsPathLabel('/share/[token]')).toBe('业主方案分享页')

    const valid = parseAnalyticsEventPayload({
      eventType: 'download',
      path: '/download',
      platform: 'web',
      visitorHash: 'v1_0123456789abcdef0123456789abcdef',
      meta: { target: 'win-nsis', file: 'FanmengSpace-Setup-1.5.2.exe', version: '1.5.2' },
    })
    expect(valid.ok).toBe(true)

    // 拒绝夹带邮箱的 visitorHash
    const badVisitor = parseAnalyticsEventPayload({
      eventType: 'pageview',
      path: '/',
      platform: 'web',
      visitorHash: 'user@example.com',
    })
    expect(badVisitor.ok).toBe(false)

    // download 缺 target 拒绝
    const badDownload = parseAnalyticsEventPayload({
      eventType: 'download',
      path: '/download',
      platform: 'web',
      visitorHash: 'v1_0123456789abcdef0123456789abcdef',
    })
    expect(badDownload.ok).toBe(false)

    // client_error 自动脱敏错误摘要
    const errRes = parseAnalyticsEventPayload({
      eventType: 'client_error',
      path: '/projects/550e8400-e29b-41d4-a716-446655440000/3d',
      platform: 'desktop-mac',
      appVersion: '1.5.2',
      visitorHash: 'v1_abcdef0123456789abcdef0123456789',
      meta: { errorSummary: 'TypeError: boom for test@fmkj.top 13900001111' },
    })
    expect(errRes.ok).toBe(true)
    if (errRes.ok) {
      expect(errRes.event.path).toBe('/projects/[id]/3d')
      expect(errRes.event.meta?.errorSummary).not.toContain('test@fmkj.top')
      expect(errRes.event.meta?.errorSummary).not.toContain('13900001111')
    }
  })
})
