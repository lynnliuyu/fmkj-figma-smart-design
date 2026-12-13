import { describe, expect, it } from 'vitest'

import {
  analyticsPathLabel,
  computeErrorFingerprint,
  extractClientErrorDetail,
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

  it('#516 r2 回归：完整脱敏 JSON.stringify 内嵌转义引号密码（单层与双层转义）', () => {
    const singleJson = JSON.stringify({ password: 'part"suffix516', ok: true })
    const doubleJson = JSON.stringify({ payload: singleJson })
    const spacedEscaped = 'login failed password "part\\"suffix516" end'

    for (const sample of [singleJson, doubleJson, spacedEscaped]) {
      const redacted = redactAnalyticsText(sample, 400)
      expect(redacted).not.toContain('part')
      expect(redacted).not.toContain('suffix516')
      expect(redacted).toContain('[REDACTED]')
    }
  })

  it('#516 r2 回归：完整脱敏 IPv6 内置/外置/带端口/IPv4 映射的 %en0 ZoneID 后缀', () => {
    const raw =
      'src=[fe80::1]%en0 url=[fe80::1%25en0]:443 mapped=::ffff:192.0.2.128%en0 bare=fe80::1ff:fe23:4567:890a%en0:8080 full=fe80:0000:0000:0000:0202:b3ff:fe1e:8329%eth0.1:8443'
    const redacted = redactAnalyticsText(raw, 400)
    for (const leaked of [
      'fe80',
      '192.0.2.128',
      '890a',
      '8329',
      '%en0',
      '%25en0',
      'en0',
      '%eth0',
      'eth0.1',
    ]) {
      expect(redacted).not.toContain(leaked)
    }
    expect(redacted).toBe('src=[IP] url=[IP]:443 mapped=[IP] bare=[IP]:8080 full=[IP]:8443')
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

    // client_error 自动脱敏错误摘要并补齐 errorName 与稳定 fingerprint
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
      expect(errRes.event.meta?.errorName).toBe('TypeError')
      expect(errRes.event.meta?.fingerprint).toMatch(/^fp_[a-f0-9]{16}$/)
    }
  })

  it('#604 宣传期白名单事件兼容落库枚举并自动计算稳定错误指纹', () => {
    const vid = 'v1_0123456789abcdef0123456789abcdef'

    const wechat = parseAnalyticsEventPayload({
      eventType: 'wechat_qr_open',
      path: '/?utm=launch',
      platform: 'web',
      visitorHash: vid,
      meta: { source: 'home-fab' },
    })
    expect(wechat.ok).toBe(true)
    if (wechat.ok) {
      expect(wechat.event.eventType).toBe('funnel')
      expect(wechat.event.meta?.step).toBe('wechat_qr_open')
      expect(wechat.event.meta?.action).toBe('wechat_qr_open')
    }

    const credits = parseAnalyticsEventPayload({
      eventType: 'credits_insufficient',
      path: '/projects/550e8400-e29b-41d4-a716-446655440000/point-map',
      platform: 'desktop-mac',
      visitorHash: vid,
      meta: { aiAction: 'smart_points', reasonCode: '402_insufficient' },
    })
    expect(credits.ok).toBe(true)
    if (credits.ok) {
      expect(credits.event.eventType).toBe('funnel')
      expect(credits.event.path).toBe('/projects/[id]/point-map')
      expect(credits.event.meta?.step).toBe('credits_insufficient')
      expect(credits.event.meta?.aiAction).toBe('smart_points')
    }

    const aiFailed = parseAnalyticsEventPayload({
      eventType: 'ai_step_failed',
      path: '/projects/550e8400-e29b-41d4-a716-446655440000/3d',
      platform: 'web',
      visitorHash: vid,
      meta: { aiAction: 'twin3d', reasonCode: 'webgl_context_lost', durationMs: 1450 },
    })
    expect(aiFailed.ok).toBe(true)
    if (aiFailed.ok) {
      expect(aiFailed.event.eventType).toBe('client_error')
      expect(aiFailed.event.meta?.action).toBe('ai_step_failed')
      expect(aiFailed.event.meta?.errorName).toBe('AiStepFailed')
      expect(aiFailed.event.meta?.fingerprint).toMatch(/^fp_[a-f0-9]{16}$/)
      expect(aiFailed.event.meta?.durationMs).toBe(1450)
    }

    const funnelStep = parseAnalyticsEventPayload({
      eventType: 'funnel_step',
      path: '/express',
      platform: 'web',
      visitorHash: vid,
      meta: { step: 'create_project', source: 'express-wizard' },
    })
    expect(funnelStep.ok).toBe(true)
    if (funnelStep.ok) {
      expect(funnelStep.event.eventType).toBe('funnel')
      expect(funnelStep.event.meta?.step).toBe('create_project')
    }

    // 同类错误（仅动态 UUID / 行列号 / 邮箱不同）必须收敛为同一稳定指纹
    const fp1 = computeErrorFingerprint({
      errorName: 'TypeError',
      message:
        'TypeError: Cannot read geometry of 550e8400-e29b-41d4-a716-446655440000 at mesh.ts:120:14 for a@b.com',
      path: '/projects/550e8400-e29b-41d4-a716-446655440000/3d',
    })
    const fp2 = computeErrorFingerprint({
      errorName: 'TypeError',
      message:
        'TypeError: Cannot read geometry of 11111111-2222-3333-4444-555555555555 at mesh.ts:88:9 for c@d.com',
      path: '/projects/11111111-2222-3333-4444-555555555555/3d',
    })
    const fpOtherRoute = computeErrorFingerprint({
      errorName: 'TypeError',
      message:
        'TypeError: Cannot read geometry of 11111111-2222-3333-4444-555555555555 at mesh.ts:88:9',
      path: '/asset-lab',
    })
    expect(fp1).toBe(fp2)
    expect(fp1).not.toBe(fpOtherRoute)

    const detail = extractClientErrorDetail(
      new TypeError('Failed with Authorization: Bearer secret123'),
    )
    expect(detail.errorName).toBe('TypeError')
    expect(detail.errorSummary).toBe('TypeError: Failed with Authorization: [REDACTED]')
    expect(detail.errorSummary).not.toContain('secret123')
    expect(detail.errorSummary).not.toContain('[REDACTED]]')
  })
})
