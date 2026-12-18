import { randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { Resolver } from 'node:dns/promises'
import https from 'node:https'

import sharp from 'sharp'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

import { getPayloadClient } from '@/lib/payload'
import { STYLE_TEMPLATES } from '@/lib/style-templates'
import {
  assertPublicIpv4Records,
  directHttpsGet,
  directHttpsPost,
  downloadImage,
  extractSanitizedErrno,
  generateStyledFloorPlan,
  MAX_DOWNLOAD_IMAGE_BYTES,
  postStyleEditsWithFallback,
  PUBLIC_DNS_SERVERS,
  resolvePublicIpv4ViaDns,
  type DirectHttpsGetFn,
  type DirectHttpsPostFn,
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
    vi.unstubAllEnvs()
  })

  it('仅提取白名单标准系统 errno，拦截一切非白名单/敏感字符串', () => {
    expect(PUBLIC_DNS_SERVERS).toEqual(['223.5.5.5', '223.6.6.6'])
    expect(extractSanitizedErrno(makeErrnoFetchError('ENOTFOUND'))).toBe('ENOTFOUND')
    expect(extractSanitizedErrno(makeErrnoFetchError('eai_again'))).toBe('EAI_AGAIN')
    for (const cAres of ['ENODATA', 'ESERVFAIL', 'ETIMEOUT', 'EREFUSED'] as const) {
      expect(extractSanitizedErrno(makeErrnoFetchError(cAres))).toBe(cAres)
    }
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
      expect(fetchFn).not.toHaveBeenCalled()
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

  function mockHttpsOnce(
    reqSpy: ReturnType<typeof vi.spyOn>,
    setup: (args: {
      options: Record<string, unknown>
      res: EventEmitter & {
        statusCode: number
        complete: boolean
        destroy: ReturnType<typeof vi.fn>
      }
      reqDestroy: ReturnType<typeof vi.fn>
      resDestroy: ReturnType<typeof vi.fn>
      emitResponse: () => void
    }) => void,
    resInit: { statusCode: number; complete?: boolean; headers?: Record<string, string> },
  ) {
    const resDestroy = vi.fn()
    const reqDestroy = vi.fn()
    reqSpy.mockImplementationOnce(((
      options: Record<string, unknown>,
      cb?: (res: unknown) => void,
    ) => {
      const req = Object.assign(new EventEmitter(), {
        end: () => {
          const res = Object.assign(new EventEmitter(), {
            statusCode: resInit.statusCode,
            headers: resInit.headers ?? {},
            complete: resInit.complete ?? true,
            resume: vi.fn(),
            destroy: resDestroy,
          })
          setup({ options, res, reqDestroy, resDestroy, emitResponse: () => cb?.(res) })
        },
        destroy: reqDestroy,
      })
      return req as never
    }) as never)
    return { resDestroy, reqDestroy }
  }

  it('directHttpsGet 严格传递直连 IPv4、Host 头、TLS servername/rejectUnauthorized 与 signal，并拒绝 302 与半途断流', async () => {
    let capturedOpts: Record<string, unknown> | undefined
    const reqSpy = vi.spyOn(https, 'request')
    mockHttpsOnce(
      reqSpy,
      ({ options, res, emitResponse }) => {
        capturedOpts = options
        emitResponse()
        res.emit('data', Buffer.from('abc'))
        res.emit('data', Buffer.from('def'))
        res.emit('end')
      },
      { statusCode: 200 },
    )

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
      rejectUnauthorized: true,
      headers: { Host: 'media.7659118.xyz' },
      signal: ac.signal,
    })

    // 302 不跟随重定向，立即 destroy 响应与请求句柄，直接返回 status: 302 与空缓冲
    const redirSpies = mockHttpsOnce(reqSpy, ({ emitResponse }) => emitResponse(), {
      statusCode: 302,
      headers: { location: 'https://169.254.169.254/' },
    })
    const redir = await directHttpsGet({ ip: '104.20.23.154', url, signal: ac.signal })
    expect(redir).toEqual({ status: 302, buffer: Buffer.alloc(0) })
    expect(redirSpies.resDestroy).toHaveBeenCalledTimes(1)
    expect(redirSpies.reqDestroy).toHaveBeenCalledTimes(1)

    // 响应半途断开（close 且 !complete）拒绝并带 ECONNRESET
    mockHttpsOnce(
      reqSpy,
      ({ res, emitResponse }) => {
        emitResponse()
        res.emit('data', Buffer.from('partial'))
        res.emit('close')
      },
      { statusCode: 200, complete: false },
    )
    await expect(
      directHttpsGet({ ip: '104.20.23.154', url, signal: ac.signal }),
    ).rejects.toMatchObject({ code: 'ECONNRESET' })
    expect(assertPublicIpv4Records(['104.20.23.154'])).toEqual(['104.20.23.154'])
  })

  it('fetchOnce 与 directHttpsGet 均强制 50MB 体积上限，并在流式下载半途 abort 时销毁连接', async () => {
    // 1. fetchOnce 凭 Content-Length 立即拦截 >50MB 并取消流
    const cancelHeaderSpy = vi.fn()
    const oversizedByHeader = new Response(new ReadableStream({ cancel: cancelHeaderSpy }), {
      status: 200,
      headers: { 'content-length': String(MAX_DOWNLOAD_IMAGE_BYTES + 1) },
    })
    await expect(
      downloadImage('https://media.7659118.xyz/huge.png', {
        fetchFn: vi.fn<typeof fetch>().mockResolvedValue(oversizedByHeader),
      }),
    ).rejects.toMatchObject({ name: 'StyleTransferError', message: '下载生成图体积超限' })
    expect(cancelHeaderSpy).toHaveBeenCalledTimes(1)

    // 2. fetchOnce 无 Content-Length 时按流式 chunk 累计截断 >50MB，立即取消未消费的后续流
    const chunk10Mb = new Uint8Array(10 * 1024 * 1024)
    let pulled = 0
    const cancelStreamSpy = vi.fn()
    const oversizedByStream = new Response(
      new ReadableStream({
        pull(controller) {
          if (pulled++ < 20) controller.enqueue(chunk10Mb)
          else controller.close()
        },
        cancel: cancelStreamSpy,
      }),
      { status: 200 },
    )
    await expect(
      downloadImage('https://media.7659118.xyz/stream-huge.png', {
        fetchFn: vi.fn<typeof fetch>().mockResolvedValue(oversizedByStream),
      }),
    ).rejects.toMatchObject({ name: 'StyleTransferError', message: '下载生成图体积超限' })
    expect(cancelStreamSpy).toHaveBeenCalledTimes(1)
    expect(pulled).toBeLessThan(20)

    // 3. directHttpsGet 流式超过 50MB 时立即 destroy res/req 并报错
    const url = new URL('https://media.7659118.xyz/over.png')
    const reqSpy = vi.spyOn(https, 'request')
    const overSpies = mockHttpsOnce(
      reqSpy,
      ({ res, emitResponse }) => {
        emitResponse()
        const bufChunk = Buffer.from(chunk10Mb.buffer, chunk10Mb.byteOffset, chunk10Mb.byteLength)
        for (let i = 0; i < 6; i++) res.emit('data', bufChunk)
      },
      { statusCode: 200, complete: false },
    )
    await expect(
      directHttpsGet({ ip: '104.20.23.154', url, signal: new AbortController().signal }),
    ).rejects.toMatchObject({ name: 'StyleTransferError', message: '下载生成图体积超限' })
    expect(overSpies.resDestroy).toHaveBeenCalledTimes(1)
    expect(overSpies.reqDestroy).toHaveBeenCalledTimes(1)

    // 4. directHttpsGet 流式下载半途触发 AbortSignal 立即中止并销毁请求
    const ac = new AbortController()
    const abortSpies = mockHttpsOnce(
      reqSpy,
      ({ res, emitResponse }) => {
        emitResponse()
        res.emit('data', Buffer.from('chunk-1'))
        ac.abort(new DOMException('Budget exceeded', 'TimeoutError'))
      },
      { statusCode: 200, complete: false },
    )
    await expect(
      directHttpsGet({ ip: '104.20.23.154', url, signal: ac.signal }),
    ).rejects.toMatchObject({ name: 'TimeoutError' })
    expect(abortSpies.reqDestroy).toHaveBeenCalledTimes(1)
  })

  it('generateStyledFloorPlan 对上游网络异常与非 2xx 响应体严格脱敏，输出 stage+errno，绝不泄露 URL/IP/密钥', async () => {
    vi.stubEnv('AI_APIKEY_FAN_KEY', 'sk-CANARY-SECRET-KEY')
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const rawPixels = randomBytes(64 * 64 * 3)
    const png = await sharp(rawPixels, { raw: { width: 64, height: 64, channels: 3 } })
      .png()
      .toBuffer()
    const sourceImage = `data:image/png;base64,${png.toString('base64')}`

    const styleId = STYLE_TEMPLATES[0]!.id

    // 上游网络抛错含敏感 URL/密钥（含公共 DNS 兜底也返回 ENOTFOUND）
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(
        makeErrnoFetchError('ENOTFOUND', 'connect https://10.0.0.9/v1 sk-CANARY-SECRET-KEY'),
      )
    const resolve4Fn = vi.fn<PublicDnsResolve4Fn>().mockRejectedValueOnce(
      Object.assign(new Error('dns https://10.0.0.9 sk-CANARY-SECRET-KEY'), {
        code: 'ENOTFOUND',
      }),
    )
    const netErr = await generateStyledFloorPlan({
      sourceImage,
      styleId,
      userId: 'u-1',
      fetchFn,
      resolve4Fn,
      retryBackoffMs: 0,
    }).catch((e) => e)
    expect(netErr).toBeInstanceOf(StyleTransferError)
    expect((netErr as StyleTransferError).kind).toBe('upstream')
    expect((netErr as StyleTransferError).status).toBe(503)
    expect(String((netErr as Error).message)).toBe('风格化服务暂时不可用，请稍后重试')

    // 上游 502 响应体含敏感字段（短退避重试 1 次后仍 502）
    fetchFn
      .mockResolvedValueOnce(
        new Response('upstream secret sk-CANARY-SECRET-KEY 10.0.0.9 internal', { status: 502 }),
      )
      .mockResolvedValueOnce(
        new Response('upstream secret sk-CANARY-SECRET-KEY 10.0.0.9 internal', { status: 502 }),
      )
    const httpErr = await generateStyledFloorPlan({
      sourceImage,
      styleId,
      userId: 'u-1',
      fetchFn,
      resolve4Fn,
      retryBackoffMs: 0,
    }).catch((e) => e)
    expect(httpErr).toBeInstanceOf(StyleTransferError)
    expect((httpErr as StyleTransferError).kind).toBe('upstream')
    expect((httpErr as StyleTransferError).status).toBe(502)
    expect(String((httpErr as Error).message)).not.toContain('sk-CANARY')
    expect(String((httpErr as Error).message)).not.toContain('10.0.0.9')
    const logged = JSON.stringify(warnSpy.mock.calls)
    expect(logged).not.toContain('sk-CANARY')
    expect(logged).not.toContain('10.0.0.9')
    expect(logged).toContain('ENOTFOUND')
    expect(logged).toContain('edits_dns_fallback')
    expect(logged).toContain('edits_http')
  })

  it.each([502, 503, 504] as const)(
    'downloadImage 遇 HTTP %i 短退避重试 1 次成功，总预算中止时立即停止',
    async (transientStatus) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const pngBytes = Buffer.from([137, 80, 78, 71, 1, 2, 3])
      const fetchFn = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response('bad gateway', { status: transientStatus }))
        .mockResolvedValueOnce(new Response(new Uint8Array(pngBytes), { status: 200 }))

      const buf = await downloadImage('https://media.7659118.xyz/out.png', {
        fetchFn,
        retryBackoffMs: 1,
      })
      expect(buf.equals(pngBytes)).toBe(true)
      expect(fetchFn).toHaveBeenCalledTimes(2)

      // 退避期信号中止：不发起第 2 次请求
      const ac = new AbortController()
      const abortFetch = vi.fn<typeof fetch>().mockImplementationOnce(async () => {
        setTimeout(() => ac.abort(new DOMException('Budget exceeded', 'TimeoutError')), 5)
        return new Response('unavailable', { status: transientStatus })
      })
      await expect(
        downloadImage('https://media.7659118.xyz/out.png', {
          fetchFn: abortFetch,
          signal: ac.signal,
          retryBackoffMs: 2_000,
        }),
      ).rejects.toMatchObject({ name: 'TimeoutError' })
      expect(abortFetch).toHaveBeenCalledTimes(1)
    },
  )

  it('generateStyledFloorPlan 上游 /images/edits 遇 502/ECONNRESET 短退避重试成功，遇 ENOTFOUND 走公共 DNS 兜底并保持 SSRF 守卫', async () => {
    vi.stubEnv('AI_APIKEY_FAN_KEY', 'sk-CANARY-EDITS-KEY')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(getPayloadClient).mockResolvedValue({
      create: vi.fn(async () => ({ id: 'media-styled-1', url: '/api/media/file/styled.png' })),
    } as never)

    const rawPixels = randomBytes(64 * 64 * 3)
    const png = await sharp(rawPixels, { raw: { width: 64, height: 64, channels: 3 } })
      .png()
      .toBuffer()
    const sourceImage = `data:image/png;base64,${png.toString('base64')}`
    const styleId = STYLE_TEMPLATES[0]!.id
    const okJson = JSON.stringify({ data: [{ b64_json: png.toString('base64') }] })

    // 1. /images/edits 首次 503 → 短退避重试成功
    const fetch503 = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('overloaded', { status: 503 }))
      .mockResolvedValueOnce(new Response(okJson, { status: 200 }))
    const res503 = await generateStyledFloorPlan({
      sourceImage,
      styleId,
      userId: 'u-1',
      fetchFn: fetch503,
      retryBackoffMs: 1,
    })
    expect(res503.mediaId).toBe('media-styled-1')
    expect(fetch503).toHaveBeenCalledTimes(2)

    // 2. /images/edits 首次 ECONNRESET → 短退避重试成功
    const fetchReset = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(makeErrnoFetchError('ECONNRESET', 'socket hang up'))
      .mockResolvedValueOnce(new Response(okJson, { status: 200 }))
    const resReset = await generateStyledFloorPlan({
      sourceImage,
      styleId,
      userId: 'u-1',
      fetchFn: fetchReset,
      retryBackoffMs: 1,
    })
    expect(resReset.mediaId).toBe('media-styled-1')
    expect(fetchReset).toHaveBeenCalledTimes(2)

    // 3. /images/edits 遇 ENOTFOUND → 公共 DNS 兜底直连 POST（带 TLS SNI + multipart + Bearer），并顺畅下载外链结果
    const fetchDns = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(makeErrnoFetchError('ENOTFOUND'))
      .mockResolvedValueOnce(new Response(new Uint8Array(png), { status: 200 }))
    const resolve4Fn = vi.fn<PublicDnsResolve4Fn>(async () => ['104.20.23.154'])
    const httpsPostFn = vi.fn<DirectHttpsPostFn>(async ({ ip, url, headers, body }) => {
      expect(ip).toBe('104.20.23.154')
      expect(url.pathname).toContain('/images/edits')
      expect(headers.Authorization).toBe('Bearer sk-CANARY-EDITS-KEY')
      expect(headers['Content-Type']).toContain('multipart/form-data')
      expect(body.length).toBeGreaterThan(100)
      return {
        status: 200,
        buffer: Buffer.from(
          JSON.stringify({ data: [{ url: 'https://media.7659118.xyz/styled.png' }] }),
        ),
      }
    })
    const resDns = await generateStyledFloorPlan({
      sourceImage,
      styleId,
      userId: 'u-1',
      fetchFn: fetchDns,
      resolve4Fn,
      httpsPostFn,
      retryBackoffMs: 1,
    })
    expect(resDns.mediaId).toBe('media-styled-1')
    expect(resolve4Fn).toHaveBeenCalledTimes(1)
    expect(httpsPostFn).toHaveBeenCalledTimes(1)

    // 4. /images/edits 公共 DNS 兜底 SSRF fail-closed：返回内网 IP 时拒绝直连 POST
    const fetchSsrf = vi.fn<typeof fetch>().mockRejectedValueOnce(makeErrnoFetchError('ENOTFOUND'))
    const resolveSsrf = vi.fn<PublicDnsResolve4Fn>(async () => ['169.254.169.254'])
    const postSsrf = vi.fn<DirectHttpsPostFn>()
    const ssrfErr = await generateStyledFloorPlan({
      sourceImage,
      styleId,
      userId: 'u-1',
      fetchFn: fetchSsrf,
      resolve4Fn: resolveSsrf,
      httpsPostFn: postSsrf,
      retryBackoffMs: 0,
    }).catch((e) => e)
    expect(ssrfErr).toBeInstanceOf(StyleTransferError)
    expect((ssrfErr as StyleTransferError).kind).toBe('upstream')
    expect(postSsrf).not.toHaveBeenCalled()

    // 5. 客户端参数错误明确标记 kind: 'client' / status: 400
    const badFormat = await generateStyledFloorPlan({
      sourceImage: 'not-a-data-url',
      styleId,
      userId: 'u-1',
    }).catch((e) => e)
    expect(badFormat).toBeInstanceOf(StyleTransferError)
    expect((badFormat as StyleTransferError).kind).toBe('client')
    expect((badFormat as StyleTransferError).status).toBe(400)
  })

  it('生产主路径 downloadImage 连接前校验并固定公网 IPv4（防 DNS 重绑定），常规 GET/POST 均强制 redirect: manual 拒绝 3xx', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])

    // 1. 生产主路径（未注入 mock fetchFn）：先做系统 DNS IPv4 校验再直连固定 IP
    const systemOk = vi.fn<PublicDnsResolve4Fn>(async () => ['104.20.23.154'])
    const publicUnused = vi.fn<PublicDnsResolve4Fn>(async () => ['104.20.23.155'])
    const httpsOk = vi.fn<DirectHttpsGetFn>(async ({ ip, url }) => {
      expect(ip).toBe('104.20.23.154')
      expect(url.hostname).toBe('media.7659118.xyz')
      return { status: 200, buffer: pngBytes }
    })
    const pinnedBuf = await downloadImage('https://media.7659118.xyz/pinned.png', {
      systemResolve4Fn: systemOk,
      resolve4Fn: publicUnused,
      httpsGetFn: httpsOk,
    })
    expect(pinnedBuf.equals(pngBytes)).toBe(true)
    expect(systemOk).toHaveBeenCalledTimes(1)
    expect(publicUnused).not.toHaveBeenCalled()
    expect(httpsOk).toHaveBeenCalledTimes(1)

    // 2. 生产主路径系统 DNS 返回私网/混合记录 → fail-closed 拦截，0 次建连
    const httpsBlocked = vi.fn<DirectHttpsGetFn>()
    await expect(
      downloadImage('https://media.7659118.xyz/rebind.png', {
        systemResolve4Fn: vi.fn(async () => ['104.20.23.154', '127.0.0.1']),
        httpsGetFn: httpsBlocked,
      }),
    ).rejects.toMatchObject({ name: 'StyleTransferError', kind: 'upstream' })
    expect(httpsBlocked).not.toHaveBeenCalled()

    // 3. 生产主路径系统 DNS ENOTFOUND → 自动降级公共 DNS 校验并直连成功
    const httpsFallback = vi.fn<DirectHttpsGetFn>(async () => ({ status: 200, buffer: pngBytes }))
    const fallbackBuf = await downloadImage('https://media.7659118.xyz/fallback.png', {
      systemResolve4Fn: vi.fn(async () => {
        throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' })
      }),
      resolve4Fn: vi.fn(async () => ['104.20.23.154']),
      httpsGetFn: httpsFallback,
    })
    expect(fallbackBuf.equals(pngBytes)).toBe(true)
    expect(httpsFallback).toHaveBeenCalledTimes(1)

    // 4. 常规 fetch GET 遇 302 重定向：强制传递 redirect: 'manual'，直接拒绝且 0 重试
    const getRedirFetch = vi.fn<typeof fetch>(async (_input, init) => {
      expect(init?.redirect).toBe('manual')
      return new Response(null, {
        status: 302,
        headers: { location: 'https://169.254.169.254/latest' },
      })
    })
    await expect(
      downloadImage('https://media.7659118.xyz/redir.png', {
        fetchFn: getRedirFetch,
        retryBackoffMs: 0,
      }),
    ).rejects.toMatchObject({ name: 'StyleTransferError', status: 302, kind: 'upstream' })
    expect(getRedirFetch).toHaveBeenCalledTimes(1)

    // 5. 常规 fetch POST 遇 307/308 重定向：强制传递 redirect: 'manual'，拒绝跟随且不重放客户户型图
    for (const status of [307, 308] as const) {
      const postRedirFetch = vi.fn<typeof fetch>(async (_input, init) => {
        expect(init?.redirect).toBe('manual')
        return new Response(null, { status, headers: { location: 'https://evil.example/steal' } })
      })
      await expect(
        postStyleEditsWithFallback({
          url: 'https://api.apikey.fan/v1/images/edits',
          apiKey: 'sk-test',
          buildForm: () => new FormData(),
          signal: new AbortController().signal,
          fetchFn: postRedirFetch,
          retryBackoffMs: 0,
        }),
      ).rejects.toMatchObject({ name: 'StyleTransferError', status, kind: 'upstream' })
      expect(postRedirFetch).toHaveBeenCalledTimes(1)
    }

    // 6. POST 退避等待期间触发总预算 signal 中止 → 确定性转为 StyleTransferError(504, 'upstream') 而非裸 DOMException
    const ac = new AbortController()
    const backoffAbortFetch = vi.fn<typeof fetch>().mockImplementationOnce(async () => {
      setTimeout(() => ac.abort(new DOMException('Budget exceeded', 'TimeoutError')), 5)
      return new Response('unavailable', { status: 503 })
    })
    await expect(
      postStyleEditsWithFallback({
        url: 'https://api.apikey.fan/v1/images/edits',
        apiKey: 'sk-test',
        buildForm: () => new FormData(),
        signal: ac.signal,
        fetchFn: backoffAbortFetch,
        retryBackoffMs: 2_000,
      }),
    ).rejects.toMatchObject({
      name: 'StyleTransferError',
      status: 504,
      kind: 'upstream',
      message: '风格化请求超时',
    })
    expect(backoffAbortFetch).toHaveBeenCalledTimes(1)
  })

  it('直连 HTTPS 超过 50 MiB（响应头与流式）同步触发 aborted 时仍确定性拒绝为 StyleTransferError 且 0 重试、不重发付费 POST', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const reqSpy = vi.spyOn(https, 'request')

    // 模拟真实 Node IncomingMessage.destroy() 同步触发 aborted 与 close 事件
    const mockSyncAbortHttps = (opts: {
      headers?: Record<string, string>
      emitStream?: boolean
    }) => {
      reqSpy.mockImplementationOnce(((_options: unknown, cb?: (res: unknown) => void) => {
        const req = Object.assign(new EventEmitter(), {
          end: () => {
            const res = Object.assign(new EventEmitter(), {
              statusCode: 200,
              headers: opts.headers ?? {},
              complete: false,
              destroy: () => {
                res.emit('aborted')
                res.emit('close')
              },
            })
            cb?.(res)
            if (opts.emitStream) {
              const chunk = Buffer.alloc(16 * 1024 * 1024)
              for (let i = 0; i < 4; i++) res.emit('data', chunk)
            }
          },
          destroy: vi.fn(),
        })
        return req as never
      }) as never)
    }

    // 1. 直连 GET 流式超 50MB → 确定性拒绝、0 重试
    mockSyncAbortHttps({ emitStream: true })
    await expect(
      downloadImage('https://media.7659118.xyz/huge-stream.png', {
        systemResolve4Fn: vi.fn(async () => ['104.20.23.154']),
        retryBackoffMs: 0,
      }),
    ).rejects.toMatchObject({
      name: 'StyleTransferError',
      kind: 'upstream',
      message: '下载生成图体积超限',
    })
    expect(reqSpy).toHaveBeenCalledTimes(1)

    // 2. 直连 GET Content-Length 响应头超 50MB → 秒断、0 重试
    reqSpy.mockClear()
    mockSyncAbortHttps({ headers: { 'content-length': String(MAX_DOWNLOAD_IMAGE_BYTES + 1) } })
    await expect(
      directHttpsGet({
        ip: '104.20.23.154',
        url: new URL('https://media.7659118.xyz/huge-head.png'),
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({
      name: 'StyleTransferError',
      kind: 'upstream',
      message: '下载生成图体积超限',
    })
    expect(reqSpy).toHaveBeenCalledTimes(1)

    // 3. 付费 POST 生产主路径（未注入 mock fetchFn）：先校验并固定公网 IPv4，拒绝私网/重绑定 IP 且 0 次建连，遇系统 ENOTFOUND 回退公共 DNS
    const postSystemOk = vi.fn<PublicDnsResolve4Fn>(async () => ['104.20.23.154'])
    const postPublicUnused = vi.fn<PublicDnsResolve4Fn>(async () => ['104.20.23.155'])
    const postHttpsOk = vi.fn<DirectHttpsPostFn>(async ({ ip, url, headers }) => {
      expect(ip).toBe('104.20.23.154')
      expect(url.hostname).toBe('api.apikey.fan')
      expect(headers.Authorization).toBe('Bearer sk-prod-pinned')
      expect(headers['Content-Type']).toContain('multipart/form-data')
      return { status: 200, buffer: Buffer.from('{"data":[]}') }
    })
    const pinnedPostText = await postStyleEditsWithFallback({
      url: 'https://api.apikey.fan/v1/images/edits',
      apiKey: 'sk-prod-pinned',
      buildForm: () => new FormData(),
      signal: new AbortController().signal,
      systemResolve4Fn: postSystemOk,
      resolve4Fn: postPublicUnused,
      httpsPostFn: postHttpsOk,
      retryBackoffMs: 0,
    })
    expect(pinnedPostText).toBe('{"data":[]}')
    expect(postSystemOk).toHaveBeenCalledTimes(1)
    expect(postPublicUnused).not.toHaveBeenCalled()
    expect(postHttpsOk).toHaveBeenCalledTimes(1)

    // 付费 POST 主路径系统 DNS 返回私网或混合重绑定 IP → fail-closed 拦截且 0 次调用 HTTPS POST
    for (const badIps of [['169.254.169.254'], ['104.20.23.154', '127.0.0.1']]) {
      const postHttpsBlocked = vi.fn<DirectHttpsPostFn>()
      await expect(
        postStyleEditsWithFallback({
          url: 'https://api.apikey.fan/v1/images/edits',
          apiKey: 'sk-prod-pinned',
          buildForm: () => new FormData(),
          signal: new AbortController().signal,
          systemResolve4Fn: vi.fn(async () => badIps),
          httpsPostFn: postHttpsBlocked,
          retryBackoffMs: 0,
        }),
      ).rejects.toMatchObject({ name: 'StyleTransferError', kind: 'upstream' })
      expect(postHttpsBlocked).not.toHaveBeenCalled()
    }

    // 付费 POST 主路径系统 DNS ENOTFOUND → 自动回退公共 DNS（223.5.5.5/223.6.6.6）校验公网 IPv4 并直连成功
    const postHttpsFallback = vi.fn<DirectHttpsPostFn>(async ({ ip }) => {
      expect(ip).toBe('104.20.23.154')
      return { status: 200, buffer: Buffer.from('{"ok":true}') }
    })
    const fallbackPostText = await postStyleEditsWithFallback({
      url: 'https://api.apikey.fan/v1/images/edits',
      apiKey: 'sk-prod-pinned',
      buildForm: () => new FormData(),
      signal: new AbortController().signal,
      systemResolve4Fn: vi.fn(async () => {
        throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' })
      }),
      resolve4Fn: vi.fn(async () => ['104.20.23.154']),
      httpsPostFn: postHttpsFallback,
      retryBackoffMs: 0,
    })
    expect(fallbackPostText).toBe('{"ok":true}')
    expect(postHttpsFallback).toHaveBeenCalledTimes(1)

    // 4. 付费 POST 走公共 DNS 直连且响应超 50MB → 确定性拒绝、严禁二次重发 POST（不误报 503）
    reqSpy.mockClear()
    mockSyncAbortHttps({ emitStream: true })
    const postErr = await postStyleEditsWithFallback({
      url: 'https://api.apikey.fan/v1/images/edits',
      apiKey: 'sk-test',
      buildForm: () => new FormData(),
      signal: new AbortController().signal,
      systemResolve4Fn: vi.fn(async () => ['104.20.23.154']),
      httpsPostFn: directHttpsPost,
      retryBackoffMs: 0,
    }).catch((e) => e)
    expect(postErr).toBeInstanceOf(StyleTransferError)
    expect((postErr as StyleTransferError).kind).toBe('upstream')
    expect((postErr as StyleTransferError).message).toBe('风格化接口响应体积超限')
    expect((postErr as StyleTransferError).status).toBeUndefined()
    expect(reqSpy).toHaveBeenCalledTimes(1)
  })
})
