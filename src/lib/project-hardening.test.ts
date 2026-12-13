import { beforeEach, expect, it, vi } from 'vitest'
import type { PayloadRequest } from 'payload'

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  findByID: vi.fn(),
  update: vi.fn(),
  findGlobal: vi.fn(),
  updateGlobal: vi.fn(),
}))
vi.mock('@/lib/app-auth', () => ({ appAuth: { getCurrentUser: mocks.user } }))
vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => mocks }))
vi.mock('@/plugins/ai-copilot/server', () => ({ resolveModelEndpoint: vi.fn() }))
vi.mock('@/lib/pg-row-lock', () => ({
  lockRow: vi.fn(async () => [{ id: 'project' }]),
  withPostgresTransaction: (_payload: unknown, run: (req: object) => unknown) =>
    run({ transactionID: 'test' }),
}))
vi.mock('@/plugins/state', () => ({ getPluginFlags: vi.fn() }))
vi.mock('@/plugins/dwg-converter', () => ({ convertDwg: vi.fn(), getDwgSettings: vi.fn() }))

import { Media } from '@/collections/Media'
import { Projects } from '@/collections/Projects'
import { GET, PUT } from '@/app/(frontend)/(workspace)/projects/[id]/share/route'
import { POST as accept } from '@/app/(frontend)/join/[id]/accept/route'
import { POST as upload } from '@/app/(frontend)/(workspace)/projects/[id]/point-map/sheets/route'
import { POST as dwg } from '@/app/(frontend)/(workspace)/projects/[id]/point-map/dwg/route'
import { aiSettingsEndpoints } from '@/globals/ai-settings-endpoints'
import { hashSharePassword } from '@/lib/project-access'
import { setContractStatusFor } from '@/lib/services/contract-service'
import { saveShareSettings } from '@/lib/services/share-settings-service'
import type { User } from '@/payload-types'

const context = { params: Promise.resolve({ id: 'project' }) }
const token = 'valid-token-for-a-project'
const expiresAt = '2099-01-01T00:00:00.000Z'
const passwordHash = hashSharePassword('test-password')
const config = { enabled: true, role: 'read', token, expiresAt, passwordHash }
const project = {
  id: 'project',
  owner: 'owner',
  collaborators: [{ user: 'reader', role: 'read' }],
  shareConfig: config,
}
const user = { id: 'member', collection: 'users', status: 'active' } as User
const request = (method: string, body?: unknown) =>
  new Request('http://localhost/projects/project', {
    method,
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

beforeEach(() => {
  vi.resetAllMocks()
  mocks.user.mockResolvedValue(user)
  mocks.findByID.mockResolvedValue(project)
})

it('仅 CMS 管理员可以删改现有媒体和创建设为示例的项目', async () => {
  const member = { req: { user } } as never
  const admin = { req: { user: { collection: 'admins' } } } as never
  const field = Projects.fields.find((item) => 'name' in item && item.name === 'isDemoTemplate')
  const access = field && 'access' in field ? field.access : null
  for (const guard of [Media.access?.update, Media.access?.delete, access?.create]) {
    expect(await guard?.(member)).toBe(false)
    expect(await guard?.(admin)).toBe(true)
  }
})

it('协作邀请校验密码与过期时间；有效凭证仍可加入', async () => {
  expect((await accept(request('POST', { token }), context)).status).toBe(403)
  mocks.findByID.mockResolvedValueOnce({
    ...project,
    shareConfig: { ...config, expiresAt: '2000-01-01' },
  })
  expect(
    (await accept(request('POST', { token, sharePassword: 'test-password' }), context)).status,
  ).toBe(403)
  expect(mocks.update).not.toHaveBeenCalled()
  expect(
    (await accept(request('POST', { token, sharePassword: 'test-password' }), context)).status,
  ).toBe(200)
  expect(mocks.update).toHaveBeenCalledOnce()
})

it('只有实际协作者可以退出，所有者更新协作配置仅写 inviteConfig 且保留安全字段、不覆盖业主 shareConfig', async () => {
  expect((await PUT(request('PUT', { action: 'leave' }), context)).status).toBe(403)
  expect(mocks.update).not.toHaveBeenCalled()
  mocks.user.mockResolvedValue({ ...user, id: 'owner' })
  const inviteCfg = { ...config, token: 'collab-invite-token-separate' }
  mocks.findByID.mockResolvedValue({ ...project, inviteConfig: inviteCfg })
  const before = await (await GET(request('GET'), context)).json()
  expect(before.shareConfig).toMatchObject({ hasPassword: true, token: inviteCfg.token })
  expect(before.shareConfig).not.toHaveProperty('passwordHash')
  const changed = await (
    await PUT(request('PUT', { action: 'config', enabled: false }), context)
  ).json()
  expect(changed.shareConfig).toMatchObject({ hasPassword: true, expiresAt, enabled: false })
  expect(changed.shareConfig).not.toHaveProperty('passwordHash')
  expect(mocks.update).toHaveBeenCalledWith(
    expect.objectContaining({ data: { inviteConfig: { ...inviteCfg, enabled: false } } }),
  )
  const updateData = mocks.update.mock.calls.at(-1)?.[0]?.data as Record<string, unknown>
  expect(updateData).not.toHaveProperty('shareConfig')
})

it('保存业主链接时省略密码会保留密码，响应只包含状态', async () => {
  const result = await saveShareSettings({ ...user, id: 'owner' }, project.id, {
    password: undefined,
  })
  expect(result).toMatchObject({ ok: true, config: { hasPassword: true } })
  if (result.ok) expect(result.config).not.toHaveProperty('passwordHash')
  expect(mocks.update).toHaveBeenCalledWith(
    expect.objectContaining({ data: { shareConfig: config } }),
  )
})

it.each([upload, dwg])('点位图上传在读取请求表单前验证编辑和归档权限', async (route) => {
  const form = vi.spyOn(Request.prototype, 'formData')
  try {
    mocks.user.mockResolvedValue({ ...user, id: 'reader' })
    expect((await route(request('POST'), context)).status).toBe(403)
    mocks.user.mockResolvedValue({ ...user, id: 'owner' })
    mocks.findByID.mockResolvedValue({ ...project, status: 'archived' })
    expect((await route(request('POST'), context)).status).toBe(403)
    expect(form).not.toHaveBeenCalled()
  } finally {
    form.mockRestore()
  }
})

it('后台旧 Git 路由已撤下，模型更新拒绝非整数索引', async () => {
  const paths = aiSettingsEndpoints.map((endpoint) => endpoint.path)
  expect(paths).not.toContain('/github-sync')
  expect(paths).not.toContain('/github-branches')
  const endpoint = aiSettingsEndpoints.find(({ path }) => path === '/quick-update')!
  mocks.findGlobal.mockResolvedValue({ aiModels: [{}, {}] })
  const req = {
    user: { collection: 'admins' },
    json: async () => ({ index: 0.5, patch: { enabled: true } }),
    payload: mocks,
  }
  expect((await endpoint.handler(req as unknown as PayloadRequest)).status).toBe(400)
  expect(mocks.updateGlobal).not.toHaveBeenCalled()
})

it.each(['2026-99-99', '2026-02-30', 'invalid'])(
  '合同签订拒绝无法解析或自动滚动的日期 %s',
  async (date) => {
    await expect(setContractStatusFor(user, 'contract', 'signed', date)).resolves.toEqual({
      ok: false,
      error: '签订日期无效',
    })
    expect(mocks.update).not.toHaveBeenCalled()
  },
)
