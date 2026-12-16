/**
 * 核心域 3：分享脱敏、口令鉴权、HMAC 解锁与路径穿越防护隐含不变量 · 确定性对抗性质测试（#649）
 *
 * 覆盖模块：
 * - `src/lib/share-link.ts`（extractMediaFilenameFromUrl / extractDemoPlanFilename / toShareBackdropUrl / collectProjectBackdropAllowlist / resolveShareProjectAccess / findProjectIdByShareToken）
 * - `src/lib/share-unlock.ts`（unlockCookieName / signShareUnlock / checkShareUnlocked / setShareUnlockedCookie）
 * - `src/lib/project-access.ts`（只读验证 parseShareConfig / presentShareConfig / shareLinkState / shareLinkMatches / hashSharePassword）
 *
 * 每项核心性质执行 ≥ 250 组确定性对抗输入，验证：
 * 1. 任意畸形/深层嵌套项目数据经脱敏后 100% 零 `passwordHash` / `sharePasswordHash` 泄露；
 * 2. 过期 / 已关闭 / 错误口令 / 伪造或串改解锁 Cookie 全部 100% 拦截；
 * 3. `signShareUnlock` 零分隔符碰撞、Cookie 名绝不注入非法字符；
 * 4. `extractMediaFilenameFromUrl` / `extractDemoPlanFilename` / `toShareBackdropUrl` / `collectProjectBackdropAllowlist`
 *    对路径穿越（含 URL 编码 `%2e%2e%2f`）、CRLF 控制字符、`javascript:` / `data:text/html` / `//evil` 及跨项目 `mcp-floor-*` 100% 阻断。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getPayloadClient: vi.fn(),
  cookieStore: new Map<string, string>(),
  cookieSetCalls: [] as Array<{ name: string; value: string; options: Record<string, unknown> }>,
  requestHeaders: new Headers({ host: 'fmkj.top', 'x-forwarded-proto': 'https' }),
}))

vi.mock('@/lib/payload', () => ({ getPayloadClient: mocks.getPayloadClient }))
vi.mock('next/headers', () => ({
  headers: async () => mocks.requestHeaders,
  cookies: async () => ({
    get: (name: string) => {
      const value = mocks.cookieStore.get(name)
      return value !== undefined ? { name, value } : undefined
    },
    set: (name: string, value: string, options: Record<string, unknown>) => {
      mocks.cookieStore.set(name, value)
      mocks.cookieSetCalls.push({ name, value, options })
    },
  }),
}))

import {
  hashSharePassword,
  parseShareConfig,
  presentShareConfig,
  shareLinkMatches,
  shareLinkState,
} from '@/lib/project-access'
import {
  collectProjectBackdropAllowlist,
  extractDemoPlanFilename,
  extractMediaFilenameFromUrl,
  resolveShareProjectAccess,
  toShareBackdropUrl,
} from '@/lib/share-link'
import {
  checkShareUnlocked,
  setShareUnlockedCookie,
  signShareUnlock,
  unlockCookieName,
} from '@/lib/share-unlock'

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randToken(rng: () => number, len = 22): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'
  let out = ''
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(rng() * chars.length)]!
  }
  return out
}

function collectAllKeysAndStrings(obj: unknown, depth = 0): { keys: string[]; values: string[] } {
  const keys: string[] = []
  const values: string[] = []
  if (depth > 16 || obj == null) return { keys, values }
  if (typeof obj === 'string') {
    values.push(obj)
    return { keys, values }
  }
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const sub = collectAllKeysAndStrings(item, depth + 1)
      keys.push(...sub.keys)
      values.push(...sub.values)
    }
    return { keys, values }
  }
  if (typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      keys.push(k)
      const sub = collectAllKeysAndStrings(v, depth + 1)
      keys.push(...sub.keys)
      values.push(...sub.values)
    }
  }
  return { keys, values }
}

const TRIALS = 250

beforeEach(() => {
  mocks.getPayloadClient.mockReset()
  mocks.cookieStore.clear()
  mocks.cookieSetCalls = []
  mocks.requestHeaders = new Headers({ host: 'fmkj.top', 'x-forwarded-proto': 'https' })
})

describe('Share & Auth 性质测试：脱敏零泄露、鉴权阻断、HMAC 无碰撞与 URL/路径穿越拦截 (#649)', () => {
  it('性质 1（≥250 组）：任意畸形/深层嵌套 shareConfig 经 parseShareConfig + presentShareConfig 脱敏后 100% 零 passwordHash / sharePasswordHash 泄露', () => {
    const rng = mulberry32(0x6493_0001)
    for (let i = 0; i < TRIALS; i++) {
      const secretHash = hashSharePassword(`secret-pw-${i}-${randToken(rng, 8)}`)
      const extraSecret = `canary-share-pw-hash-${i}`
      const raw: unknown =
        i % 5 === 0
          ? null
          : i % 5 === 1
            ? ['not-an-object', secretHash]
            : {
                enabled: rng() < 0.7,
                token: rng() < 0.8 ? randToken(rng, 22) : 'short',
                role: rng() < 0.5 ? 'edit' : 'read',
                expiresAt: rng() < 0.5 ? new Date(Date.now() + 86400_000).toISOString() : null,
                passwordHash: secretHash,
                sharePasswordHash: extraSecret,
                nested: {
                  deep: {
                    passwordHash: secretHash,
                    sharePasswordHash: extraSecret,
                    internalNotes: 'top-secret',
                  },
                },
              }

      const presented = presentShareConfig(parseShareConfig(raw))
      const { keys, values } = collectAllKeysAndStrings(presented)
      expect(keys).not.toContain('passwordHash')
      expect(keys).not.toContain('sharePasswordHash')
      expect(values).not.toContain(secretHash)
      expect(values).not.toContain(extraSecret)
      expect(typeof presented.hasPassword).toBe('boolean')
    }
  })

  it('性质 2（≥250 组）：过期、已关闭、错误口令、短/空 token、伪造 Cookie 100% 拦截；合法解锁 Cookie 放行且改密即失效', async () => {
    const rng = mulberry32(0x6493_0002)
    for (let i = 0; i < TRIALS; i++) {
      const token = randToken(rng, 22)
      const pw = `Pass-${i}-${randToken(rng, 6)}`
      const pwHash = hashSharePassword(pw)
      const wrongPw = `${pw}-wrong`
      const futureIso = new Date(Date.now() + 3_600_000).toISOString()
      const pastIso = new Date(Date.now() - 60_000 - i * 1000).toISOString()

      // 关闭的分享链接 → invalid
      const disabledCfg = {
        enabled: false,
        token,
        role: 'read',
        expiresAt: futureIso,
        passwordHash: null,
      }
      expect(shareLinkMatches(disabledCfg, token)).toBe(false)
      expect(shareLinkState(disabledCfg, token).status).toBe('invalid')

      // 已过期 → expired & shareLinkMatches=false
      const expiredCfg = {
        enabled: true,
        token,
        role: 'read',
        expiresAt: pastIso,
        passwordHash: null,
      }
      expect(shareLinkMatches(expiredCfg, token)).toBe(false)
      expect(shareLinkState(expiredCfg, token).status).toBe('expired')

      // 非法日期格式（如 "not-a-date"）→ 安全失败视为 expired
      const badDateCfg = {
        enabled: true,
        token,
        role: 'read',
        expiresAt: 'not-a-date',
        passwordHash: null,
      }
      expect(shareLinkState(badDateCfg, token).status).toBe('expired')

      // 带密码链接：无密码 / 错密码 → password-required；正确密码 → ok
      const protectedCfg = {
        enabled: true,
        token,
        role: 'read',
        expiresAt: futureIso,
        passwordHash: pwHash,
      }
      expect(shareLinkState(protectedCfg, token).status).toBe('password-required')
      expect(shareLinkState(protectedCfg, token, wrongPw).status).toBe('password-required')
      expect(shareLinkState(protectedCfg, token, pw).status).toBe('ok')
    }

    // 结合 resolveShareProjectAccess 验证端到端解锁 Cookie 门禁与改密失效
    const token = randToken(rng, 24)
    const pwHash1 = hashSharePassword('pw-v1')
    const pwHash2 = hashSharePassword('pw-v2')
    mocks.getPayloadClient.mockResolvedValue({
      find: vi.fn(async () => ({
        docs: [
          {
            id: 'proj-share-1',
            shareToken: token,
            shareConfig: { enabled: true, token, role: 'read', passwordHash: pwHash1 },
          },
        ],
      })),
    })

    // 无 Cookie → password-required
    const locked = await resolveShareProjectAccess(token, { checkUnlockCookie: true })
    expect(locked.status).toBe('password-required')

    // 伪造 Cookie → 仍拦截
    mocks.cookieStore.set(unlockCookieName(token), 'forged-signature-12345')
    const forged = await resolveShareProjectAccess(token, { checkUnlockCookie: true })
    expect(forged.status).toBe('password-required')

    // 合法写入解锁 Cookie → 放行
    await setShareUnlockedCookie(token, pwHash1)
    const unlocked = await resolveShareProjectAccess(token, { checkUnlockCookie: true })
    expect(unlocked.status).toBe('ok')

    // 密码修改后（pwHash2）旧 Cookie 立即失效！
    expect(await checkShareUnlocked(token, pwHash2)).toBe(false)
  })

  it('性质 3（≥250 组）：signShareUnlock 绝无冒号分隔符碰撞，unlockCookieName 严格符合 RFC 6265 安全字符集', async () => {
    const rng = mulberry32(0x6493_0003)

    // 反例 CE-8：旧实现 `${token}:${passwordHash ?? ''}` 在 token 含冒号时会与不同 (token, hash) 对撞！
    for (let i = 0; i < TRIALS; i++) {
      const prefix = randToken(rng, 12)
      const suffix = randToken(rng, 10)
      const sigA = signShareUnlock(`${prefix}:${suffix}`, '')
      const sigB = signShareUnlock(prefix, suffix)
      expect(sigA).not.toBe(sigB)

      // 带前后空白的 token 与 trim 后的 token 签名一致，不会因空格造成签验漂移
      expect(signShareUnlock(`  ${prefix}  `, suffix)).toBe(signShareUnlock(prefix, suffix))
    }

    // 含注入字符的 token 不能污染 Cookie 名（仅允许安全 token 字符）
    const nastyTokens = [
      'tok; Path=/; HttpOnly',
      'tok\r\nSet-Cookie: evil=1',
      '  tok=evil  ',
      'a/b\\c?d#e',
    ]
    for (const t of nastyTokens) {
      const name = unlockCookieName(t)
      expect(name).toMatch(/^fmkj-share-ok-[A-Za-z0-9_-]*$/)
    }

    // 空/纯空白 token 调用 setShareUnlockedCookie 不得写入空名 Cookie
    mocks.cookieSetCalls = []
    await setShareUnlockedCookie('   ', 'somehash')
    expect(mocks.cookieSetCalls).toHaveLength(0)

    // Host 严格匹配本机 localhost/127.0.0.1：localhost.evil.com 不得将 HTTPS Cookie 降级为 secure: false
    const prevPublicUrl = process.env.PUBLIC_URL
    try {
      process.env.PUBLIC_URL = 'https://fmkj.top'
      mocks.requestHeaders = new Headers({ host: 'localhost.evil.com' })
      mocks.cookieSetCalls = []
      await setShareUnlockedCookie('validShareToken12345678', 'hash-1')
      expect(mocks.cookieSetCalls.at(-1)?.options.secure).toBe(true)

      mocks.requestHeaders = new Headers({ host: 'localhost:3000' })
      mocks.cookieSetCalls = []
      await setShareUnlockedCookie('validShareToken12345678', 'hash-1')
      expect(mocks.cookieSetCalls.at(-1)?.options.secure).toBe(false)
    } finally {
      if (prevPublicUrl === undefined) delete process.env.PUBLIC_URL
      else process.env.PUBLIC_URL = prevPublicUrl
    }
  })

  it('性质 4（≥250 组）：extractMediaFilenameFromUrl / extractDemoPlanFilename / toShareBackdropUrl 100% 阻断路径穿越、URL 编码穿越、CRLF 控制字符与危险协议注入', () => {
    const rng = mulberry32(0x6493_0004)
    const token = 'validShareToken12345678'
    const ownProjectId = '11111111-1111-4111-8111-111111111111'
    const otherProjectId = '22222222-2222-4222-8222-222222222222'

    // 绝对禁止通过的对抗 URL 池（含反例 CE-6、CE-7）
    const adversarialUrls = [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(document.cookie)',
      'vbscript:msgbox(1)',
      'data:text/html,<script>alert(1)</script>',
      'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIi8+',
      'data:image/svg+xml;utf8,<svg onload="alert(1)"/>',
      '//evil.attacker.com/xss.png',
      '//api/media/file/public-plan.png',
      `//api/media/file/mcp-floor-${ownProjectId}-1700000001.png`,
      '//demo-plans/gy-1f-light.png',
      'file:///etc/passwd',
      '/etc/passwd',
      '../secret.png',
      '/api/media/file/..',
      '/api/media/file/.',
      '/api/media/file/%2e%2e/secret.png',
      '/api/media/file/%252e%252e%252fsecret.png',
      '/api/media/file/%25252e%25252e%25252fsecret.png',
      '/api/media/file/%252525252e%252525252e.png',
      '/api/media/file/foo%2500bar.png',
      '/api/media/file/foo%250d%250abar.png',
      '/api/media/file/..%2f..%2fetc%2fpasswd',
      '/api/media/file/foo%5cbar.png',
      '/api/media/file/foo%00bar.png',
      '/api/media/file/foo%0d%0aX-Injected:1.png',
      '/api/media/file/foo%0abar.png',
      `/api/media/file/mcp-floor-${otherProjectId}-1700000000.png/../../x`,
      '/demo-plans/..',
      '/demo-plans/.',
      '/demo-plans/../secret.png',
      '/demo-plans/%2e%2e%2fsecret.png',
      '/demo-plans/%252e%252e%252fsecret.png',
      '/demo-plans/%2e%2e/secret.png',
      '/demo-plans/a%00.png',
      '/demo-plans/a%0d%0ab.png',
      '/demo-plans/sub/plan.png',
      'https://evil.com/api/media/file/%2e%2e/secret.png',
      'https://evil.com//api/media/file/%2e%2e/secret.png',
      'https://evil.com//demo-plans/%2e%2e/secret.png',
      'https://evil.com//demo-plans/sub/plan.png',
    ]

    for (const url of adversarialUrls) {
      expect(extractMediaFilenameFromUrl(url), `media 应拒绝: ${url}`).toBeNull()
      expect(extractDemoPlanFilename(url), `demo 应拒绝: ${url}`).toBeNull()
      expect(toShareBackdropUrl(token, url, ownProjectId), `backdrop 应拒绝: ${url}`).toBeNull()
    }

    // 跨项目私有图纸（含绝对 URL 双斜杠/多斜杠与大小写变体）：必须全部归一校验并拦截返回 null (#673)
    const crossProjectVariants = [
      `/api/media/file/mcp-floor-${otherProjectId}-1700000000.png`,
      `/api//media/file/mcp-floor-${otherProjectId}-1700000000.png`,
      `https://fmkj.top//api/media/file/mcp-floor-${otherProjectId}-1700000000.png`,
      `https://fmkj.top///api//media///file/mcp-floor-${otherProjectId}-1700000000.png`,
      `HTTPS://fmkj.top//API/MEDIA/FILE/mcp-floor-${otherProjectId}-1700000000.png`,
    ]
    for (const url of crossProjectVariants) {
      expect(toShareBackdropUrl(token, url, ownProjectId), `跨项目私图应拦截: ${url}`).toBeNull()
    }

    // 250 组随机编码路径穿越与控制字符 fuzzing
    const badFragments = ['..', '%2e%2e', '%2E%2e', '%2f', '%5c', '%00', '%0d', '%0a', '/', '\\']
    for (let i = 0; i < TRIALS; i++) {
      const frag = badFragments[i % badFragments.length]!
      const prefix = rng() < 0.5 ? '/api/media/file/' : '/demo-plans/'
      const fuzzed = `${prefix}plan-${i}${frag}leak.png`
      expect(extractMediaFilenameFromUrl(fuzzed)).toBeNull()
      expect(extractDemoPlanFilename(fuzzed)).toBeNull()
      expect(toShareBackdropUrl(token, fuzzed, ownProjectId)).toBeNull()
    }

    // 合法本项目的私有图纸（含绝对 URL //api/media/file/ 归一）必须正确改写为代理路由；公开媒体与合法 demo-plan 归一放行
    const ownFile = `mcp-floor-${ownProjectId}-1700000001.png`
    const expectedProxy = `/api/share/${token}/twin-3d/backdrop?file=${encodeURIComponent(ownFile)}`
    expect(toShareBackdropUrl(token, `/api/media/file/${ownFile}`, ownProjectId)).toBe(
      expectedProxy,
    )
    expect(
      toShareBackdropUrl(token, `https://fmkj.top//api/media/file/${ownFile}`, ownProjectId),
    ).toBe(expectedProxy)
    expect(toShareBackdropUrl('   ', `/api/media/file/${ownFile}`, ownProjectId)).toBeNull()
    expect(toShareBackdropUrl(token, '/api/media/file/public-plan.webp', ownProjectId)).toBe(
      '/api/media/file/public-plan.webp',
    )
    expect(
      toShareBackdropUrl(
        token,
        'https://fmkj.top//api/media/file/public-plan.webp?width=1200',
        ownProjectId,
      ),
    ).toBe('https://fmkj.top/api/media/file/public-plan.webp?width=1200')
    expect(
      toShareBackdropUrl(token, 'https://fmkj.top//demo-plans/gy-1f-light.png', ownProjectId),
    ).toBe('https://fmkj.top/demo-plans/gy-1f-light.png')
    expect(toShareBackdropUrl(token, '/demo-plans/gy-1f-light.png', ownProjectId)).toBe(
      '/demo-plans/gy-1f-light.png',
    )
    expect(toShareBackdropUrl(token, '/blank-sheet.svg', ownProjectId)).toBe('/blank-sheet.svg')
    expect(
      toShareBackdropUrl(token, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==', ownProjectId),
    ).toBe('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==')
  })

  it('性质 5（≥250 组）：collectProjectBackdropAllowlist 面对任意畸形/损坏 pointMap & twin3d 永不崩溃，且跨项目 mcp-floor-* 零混入', () => {
    const rng = mulberry32(0x6493_0005)
    const ownId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const victimId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

    const malformedPointMaps: unknown[] = [
      null,
      undefined,
      '',
      'corrupted-json',
      12345,
      [],
      { elements: 'not-an-array', files: {} },
      { elements: [null, undefined, 42, 'str', { type: 'image', width: NaN }], files: 'bad' },
      {
        elements: [
          {
            id: 's1',
            type: 'image',
            x: 0,
            y: 0,
            width: 1200,
            height: 800,
            fileId: 'f1',
            customData: { kind: 'sheet', sheetId: 's1', name: '1F' },
          },
        ],
        files: {
          f1: {
            id: 'f1',
            dataURL: `/api/media/file/mcp-floor-${victimId}-999999.png`,
            mimeType: 'image/png',
          },
        },
      },
    ]

    for (let i = 0; i < TRIALS; i++) {
      const pm = malformedPointMaps[i % malformedPointMaps.length]
      const twin =
        rng() < 0.5
          ? 'corrupted-twin'
          : {
              backdrop2d: {
                imageUrl:
                  rng() < 0.5
                    ? `/api/media/file/mcp-floor-${victimId}-${i}.png`
                    : '/demo-plans/%2e%2e%2fsecret.png',
              },
            }

      const allowlist = collectProjectBackdropAllowlist({ id: ownId, pointMap: pm, twin3d: twin })
      for (const f of allowlist.allowedMediaFiles) {
        expect(f.includes(victimId)).toBe(false)
        expect(f.includes('..')).toBe(false)
      }
      for (const d of allowlist.allowedDemoFiles) {
        expect(d.includes('..')).toBe(false)
        expect(d.includes('%2e')).toBe(false)
      }
    }
  })
})
