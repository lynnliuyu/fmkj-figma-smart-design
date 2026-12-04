import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ find: vi.fn(), findByID: vi.fn() }))
vi.mock('@/lib/payload', () => ({
  getPayloadClient: async () => ({ ...mocks, secret: 'owner-project-test' }),
}))
vi.mock('@/lib/mp/auth', () => ({ getMpUser: vi.fn() }))
vi.mock('@/lib/mp/present', () => ({ presentProject: (project: { id: string }) => project }))

import { issueNeedToken } from '@/lib/services/need-draft'
import { GET } from './route'

const token = issueNeedToken('owner-project-test')
const read = (id: string, contact: boolean, bearer = token) =>
  GET(
    new Request(`http://localhost/mp/v1/owner/project/${id}${contact ? '?contact=1' : ''}`, {
      headers: { Authorization: 'Bearer ' + bearer },
    }),
  )

beforeEach(() => {
  vi.clearAllMocks()
  mocks.find.mockResolvedValue({ docs: [{ project: 'own', phone: '13800000000' }] })
  mocks.findByID.mockResolvedValue({ id: 'own', community: '青禾花园' })
})

describe('小程序重新提交需求的联系方式', () => {
  it('仅在业主主动请求且项目匹配时回填，响应不缓存', async () => {
    const response = await read('own', true)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toMatchObject({
      data: { contact: { phone: '13800000000', community: '青禾花园' } },
    })
    const summary = await read('own', false)
    expect((await summary.json()).data).not.toHaveProperty('contact')
  })

  it('签名无效和项目不匹配时拒绝请求', async () => {
    expect((await read('own', true, 'invalid')).status).toBe(401)
    expect((await read('other', true)).status).toBe(404)
    expect(mocks.findByID).not.toHaveBeenCalled()
  })
})
