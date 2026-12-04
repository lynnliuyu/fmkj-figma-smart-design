import { beforeEach, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({ find: vi.fn(), update: vi.fn(), delete: vi.fn() }))
vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => mock }))
vi.mock('@/lib/pg-row-lock', () => {
  let queue: Promise<unknown> = Promise.resolve()
  return {
    lockRow: async () => [{ id: 'ticket' }],
    withPostgresTransaction: (_payload: unknown, run: (req: object) => Promise<unknown>) => {
      const job = queue.then(() => run({ transactionID: 'test' }))
      queue = job.catch(() => undefined)
      return job
    },
  }
})

import { verifyAndConsumeEmailOtp } from '@/lib/email-otp'
import { confirmQrToken, hashToken, readToken } from '@/lib/mp/auth'
import { authRateLimit, resetRateLimits } from '@/lib/rate-limit'

let record: Record<string, unknown> | null
beforeEach(() => {
  vi.clearAllMocks()
  resetRateLimits()
  record = { id: 'ticket', expiresAt: new Date(Date.now() + 60_000).toISOString() }
  mock.find.mockImplementation(async () => ({ docs: record ? [{ ...record }] : [] }))
  mock.update.mockImplementation(async ({ data }) => {
    record = { ...record, ...data }
  })
  mock.delete.mockImplementation(async () => {
    record = null
  })
})

it('并发提交错误验证码使该码在第五次失败后作废', async () => {
  const email = 'member@example.test'
  record!.tokenHash = hashToken(`email-otp:reset:${email}:123456`)
  const verify = (code: string) => verifyAndConsumeEmailOtp(email, 'reset', code)
  const invalid = await Promise.all(Array.from({ length: 5 }, () => verify('654321')))
  expect(invalid.every((result) => !result.ok)).toBe(true)
  expect(record?.otpFailures).toBe(5)
  await expect(verify('123456')).resolves.toMatchObject({
    ok: false,
    error: expect.stringContaining('作废'),
  })
  expect(mock.delete).not.toHaveBeenCalled()
})

it('验证码只消费一次', async () => {
  const email = 'member@example.test'
  record!.tokenHash = hashToken(`email-otp:register:${email}:123456`)
  const results = await Promise.all(
    Array.from({ length: 2 }, () => verifyAndConsumeEmailOtp(email, 'register', '123456')),
  )
  expect(results.filter((result) => result.ok)).toHaveLength(1)
  expect(mock.delete).toHaveBeenCalledTimes(1)
})

it('扫码确认只接受待确认票据，已确认票据只兑换一次', async () => {
  record!.client = 'qr-pending'
  const ticket = 'ticket-for-an-isolated-test'
  const confirmations = await Promise.all([
    confirmQrToken(ticket, 'a'),
    confirmQrToken(ticket, 'b'),
  ])
  expect(confirmations).toEqual([true, false])
  expect(record).toMatchObject({ user: 'a', client: 'qr-confirmed' })
  const consumed = await Promise.all(
    Array.from({ length: 2 }, () =>
      readToken(ticket, 'web-ticket', { client: 'qr-confirmed', consume: true }),
    ),
  )
  expect(consumed.filter(Boolean)).toHaveLength(1)
  expect(mock.delete).toHaveBeenCalledTimes(1)
})

it('普通小程序打印票据不能被扫码确认处理', async () => {
  record!.client = 'web-view'
  await expect(confirmQrToken('ticket-for-an-isolated-test', 'a')).resolves.toBe(false)
  expect(mock.update).not.toHaveBeenCalled()
})

it('密码入口共用账号限额，发码使用独立 IP 限额', () => {
  const request = (ip: string) =>
    new Request('http://localhost', { headers: { 'x-forwarded-for': ip } })
  for (let i = 0; i < 10; i++)
    expect(authRateLimit(request(`192.0.2.${i + 1}`), 'password', 'MEMBER@example.test')).toBeNull()
  expect(authRateLimit(request('192.0.2.20'), 'password', 'member@example.test')?.status).toBe(429)
  for (let i = 0; i < 10; i++)
    expect(authRateLimit(request('192.0.2.20'), 'send-code', `member${i}@example.test`)).toBeNull()
  expect(authRateLimit(request('192.0.2.20'), 'send-code', 'another@example.test')?.status).toBe(
    429,
  )
})
