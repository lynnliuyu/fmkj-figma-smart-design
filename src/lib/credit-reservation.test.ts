import { APIError, type Payload } from 'payload'
import { expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ lock: vi.fn(), create: vi.fn() }))
vi.mock('@/lib/pg-row-lock', () => ({
  lockRow: db.lock,
  withPostgresTransaction: (_payload: unknown, fn: (req: object) => unknown) =>
    fn({ transactionID: 'test' }),
}))
import { reserveAiUsage, withPrepaidAi } from '@/lib/credit-charge'

function account(opening: number) {
  let balance = opening
  db.create.mockReset().mockImplementation(async ({ data }) => {
    if (balance + data.delta < 0) throw new APIError('积分不足', 402)
    balance += data.delta
    return { balanceAfter: balance }
  })
  db.lock.mockReset().mockImplementation(async () => [{ ai_credits: balance }])
  return { payload: { create: db.create } as unknown as Payload, balance: () => balance }
}

it('固定价格先扣账，余额不足时不调用生成，失败冲正', async () => {
  const { payload, balance } = account(4)
  const run = vi.fn(async () => {
    throw new Error('service unavailable')
  })
  const call = () => withPrepaidAi(payload, { user: 'member', delta: -4, reason: 'AI 生图' }, run)
  const outcomes = await Promise.allSettled([call(), call()])
  expect(run).toHaveBeenCalledTimes(1)
  expect(outcomes.map((entry) => entry.status)).toEqual(['rejected', 'rejected'])
  expect(balance()).toBe(4)
  expect(db.create.mock.calls.map(([args]) => args.data.delta)).toEqual([-4, -4, 4])
})

it('同一账号的上传和对话共用并发限制，补扣上限是可用余额', async () => {
  const { payload, balance } = account(2)
  const settle = await reserveAiUsage(payload, 'member', 'AI 对话')
  await expect(reserveAiUsage(payload, 'member', 'AI 上传识图')).rejects.toMatchObject({
    status: 429,
  })
  const results = await Promise.all([settle(9), settle(9)])
  expect(results).toEqual([
    { charged: 2, balance: 0 },
    { charged: 2, balance: 0 },
  ])
  expect(balance()).toBe(0)
  expect(db.create).toHaveBeenCalledTimes(2)
  await expect(reserveAiUsage(payload, 'member', 'AI 对话')).rejects.toMatchObject({ status: 402 })
})

it('未使用上游时退还预扣', async () => {
  const { payload, balance } = account(1)
  const settle = await reserveAiUsage(payload, 'member', 'AI 上传识图')
  await expect(settle(0)).resolves.toEqual({ charged: 0, balance: 1 })
  expect(balance()).toBe(1)
})
