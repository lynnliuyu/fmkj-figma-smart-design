import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  currentUser: null as { id: string; email: string } | null,
  projectDoc: null as Record<string, unknown> | null,
  findByID: vi.fn(),
  update: vi.fn(),
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: vi.fn(async () => mocks.currentUser) },
}))
vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    findByID: mocks.findByID,
    update: mocks.update,
  })),
}))
vi.mock('@/lib/project-lock', () => ({
  withProjectLock: vi.fn(
    async (_p: unknown, _id: string, run: (req: { transactionID: string }) => unknown) =>
      run({ transactionID: 'tx-share-lock' }),
  ),
}))

import { POST } from './route'

const callPost = (id = 'proj-1') =>
  POST(new Request(`https://fmkj.top/api/projects/${id}/share-link`, { method: 'POST' }), {
    params: Promise.resolve({ id }),
  })

describe('POST /api/projects/[id]/share-link 鉴权与 Token 轮换安全门禁（#786 r2 🟡-1）', () => {
  beforeEach(() => {
    mocks.currentUser = null
    mocks.projectDoc = null
    mocks.findByID.mockReset().mockImplementation(async () => mocks.projectDoc)
    mocks.update.mockReset().mockResolvedValue({})
  })

  it('未登录一律返回 401 JSON（绝不吞掉重定向返回 400）', async () => {
    const res = await callPost('proj-1')
    expect(res.status).toBe(401)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    await expect(res.json()).resolves.toMatchObject({ ok: false })
    expect(mocks.findByID).not.toHaveBeenCalled()
  })

  it('拒绝非成员、read 协作者、edit 协作者及归档项目（全部返回 403 且不写库）', async () => {
    mocks.projectDoc = {
      id: 'proj-1',
      owner: 'u-owner',
      status: 'active',
      collaborators: [
        { user: 'u-editor', role: 'edit' },
        { user: 'u-reader', role: 'read' },
      ],
      shareConfig: { enabled: false, token: 'revoked_token_123456', role: 'read' },
    }

    for (const uid of ['u-stranger', 'u-reader', 'u-editor']) {
      mocks.currentUser = { id: uid, email: `${uid}@test.cn` }
      const res = await callPost('proj-1')
      expect(res.status).toBe(403)
      await expect(res.json()).resolves.toMatchObject({ ok: false })
    }

    mocks.currentUser = { id: 'u-owner', email: 'owner@test.cn' }
    mocks.projectDoc = { ...mocks.projectDoc, status: 'archived' }
    const archivedRes = await callPost('proj-1')
    expect(archivedRes.status).toBe(403)
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('owner 且原配置 enabled=true & role=read & 未过期时复用原 token，不触发多余写库', async () => {
    mocks.currentUser = { id: 'u-owner', email: 'owner@test.cn' }
    mocks.projectDoc = {
      id: 'proj-1',
      owner: 'u-owner',
      status: 'active',
      collaborators: [],
      shareConfig: {
        enabled: true,
        token: 'valid_readonly_token_786',
        role: 'read',
        expiresAt: null,
        passwordHash: null,
      },
    }

    const res = await callPost('proj-1')
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    await expect(res.json()).resolves.toEqual({ ok: true, token: 'valid_readonly_token_786' })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('原配置曾被关闭（enabled=false）时强制轮换生成全新 token 并锁定 role=read（不复活已吊销 token）', async () => {
    mocks.currentUser = { id: 'u-owner', email: 'owner@test.cn' }
    mocks.projectDoc = {
      id: 'proj-1',
      owner: 'u-owner',
      status: 'active',
      collaborators: [],
      shareConfig: {
        enabled: false,
        token: 'revoked_old_token_999999',
        role: 'read',
      },
    }

    const res = await callPost('proj-1')
    expect(res.status).toBe(200)
    const body = (await res.json()) as { ok: boolean; token: string }
    expect(body.ok).toBe(true)
    expect(body.token).not.toBe('revoked_old_token_999999')
    expect(body.token.length).toBeGreaterThanOrEqual(16)
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'projects',
        id: 'proj-1',
        data: {
          shareConfig: expect.objectContaining({
            enabled: true,
            role: 'read',
            token: body.token,
          }),
        },
      }),
    )
  })

  it('原配置权限为可写（role=edit）时强制轮换生成全新 token 并降级锁定 role=read', async () => {
    mocks.currentUser = { id: 'u-owner', email: 'owner@test.cn' }
    mocks.projectDoc = {
      id: 'proj-1',
      owner: 'u-owner',
      status: 'active',
      collaborators: [],
      shareConfig: {
        enabled: true,
        token: 'writable_edit_token_888888',
        role: 'edit',
      },
    }

    const res = await callPost('proj-1')
    expect(res.status).toBe(200)
    const body = (await res.json()) as { ok: boolean; token: string }
    expect(body.ok).toBe(true)
    expect(body.token).not.toBe('writable_edit_token_888888')
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          shareConfig: expect.objectContaining({
            enabled: true,
            role: 'read',
            token: body.token,
          }),
        },
      }),
    )
  })
})
