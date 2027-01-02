import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  user: null as { id: string; collection: string } | null,
  projectDoc: null as Record<string, unknown> | null,
  lastUpdateData: null as Record<string, unknown> | null,
  twinPayload: null as Record<string, unknown> | null,
  assembleRedactArg: null as boolean | null,
  throwOnLock: null as Error | null,
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: {
    getCurrentUser: vi.fn(async () => state.user),
  },
}))

vi.mock('@/lib/same-origin', () => ({
  rejectCrossOrigin: vi.fn(() => null),
}))

vi.mock('@/lib/project-lock', () => ({
  withProjectLock: vi.fn(async (_payload: unknown, _id: string, fn: (req: unknown) => unknown) => {
    if (state.throwOnLock) throw state.throwOnLock
    return fn({ transactionID: 'tx-mock' })
  }),
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    findByID: vi.fn(async ({ overrideAccess }: { overrideAccess?: boolean }) => {
      if (!state.projectDoc) return null
      if (overrideAccess === false && state.user) {
        const owner = state.projectDoc.owner
        const collabs = (state.projectDoc.collaborators as Array<{ user: string }>) ?? []
        const isAllowed = owner === state.user.id || collabs.some((c) => c.user === state.user?.id)
        if (!isAllowed) return null
      }
      return state.projectDoc
    }),
    update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      state.lastUpdateData = data
      state.projectDoc = { ...(state.projectDoc ?? {}), ...data }
      return state.projectDoc
    }),
  })),
}))

vi.mock('@/lib/twin3d-server', () => ({
  assembleProjectTwinPayload: vi.fn(async (opts: { redactForShare: boolean }) => {
    state.assembleRedactArg = opts.redactForShare
    return state.twinPayload
  }),
}))

import { GET as getBindings, PUT as putBindings } from '@/app/api/projects/[id]/ha-bindings/route'
import { GET as getHaSync } from '@/app/api/projects/[id]/ha-sync/route'

const POINT_MAP = {
  elements: [
    {
      id: 'sheet-1',
      type: 'image',
      x: 0,
      y: 0,
      width: 1000,
      height: 800,
      fileId: 'f1',
      customData: { kind: 'sheet', sheetId: 'sh-1', name: '1F' },
    },
    {
      id: 'area-1',
      type: 'rectangle',
      x: 0,
      y: 0,
      width: 500,
      height: 400,
      customData: { kind: 'area', name: '客厅', areaType: 'living' },
    },
    {
      id: 'pt-1',
      type: 'image',
      x: 100,
      y: 100,
      width: 30,
      height: 30,
      customData: { deviceType: 'ceiling-light', pointCode: 'L1' },
    },
  ],
  files: {},
}

const TWIN_SHELL = {
  walls: [{ id: 'w1', start: [0, 0], end: [4000, 0] }],
  openings: [],
}

describe('/api/projects/[id]/ha-bindings & /ha-sync 安全与契约', () => {
  beforeEach(() => {
    state.user = { id: 'owner-1', collection: 'users' }
    state.lastUpdateData = null
    state.assembleRedactArg = null
    state.throwOnLock = null
    state.projectDoc = {
      id: 'proj-1',
      name: '示例家',
      status: 'active',
      owner: 'owner-1',
      collaborators: [{ user: 'collab-edit', role: 'edit' }],
      customerPhone: '13800138000',
      notes: 'SECRET_NOTE_999',
      pointMap: POINT_MAP,
      twin3d: TWIN_SHELL,
      haSyncConfig: null,
      updatedAt: '2027-01-02T05:00:00.000Z',
    }
    state.twinPayload = {
      projectId: 'proj-1',
      projectName: '示例家',
      shell: { walls: [{ id: 'w1', start: [0, 0], end: [4000, 0] }], openings: [] },
    }
  })

  it('未登录返回 401，编辑协作者/非所有者返回 403，陌生人返回 404', async () => {
    state.user = null
    const unauth = await getBindings(
      new Request('http://127.0.0.1/api/projects/proj-1/ha-bindings'),
      {
        params: Promise.resolve({ id: 'proj-1' }),
      },
    )
    expect(unauth.status).toBe(401)

    state.user = { id: 'collab-edit', collection: 'users' }
    const collabGet = await getBindings(
      new Request('http://127.0.0.1/api/projects/proj-1/ha-bindings'),
      { params: Promise.resolve({ id: 'proj-1' }) },
    )
    expect(collabGet.status).toBe(403)
    const collabPut = await putBindings(
      new Request('http://127.0.0.1/api/projects/proj-1/ha-bindings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bindings: [] }),
      }),
      { params: Promise.resolve({ id: 'proj-1' }) },
    )
    expect(collabPut.status).toBe(403)

    state.user = { id: 'stranger', collection: 'users' }
    const strangerGet = await getBindings(
      new Request('http://127.0.0.1/api/projects/proj-1/ha-bindings'),
      { params: Promise.resolve({ id: 'proj-1' }) },
    )
    expect(strangerGet.status).toBe(404)
  })

  it('拒绝夹带 HA 令牌/密钥字段名的 PUT 请求', async () => {
    const res = await putBindings(
      new Request('http://127.0.0.1/api/projects/proj-1/ha-bindings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: 'eyJ_should_reject', bindings: [] }),
      }),
      { params: Promise.resolve({ id: 'proj-1' }) },
    )
    expect(res.status).toBe(400)
    expect(state.lastUpdateData).toBeNull()
  })

  it('owner 保存绑定并镜像至 twin3d.shell.entityBindings，轮换同步令牌并验证 /ha-sync 契约与撤销', async () => {
    const putRes = await putBindings(
      new Request('http://127.0.0.1/api/projects/proj-1/ha-bindings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bindings: [
            {
              pointId: 'pt-1',
              entityId: 'light.living_main',
              room: '客厅',
              label: '客厅主灯',
            },
          ],
          syncAction: 'rotate',
        }),
      }),
      { params: Promise.resolve({ id: 'proj-1' }) },
    )
    expect(putRes.status).toBe(200)
    expect(putRes.headers.get('cache-control')).toBe('private, no-store')
    const putJson = (await putRes.json()) as {
      ok: boolean
      issuedSyncToken: string
      mirroredToTwin3d: boolean
      config: { hasToken: boolean; tokenHash?: string; bindings: Array<{ pointId: string }> }
    }
    expect(putJson.ok).toBe(true)
    expect(putJson.mirroredToTwin3d).toBe(true)
    expect(putJson.issuedSyncToken.startsWith('ees_')).toBe(true)
    expect(putJson.config.hasToken).toBe(true)
    expect('tokenHash' in putJson.config).toBe(false)

    // 数据库里只存 SHA-256 摘要，绝不存明文同步令牌
    const storedCfg = state.lastUpdateData?.haSyncConfig as { tokenHash: string }
    expect(storedCfg.tokenHash).not.toBe(putJson.issuedSyncToken)
    expect(storedCfg.tokenHash).toMatch(/^[a-f0-9]{64}$/)
    expect(
      (state.lastUpdateData?.twin3d as { entityBindings?: Record<string, string> }).entityBindings,
    ).toEqual({
      'pt-1': 'light.living_main',
    })

    // 禁止 URL ?token= 传参
    const qRes = await getHaSync(
      new Request(`http://127.0.0.1/api/projects/proj-1/ha-sync?token=${putJson.issuedSyncToken}`),
      { params: Promise.resolve({ id: 'proj-1' }) },
    )
    expect(qRes.status).toBe(401)

    // Bearer 请求头合法同步，返回精准 Lane 2 契约且严格脱敏
    const syncRes = await getHaSync(
      new Request('http://127.0.0.1/api/projects/proj-1/ha-sync', {
        headers: { Authorization: `Bearer ${putJson.issuedSyncToken}` },
      }),
      { params: Promise.resolve({ id: 'proj-1' }) },
    )
    expect(syncRes.status).toBe(200)
    expect(syncRes.headers.get('cache-control')).toBe('private, no-store')
    expect(syncRes.headers.get('x-robots-tag')).toContain('noindex')
    expect(state.assembleRedactArg).toBe(true)

    const rawBody = await syncRes.text()
    expect(rawBody).not.toContain('13800138000')
    expect(rawBody).not.toContain('SECRET_NOTE_999')
    expect(rawBody).not.toContain(storedCfg.tokenHash)
    const snap = JSON.parse(rawBody) as {
      version: number
      projectId: string
      bindings: Array<{ pointId: string; entityId: string; domain: string }>
      cardConfig: { type: string; demandRender: boolean }
    }
    expect(snap.version).toBe(1)
    expect(snap.projectId).toBe('proj-1')
    expect(snap.bindings).toEqual([
      {
        pointId: 'pt-1',
        entityId: 'light.living_main',
        domain: 'light',
        room: '客厅',
        label: '客厅主灯',
      },
    ])
    expect(snap.cardConfig).toEqual({
      type: 'custom:eevee-3d-card',
      title: 'Eevee 3D 全屋',
      demandRender: true,
    })

    // 撤销后立刻返回 401
    const revokeRes = await putBindings(
      new Request('http://127.0.0.1/api/projects/proj-1/ha-bindings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ syncAction: 'revoke' }),
      }),
      { params: Promise.resolve({ id: 'proj-1' }) },
    )
    expect(revokeRes.status).toBe(200)
    const revokedSync = await getHaSync(
      new Request('http://127.0.0.1/api/projects/proj-1/ha-sync', {
        headers: { Authorization: `Bearer ${putJson.issuedSyncToken}` },
      }),
      { params: Promise.resolve({ id: 'proj-1' }) },
    )
    expect(revokedSync.status).toBe(401)
  })

  it('数据库/内部 5xx 异常严格脱敏，绝不透传 SQL 或原始异常消息', async () => {
    state.throwOnLock = new Error('SELECT * FROM projects WHERE ha_sync_config = SECRET_SQL_999')
    const res = await putBindings(
      new Request('http://127.0.0.1/api/projects/proj-1/ha-bindings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ syncAction: 'rotate' }),
      }),
      { params: Promise.resolve({ id: 'proj-1' }) },
    )
    expect(res.status).toBe(500)
    const body = await res.text()
    expect(body).not.toContain('SELECT')
    expect(body).not.toContain('SECRET_SQL_999')
    expect(body).toContain('保存 HA 绑定失败')
  })
})
