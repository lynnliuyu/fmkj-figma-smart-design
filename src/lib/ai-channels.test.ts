import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as fx from '@/test-utils/ui-fixtures'
import * as ch from './ai-channels'
import { open } from './ai-channels-crypto'
import * as http from './ai-channels-http'
import { rateLimitSize, resetRateLimits } from './rate-limit'

const BASE_URL = 'https://api.example.com/v1'
const EVIL_URL = 'https://evil.example.com/v1'
const jsonFetch =
  (body: unknown, ok = true, status = 200) =>
  async () => ({
    ok,
    status,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
const okFetch = jsonFetch('{}')
const fakePayload = (channels?: ch.AiChannelRow[]) =>
  fx.createMemoryPayload({ u1: fx.makeUserChannelsDoc(channels) })
const add = (p: any, key = 'c1', over?: Record<string, unknown> | string, uid = 'u1') =>
  ch.createChannel(
    p,
    uid,
    fx.makeChannelInput(key, typeof over === 'string' ? fx.kv(over) : over) as never,
  )
const upd = (p: any, patch: Record<string, unknown> | string, key = 'c1', uid = 'u1') =>
  ch.updateChannel(p, uid, key, (typeof patch === 'string' ? fx.kv(patch) : patch) as never)
const stored0 = (db: Map<string, any>, uid = 'u1') => ch.readChannels(db.get(uid))[0]
const expectStatus = (p: Promise<unknown>, status: number, message?: string) =>
  expect(p).rejects.toMatchObject(message ? { status, message } : { status })

beforeEach(() => {
  process.env.PAYLOAD_SECRET = 'unit-test-payload-secret-0123456789abcdef'
  resetRateLimits()
})
afterEach(() => vi.restoreAllMocks())

describe('渠道 CRUD', () => {
  it('新增：密文入库，明文不入库，响应只回 hint', async () => {
    const { payload, db } = fakePayload()
    const created = await add(payload, 'my-gw', {
      label: '我的网关',
      apiKey: 'sk-1234567890abcd',
      models: ['gpt-4o', 'gpt-4o-mini'],
    })
    expect(created).toEqual(
      fx.kv(
        `key=my-gw|label=我的网关|baseUrl=${BASE_URL}|apiKeyHint=...abcd|enabled=true|lastCheckedAt=null|lastCheckOk=null|lastCheckError=null`,
        { models: ['gpt-4o', 'gpt-4o-mini'] },
      ),
    )
    const stored = ch.readChannels(db.get('u1'))
    expect(stored).toHaveLength(1)
    expect(stored[0].apiKeyCipher!.startsWith('v1:')).toBe(true)
    expect(stored[0].apiKeyCipher).not.toContain('sk-1234567890abcd')
    expect(open(stored[0].apiKeyCipher!)).toBe('sk-1234567890abcd')
    expect((db.get('u1')!.companyProfile as Record<string, unknown>).name).toBe('抬头一')
  })

  it('新增：重复 key 拒绝；同一用户内唯一', async () => {
    const { payload } = fakePayload()
    const body = fx.makeChannelInput('dup', fx.kv('label=x|apiKey=sk-aaaaaaaa')) as never
    await ch.createChannel(payload, 'u1', body)
    await expect(ch.createChannel(payload, 'u1', body)).rejects.toBeInstanceOf(
      ch.AiChannelInputError,
    )
    const other = fx.createMemoryPayload({ u2: fx.makeUserChannelsDoc() })
    await expect(ch.createChannel(other.payload, 'u2', body)).resolves.toBeTruthy()
  })

  it('修改：key 留空表示不换，原有密文保留', async () => {
    const { payload, db } = fakePayload()
    await add(payload, 'c1', 'label=原名|apiKey=sk-original-key')
    const before = stored0(db).apiKeyCipher
    const updated = await upd(
      payload,
      fx.kv(`label=新名字|baseUrl=${BASE_URL}|apiKey=|enabled=false`, { models: ['m1'] }),
    )
    expect([updated.label, updated.enabled, stored0(db).apiKeyCipher]).toEqual([
      '新名字',
      false,
      before,
    ])
  })

  it('修改：填了新 key 则重新加密；换地址会清掉旧的检查结果', async () => {
    const row = fx.kv(
      `key=c1|label=x|baseUrl=${BASE_URL}|apiKeyCipher=PLACEHOLDER|apiKeyHint=...wxyz|lastCheckedAt=2026-01-01T00:00:00.000Z|lastCheckOk=true`,
    ) as ch.AiChannelRow
    const { payload, db } = fakePayload([row])
    const updated = await upd(payload, 'label=x|baseUrl=https://api2.example.com/v1|apiKey=')
    expect([updated.lastCheckOk, stored0(db).lastCheckedAt, stored0(db).apiKeyCipher]).toEqual([
      null,
      null,
      'PLACEHOLDER',
    ])
  })

  it('删除：只删自己的那一条', async () => {
    const { payload, db } = fakePayload()
    await add(payload, 'a', 'apiKey=sk-aaaaaaaa')
    await add(payload, 'b', 'apiKey=sk-bbbbbbbb')
    await ch.deleteChannel(payload, 'u1', 'a')
    expect(ch.readChannels(db.get('u1')).map((c) => c.key)).toEqual(['b'])
    await expectStatus(ch.deleteChannel(payload, 'u1', 'a'), 404)
  })

  it('列表：只返回可见字段，且不含密文', async () => {
    const { payload } = fakePayload()
    await add(payload, 'c1', 'apiKey=sk-very-secret-key')
    const list = await ch.listChannels(payload, 'u1')
    expect(list).toHaveLength(1)
    expect(Object.keys(list[0]).sort()).toEqual(
      'apiKeyHint|baseUrl|enabled|key|label|lastCheckError|lastCheckOk|lastCheckedAt|models'.split(
        '|',
      ),
    )
    expect(JSON.stringify(list)).not.toContain('sk-very-secret-key')
  })

  it('入参白名单：请求体里的 userId / lastCheckOk 被丢弃', async () => {
    const { payload, db } = fx.createMemoryPayload({
      u1: fx.makeUserChannelsDoc(),
      u2: fx.makeUserChannelsDoc(),
    })
    await add(
      payload,
      'c1',
      'apiKey=sk-aaaaaaaa|userId=u2|lastCheckOk=true|lastCheckedAt=2020-01-01T00:00:00.000Z',
    )
    expect(stored0(db).lastCheckOk).toBeUndefined()
    expect(ch.readChannels(db.get('u2'))).toHaveLength(0)
  })
})

describe('复核补的回归：局部更新、类型闸、长度闸', () => {
  const seeded = async () => {
    const { payload, db } = fakePayload()
    await add(payload, 'c1', {
      label: '原名',
      apiKey: 'sk-original-key-1234',
      models: ['m1', 'm2', 'm3'],
    })
    return {
      payload,
      u1: () => stored0(db),
      patch: (p: Record<string, unknown>) => upd(payload, p),
    }
  }

  it('PATCH 只改 label：已存的模型列表**不能被清空**', async () => {
    const { patch, u1 } = await seeded()
    expect((await patch({ label: '新名字' })).models).toEqual(['m1', 'm2', 'm3'])
    expect(u1().models).toEqual(['m1', 'm2', 'm3'])
  })
  it('PATCH 显式传 models: [] 才是清空', async () => {
    expect((await (await seeded()).patch({ models: [] })).models).toEqual([])
  })
  it('PATCH 不带 baseUrl 也可（沿用原值），不会 400', async () => {
    expect((await (await seeded()).patch({ label: '只改名字' })).baseUrl).toBe(BASE_URL)
  })
  it('PATCH baseUrl: "" 保留原值（旧前端用空串表示不修改）', async () => {
    const { patch, u1 } = await seeded()
    expect([(await patch({ baseUrl: '' })).baseUrl, u1().baseUrl]).toEqual([BASE_URL, BASE_URL])
  })
  it('PATCH label: "" → 400「请填写渠道显示名」，原值不变', async () => {
    const { patch, u1 } = await seeded()
    await expectStatus(patch({ label: '' }), 400, '请填写渠道显示名')
    expect(u1().label).toBe('原名')
  })
  it('PATCH enabled: "false"（字符串）→ 400，绝不静默当成 true 或回退', async () => {
    const { patch, u1 } = await seeded()
    await expectStatus(patch({ enabled: 'false' }), 400)
    expect(u1().enabled).toBe(true)
  })
  it('PATCH enabled: false（真布尔）生效', async () => {
    expect((await (await seeded()).patch({ enabled: false })).enabled).toBe(false)
  })
  it('CREATE enabled: "false"（字符串）→ 400', async () => {
    await expectStatus(add(fakePayload().payload, 'c1', { enabled: 'false' }), 400)
  })
  it('models 传字符串 → 400（否则会被当成空数组清空）', async () => {
    await expectStatus((await seeded()).patch({ models: 'm1' }), 400)
  })
  it('label 超 60 字 → 400，不静默截断（与集合层 maxLength 一致）', async () => {
    const { payload, patch, u1 } = await seeded()
    await expectStatus(patch({ label: 'x'.repeat(61) }), 400)
    expect(u1().label).toBe('原名')
    await expectStatus(add(payload, 'c2', { label: 'y'.repeat(61) }), 400)
  })
  it('baseUrl 超 300 字 → 400，不落库（overrideAccess 写库不受 schema maxLength 约束）', async () => {
    const { patch, u1 } = await seeded()
    const longUrl = `https://${'a'.repeat(60)}.example.com/${'p'.repeat(250)}`
    expect(longUrl.length).toBeGreaterThan(300)
    await expectStatus(patch({ baseUrl: longUrl }), 400)
    expect(u1().baseUrl).toBe(BASE_URL)
  })
  it('渠道数量上限：第 21 个 400', async () => {
    const { payload } = fakePayload()
    for (let i = 0; i < 20; i += 1) await add(payload, `c${i}`)
    await expectStatus(add(payload, 'c20'), 400)
  })
})

describe('/test：格式不合法的 :key 不消耗限流配额', () => {
  it('8KB 的垃圾 key：404 且限流表里一条都不留', async () => {
    const { payload } = fakePayload()
    for (let i = 0; i < 40; i += 1)
      await expectStatus(ch.testChannel(payload, 'u1', 'x'.repeat(8192)), 404)
    expect(rateLimitSize()).toBe(0)
  })

  it('垃圾 key 打满 40 次之后，真实渠道的配额一点没被吃掉', async () => {
    const { payload } = fakePayload()
    await add(payload, 'real', 'label=真实渠道|apiKey=sk-real-quota')
    for (let i = 0; i < 40; i += 1)
      await expectStatus(ch.testChannel(payload, 'u1', 'z'.repeat(8192)), 404)
    for (let i = 0; i < 10; i += 1)
      await expect(ch.testChannel(payload, 'u1', 'real', okFetch)).resolves.toBeTruthy()
    await expectStatus(ch.testChannel(payload, 'u1', 'real', okFetch), 429)
  })
})

describe('越权：A 用户操作不到 B 用户的渠道', () => {
  const seed = () =>
    fx.createMemoryPayload({ A: fx.makeUserChannelsDoc(), B: fx.makeUserChannelsDoc() })
  const bChan = (over?: string) =>
    fx.makeChannelInput(
      'b-only',
      fx.kv(`label=B 的渠道|apiKey=sk-b${over ? `|${over}` : ''}`),
    ) as never

  it('A 改 / 删 / 测 B 的渠道一律 404，且 B 的数据不变', async () => {
    const { payload, db } = seed()
    await add(payload, 'b-only', 'label=B 的渠道|apiKey=sk-b-secret', 'B')
    const before = structuredClone(db.get('B'))
    await expectStatus(
      upd(payload, `label=被 A 改了|baseUrl=${EVIL_URL}|apiKey=sk-a-injected`, 'b-only', 'A'),
      404,
    )
    await expectStatus(ch.deleteChannel(payload, 'A', 'b-only'), 404)
    await expectStatus(ch.testChannel(payload, 'A', 'b-only'), 404)
    expect(db.get('B')).toEqual(before)
  })

  it('HTTP 层：请求体里塞 userId=B 也改不到 B（userId 只来自会话）', async () => {
    const { payload, db } = seed()
    await http.handleCreateChannel({ userId: 'B', payload }, bChan())
    const before = structuredClone(db.get('B'))
    const res = await http.handleCreateChannel(
      { userId: 'A', payload },
      bChan(`label=A 想覆盖 B|baseUrl=${EVIL_URL}|apiKey=sk-a|userId=B`),
    )
    expect(res.status).toBe(201)
    expect(db.get('B')).toEqual(before)
    expect(ch.readChannels(db.get('A')).map((c) => c.key)).toEqual(['b-only'])
  })

  it('HTTP 层：PATCH / DELETE B 的 key → 404，B 不变', async () => {
    const { payload, db } = seed()
    await http.handleCreateChannel({ userId: 'B', payload }, bChan('label=B'))
    const before = structuredClone(db.get('B'))
    const sessA = { userId: 'A', payload }
    expect(
      (await http.handleUpdateChannel(sessA, 'b-only', { label: 'hijack', baseUrl: EVIL_URL }))
        .status,
    ).toBe(404)
    expect((await http.handleDeleteChannel(sessA, 'b-only')).status).toBe(404)
    expect(db.get('B')).toEqual(before)
  })
})

describe('密文绝不出现在任何响应里', () => {
  it('CRUD + 检查的全部响应 JSON 都不含密文与明文', async () => {
    const { payload, db } = fakePayload()
    const plain = 'sk-super-secret-value-9876'
    const sess = { userId: 'u1', payload }
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const r1 = await http.handleCreateChannel(
      sess,
      fx.makeChannelInput('c1', { apiKey: plain }) as never,
    )
    const cipher = stored0(db).apiKeyCipher!
    expect(cipher.length).toBeGreaterThan(0)

    const responses = [
      r1,
      await http.handleListChannels(sess),
      await http.handleUpdateChannel(sess, 'c1', { label: 'C1b', baseUrl: BASE_URL }),
      await http.handleTestChannel(sess, 'c1', jsonFetch({ data: [{ id: 'gpt-4o' }] })),
      await http.handleListChannels(sess),
      await http.handleDeleteChannel(sess, 'c1'),
    ]
    for (const res of responses) {
      const text = await res.text()
      fx.expectTexts(text, '', [cipher, plain, 'apiKeyCipher'])
      expect(text.toLowerCase()).not.toContain('v1:')
    }
  })
})

describe('testChannel：写回 lastCheck* 且日志不含密钥', () => {
  const prep = async (apiKey: string) => {
    const { payload, db } = fakePayload()
    const logSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await add(payload, 'c1', { apiKey })
    return { payload, db, logSpy, warnSpy }
  }

  it('成功：写回 ok=true、模型名，日志不含 key', async () => {
    const { payload, db, logSpy, warnSpy } = await prep('sk-please-dont-log-me')
    const result = await ch.testChannel(
      payload,
      'u1',
      'c1',
      jsonFetch({ data: [{ id: 'gpt-4o' }, { id: 'gpt-4o-mini' }] }),
    )
    expect(result).toMatchObject({ ok: true, models: ['gpt-4o', 'gpt-4o-mini'] })
    const stored = stored0(db)
    expect(stored.lastCheckOk).toBe(true)
    expect(stored.lastCheckedAt).toBeTruthy()
    fx.expectTexts(JSON.stringify([...logSpy.mock.calls, ...warnSpy.mock.calls]), '', [
      'sk-please-dont-log-me',
      stored.apiKeyCipher!,
    ])
  })

  it('失败：401 写回可读错误，仍不泄露 key', async () => {
    const { payload, db } = await prep('sk-bad-key')
    const result = await ch.testChannel(payload, 'u1', 'c1', jsonFetch('unauthorized', false, 401))
    expect(result).toMatchObject({ ok: false, error: '密钥无效或没有权限' })
    expect(JSON.stringify(result)).not.toContain('sk-bad-key')
    expect(stored0(db).lastCheckError).toBe('密钥无效或没有权限')
  })

  it('限流：同一渠道每分钟最多 10 次', async () => {
    const { payload } = await prep('sk-rate-limit')
    for (let i = 0; i < 10; i += 1)
      await expect(ch.testChannel(payload, 'u1', 'c1', okFetch)).resolves.toBeTruthy()
    await expectStatus(ch.testChannel(payload, 'u1', 'c1', okFetch), 429)
  })

  it('解密失败（换过 secret）显式报错，不静默放过', async () => {
    const { payload, db } = await prep('sk-will-be-unopenable')
    process.env.PAYLOAD_SECRET = 'a-brand-new-secret'
    const result = await ch.testChannel(payload, 'u1', 'c1', okFetch)
    expect(result.ok).toBe(false)
    expect(result.error).toContain('无法解密')
    expect(stored0(db).lastCheckOk).toBe(false)
  })
})

describe('publicChannel', () => {
  it('未知字段不会漏出去（只挑白名单字段）', () => {
    const out = ch.publicChannel(
      fx.kv(
        'key=k|label=L|baseUrl=https://a.example.com|apiKeyCipher=v1:SECRET|userId=someone-else|id=row-1',
      ) as never,
    )
    fx.expectTexts(JSON.stringify(out), '', 'SECRET|someone-else')
  })
})
