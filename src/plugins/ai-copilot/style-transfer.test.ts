import { EventEmitter } from 'node:events'
import { Resolver } from 'node:dns/promises'
import https from 'node:https'

import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

import {
  assertPublicIpv4Records,
  directHttpsGet,
  downloadImage,
  extractSanitizedErrno,
  PUBLIC_DNS_SERVERS,
  resolvePublicIpv4ViaDns,
  type DirectHttpsGetFn,
  type PublicDnsResolve4Fn,
  StyleTransferError,
} from '@/plugins/ai-copilot/style-transfer'

function makeErrnoFetchError(code: string, detail = 'getaddrinfo failed media.7659118.xyz') {
  const cause = Object.assign(new Error(detail), { code })
  return new TypeError('fetch failed', { cause })
}

describe('style-transfer downloadImage 公共 DNS 兜底、SSRF 防护与脱敏 errno', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('仅提取白名单标准系统 errno，拦截一切非白名单/敏感字符串', () => {
    expect(PUBLIC_DNS_SERVERS).toEqual(['223.5.5.5', '223.6.6.6'])
    expect(extractSanitizedErrno(makeErrnoFetchError('ENOTFOUND'))).toBe('ENOTFOUND')
    expect(extractSanitizedErrno(makeErrnoFetchError('eai_again'))).toBe('EAI_AGAIN')
    expect(
      extractSanitizedErrno(
        new Error('wrap', {
          cause: new Error('inner', {
            cause: Object.assign(new Error('timeout'), { code: 'UND_ERR_CONNECT_TIMEOUT' }),
          }),
        }),
      ),
    ).toBe('UND_ERR_CONNECT_TIMEOUT')
    expect(
      extractSanitizedErrno(
        new AggregateError([Object.assign(new Error('reset'), { code: 'ECONNRESET' })], 'agg'),
      ),
    ).toBe('ECONNRESET')

    // 非白名单错误码或仅写在 message 里的字符串绝不放行
    expect(
      extractSanitizedErrno(Object.assign(new Error('oops'), { code: 'sk-CANARY-LEAK-KEY' })),
    ).toBeUndefined()
    expect(
      extractSanitizedErrno(
        Object.assign(new Error('oops'), { code: 'https://media.7659118.xyz' }),
      ),
    ).toBeUndefined()
    expect(extractSanitizedErrno(new TypeError('ENOTFOUND secret-key'))).toBeUndefined()
    expect(extractSanitizedErrno(null)).toBeUndefined()
  })

  it.each(['ENOTFOUND', 'EAI_AGAIN'] as const)(
    '首次 fetch 遇 %s 时通过公共 DNS 解析公网 IPv4 并携带原始 Host/servername 兜底下载成功',
    async (dnsCode) => {
      const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
      const ac = new AbortController()
      const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(makeErrnoFetchError(dnsCode))
      const resolve4Fn = vi.fn<PublicDnsResolve4Fn>(async () => ['104.20.23.154'])
      const httpsGetFn = vi.fn<DirectHttpsGetFn>(async () => ({ status: 200, buffer: pngBytes }))

      const buf = await downloadImage('https://media.7659118.xyz/out/pic.png?v=1', {
        signal: ac.signal,
        fetchFn,
        resolve4Fn,
        httpsGetFn,
      })

      expect(buf.equals(pngBytes)).toBe(true)
      expect(fetchFn).toHaveBeenCalledTimes(1)
      expect(resolve4Fn).toHaveBeenCalledExactlyOnceWith('media.7659118.xyz', ac.signal)
      expect(httpsGetFn).toHaveBeenCalledTimes(1)
      const callArg = httpsGetFn.mock.calls[0]![0]
      expect(callArg.ip).toBe('104.20.23.154')
      expect(callArg.url.hostname).toBe('media.7659118.xyz')
      expect(callArg.url.host).toBe('media.7659118.xyz')
      expect(callArg.url.pathname + callArg.url.search).toBe('/out/pic.png?v=1')
      expect(callArg.signal).toBe(ac.signal)
    },
  )

  it.each([
    ['回环 127.0.0.1', ['127.0.0.1']],
    ['私网 10/8', ['10.0.0.8']],
    ['云元数据 169.254.169.254', ['169.254.169.254']],
    ['私网 172.16/12', ['172.16.10.2']],
    ['私网 192.168/16', ['192.168.1.10']],
    ['CGNAT 100.64/10', ['100.64.0.1']],
    ['未指定 0.0.0.0', ['0.0.0.0']],
    ['组播 224.0.0.1', ['224.0.0.1']],
    ['保留/广播 255.255.255.255', ['255.255.255.255']],
    ['混合记录 DNS Rebinding（含 1 条私网即整批拦截）', ['104.20.23.154', '127.0.0.1']],
    ['非 IPv4 文本', ['::1']],
    ['空解析列表', []],
  ])('SSRF fail-closed：公共 DNS 返回 %s 时拒绝连接且 0 次调用 HTTPS', async (_label, ips) => {
    const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(makeErrnoFetchError('ENOTFOUND'))
    const resolve4Fn = vi.fn(async () => ips)
    const httpsGetFn = vi.fn(async () => ({ status: 200, buffer: Buffer.from('nope') }))

    const err = await downloadImage('https://media.7659118.xyz/out.png', {
      fetchFn,
      resolve4Fn,
      httpsGetFn,
    }).catch((e) => e)

    expect(err).toBeInstanceOf(StyleTransferError)
    expect((err as StyleTransferError).status).toBeUndefined()
    expect(httpsGetFn).not.toHaveBeenCalled()
    for (const ip of ips) expect(String((err as Error).message)).not.toContain(ip)
    expect(String((err as Error).message)).not.toContain('media.7659118.xyz')
  })

  it.each([
    'http://media.7659118.xyz/a.png',
    'https://127.0.0.1/a.png',
    'https://169.254.169.254/latest/meta-data/',
    'https://localhost/a.png',
    'https://service.internal/a.png',
    'https://user:secret@media.7659118.xyz/a.png',
    'https://media.7659118.xyz:8443/a.png',
  ])(
    '静态校验 fail-closed：非法/非公网 HTTPS URL (%s) 遇 ENOTFOUND 绝不触发公共 DNS 兜底',
    async (badUrl) => {
      const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(makeErrnoFetchError('ENOTFOUND'))
      const resolve4Fn = vi.fn(async () => ['104.20.23.154'])
      const httpsGetFn = vi.fn(async () => ({ status: 200, buffer: Buffer.from('nope') }))

      await expect(
        downloadImage(badUrl, { fetchFn, resolve4Fn, httpsGetFn }),
      ).rejects.toBeInstanceOf(StyleTransferError)
      expect(resolve4Fn).not.toHaveBeenCalled()
      expect(httpsGetFn).not.toHaveBeenCalled()
    },
  )

  it('公共 DNS 兜底遇 302 重定向或 500 时 fail-closed 拒绝跟随并返回带 status 的 StyleTransferError', async () => {
    for (const status of [302, 500]) {
      const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(makeErrnoFetchError('ENOTFOUND'))
      const resolve4Fn = vi.fn(async () => ['104.20.23.154'])
      const httpsGetFn = vi.fn(async () => ({ status, buffer: Buffer.alloc(0) }))

      await expect(
        downloadImage('https://media.7659118.xyz/a.png', { fetchFn, resolve4Fn, httpsGetFn }),
      ).rejects.toMatchObject({ name: 'StyleTransferError', status })
    }
  })

  it.each(['ECONNRESET', 'UND_ERR_SOCKET'] as const)(
    '遇 %s 短退避重试 1 次成功，且不触发公共 DNS 兜底',
    async (sockCode) => {
      const pngBytes = Buffer.from([1, 2, 3, 4])
      const fetchFn = vi
        .fn<typeof fetch>()
        .mockRejectedValueOnce(makeErrnoFetchError(sockCode))
        .mockResolvedValueOnce(new Response(new Uint8Array(pngBytes), { status: 200 }))
      const resolve4Fn = vi.fn(async () => ['104.20.23.154'])

      const buf = await downloadImage('https://media.7659118.xyz/retry.png', {
        fetchFn,
        resolve4Fn,
        retryBackoffMs: 1,
      })

      expect(buf.equals(pngBytes)).toBe(true)
      expect(fetchFn).toHaveBeenCalledTimes(2)
      expect(resolve4Fn).not.toHaveBeenCalled()
    },
  )

  it('遇 ECONNRESET 在退避期间若总预算 signal 中止则立即失败且不发起第 2 次请求', async () => {
    const ac = new AbortController()
    const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(makeErrnoFetchError('ECONNRESET'))

    const pending = downloadImage('https://media.7659118.xyz/abort.png', {
      signal: ac.signal,
      fetchFn,
      retryBackoffMs: 5_000,
    })
    await new Promise((r) => setTimeout(r, 15))
    ac.abort(new DOMException('Budget exceeded', 'TimeoutError'))

    await expect(pending).rejects.toMatchObject({ name: 'TimeoutError' })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('resolvePublicIpv4ViaDns 使用阿里云公共 DNS (223.5.5.5, 223.6.6.6) 并在中止时取消解析', async () => {
    const setServersSpy = vi.spyOn(Resolver.prototype, 'setServers').mockImplementation(() => {})
    const cancelSpy = vi.spyOn(Resolver.prototype, 'cancel').mockImplementation(() => {})
    const resolve4Spy = vi
      .spyOn(Resolver.prototype, 'resolve4')
      .mockResolvedValueOnce(['104.20.23.154'])

    const ips = await resolvePublicIpv4ViaDns('media.7659118.xyz', new AbortController().signal)
    expect(ips).toEqual(['104.20.23.154'])
    expect(setServersSpy).toHaveBeenCalledWith(['223.5.5.5', '223.6.6.6'])
    expect(resolve4Spy).toHaveBeenCalledWith('media.7659118.xyz')

    // 中止时立即 cancel 底层 Resolver
    resolve4Spy.mockImplementationOnce(() => new Promise(() => {}) as never)
    const ac = new AbortController()
    const pending = resolvePublicIpv4ViaDns('media.7659118.xyz', ac.signal)
    ac.abort(new DOMException('Cancelled', 'AbortError'))
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(cancelSpy).toHaveBeenCalledTimes(1)
  })

  it('directHttpsGet 严格传递直连 IPv4、Host 头、TLS servername 与 signal，并拒绝 302 与半途断流', async () => {
    let capturedOpts: Record<string, unknown> | undefined
    const reqSpy = vi.spyOn(https, 'request').mockImplementation(((
      options: Record<string, unknown>,
      cb?: (res: unknown) => void,
    ) => {
      capturedOpts = options
      const req = Object.assign(new EventEmitter(), {
        end: () => {
          const res = Object.assign(new EventEmitter(), {
            statusCode: 200,
            complete: true,
            resume: vi.fn(),
            destroy: vi.fn(),
          })
          cb?.(res)
          res.emit('data', Buffer.from('abc'))
          res.emit('data', Buffer.from('def'))
          res.emit('end')
        },
        destroy: vi.fn(),
      })
      return req as never
    }) as never)

    const ac = new AbortController()
    const url = new URL('https://media.7659118.xyz/img/out.png?x=1')
    const ok = await directHttpsGet({ ip: '104.20.23.154', url, signal: ac.signal })
    expect(ok.status).toBe(200)
    expect(ok.buffer.toString()).toBe('abcdef')
    expect(capturedOpts).toMatchObject({
      host: '104.20.23.154',
      port: 443,
      path: '/img/out.png?x=1',
      method: 'GET',
      servername: 'media.7659118.xyz',
      headers: { Host: 'media.7659118.xyz' },
      signal: ac.signal,
    })

    // 302 不跟随重定向，直接返回 status: 302 与空缓冲
    const resumeSpy = vi.fn()
    reqSpy.mockImplementationOnce(((
      _options: Record<string, unknown>,
      cb?: (res: unknown) => void,
    ) => {
      const req = Object.assign(new EventEmitter(), {
        end: () => {
          const res = Object.assign(new EventEmitter(), {
            statusCode: 302,
            headers: { location: 'https://169.254.169.254/' },
            complete: true,
            resume: resumeSpy,
            destroy: vi.fn(),
          })
          cb?.(res)
        },
        destroy: vi.fn(),
      })
      return req as never
    }) as never)
    const redir = await directHttpsGet({ ip: '104.20.23.154', url, signal: ac.signal })
    expect(redir).toEqual({ status: 302, buffer: Buffer.alloc(0) })
    expect(resumeSpy).toHaveBeenCalledTimes(1)

    // 响应半途断开（close 且 !complete）拒绝并带 ECONNRESET
    reqSpy.mockImplementationOnce(((
      _options: Record<string, unknown>,
      cb?: (res: unknown) => void,
    ) => {
      const req = Object.assign(new EventEmitter(), {
        end: () => {
          const res = Object.assign(new EventEmitter(), {
            statusCode: 200,
            complete: false,
            resume: vi.fn(),
            destroy: vi.fn(),
          })
          cb?.(res)
          res.emit('data', Buffer.from('partial'))
          res.emit('close')
        },
        destroy: vi.fn(),
      })
      return req as never
    }) as never)
    await expect(
      directHttpsGet({ ip: '104.20.23.154', url, signal: ac.signal }),
    ).rejects.toMatchObject({ code: 'ECONNRESET' })
    expect(assertPublicIpv4Records(['104.20.23.154'])).toEqual(['104.20.23.154'])
  })
})
