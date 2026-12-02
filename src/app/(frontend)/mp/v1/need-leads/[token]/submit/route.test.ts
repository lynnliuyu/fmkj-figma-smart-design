import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getPayloadClient: vi.fn(),
  withNeedDraft: vi.fn(),
  syncNeedProject: vi.fn(),
  update: vi.fn(),
}))
vi.mock('@/lib/payload', () => ({ getPayloadClient: mocks.getPayloadClient }))
vi.mock('@/lib/mp/auth', () => ({ getMpUser: vi.fn() }))
vi.mock('@/lib/services/need-draft', () => ({
  needAnswers: () => ({}),
  needRevision: () => 'r1',
  withNeedDraft: mocks.withNeedDraft,
}))
vi.mock('@/lib/services/need-project', () => ({ syncNeedProject: mocks.syncNeedProject }))
vi.mock('@/lib/services/need-service', () => ({
  buildNeedResult: async () => ({
    structured: {},
    pricing: { totals: { total: 100 }, pendingPrice: [] },
  }),
  needSummary: () => '需求摘要',
}))

import { POST } from './route'

const submit = (phone: unknown) =>
  POST(
    new Request('http://localhost/mp/v1/need-leads/test/submit', {
      method: 'POST',
      body: JSON.stringify({ phone, revision: 'r1', community: '青禾花园' }),
    }),
  )

beforeEach(() => {
  vi.resetAllMocks()
  mocks.getPayloadClient.mockResolvedValue({ update: mocks.update })
  mocks.withNeedDraft.mockImplementation(async (_payload, _token, callback) =>
    callback({ id: 'lead', status: 'draft' }, 'transaction'),
  )
  mocks.syncNeedProject.mockResolvedValue('project')
  mocks.update.mockResolvedValue({ id: 'lead' })
})

describe('需求单首次提交手机号校验', () => {
  it.each([
    undefined,
    null,
    '',
    ' ',
    '123',
    '1380000000',
    '138000000000',
    '1380000000a',
    '12800000000',
    '+861380000000a',
    '138 0000 0000',
    13800000000,
  ])('拒绝 %j，写入流程未启动', async (phone) => {
    const res = await submit(phone)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ ok: false, error: '请输入有效的 11 位手机号' })
    expect(mocks.getPayloadClient).not.toHaveBeenCalled()
    expect(mocks.withNeedDraft).not.toHaveBeenCalled()
    expect(mocks.syncNeedProject).not.toHaveBeenCalled()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it.each(['13800000000', ' 13800000000 ', '+8613800000000', ' +86 13800000000 '])(
    '归一化 %j 后正常提交',
    async (phone) => {
      const res = await submit(phone)
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ ok: true, data: { projectId: 'project' } })
      expect(mocks.syncNeedProject.mock.calls[0]?.slice(-2)).toEqual(['13800000000', '青禾花园'])
      expect(mocks.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ phone: '13800000000' }),
        }),
      )
    },
  )
})
