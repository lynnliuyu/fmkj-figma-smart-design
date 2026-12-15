import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  balance: 200,
  ledger: [] as Array<{ user: string; delta: number; reason: string; balanceAfter: number }>,
  projects: new Map<string, Record<string, unknown>>(),
  updateShouldThrow: false,
  visionAvailable: true,
  visionResultText: '' as string | null,
  currentUser: null as Record<string, unknown> | null,
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: {
    getCurrentUser: vi.fn(async () => state.currentUser),
  },
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    findByID: vi.fn(async ({ collection, id }: { collection: string; id: string }) => {
      if (collection === 'users') {
        return { id, aiCredits: state.balance }
      }
      if (collection === 'projects') {
        return state.projects.get(String(id)) ?? null
      }
      return null
    }),
    create: vi.fn(
      async ({
        collection,
        data,
      }: {
        collection: string
        data: { user: string; delta: number; reason: string }
      }) => {
        if (collection !== 'ai-credit-ledger') return { id: 'x' }
        const next = state.balance + data.delta
        if (next < 0) {
          throw Object.assign(new Error('积分不足'), { status: 402 })
        }
        state.balance = next
        const entry = { ...data, balanceAfter: next }
        state.ledger.push(entry)
        return entry
      },
    ),
    update: vi.fn(
      async ({
        collection,
        id,
        data,
      }: {
        collection: string
        id: string
        data: Record<string, unknown>
      }) => {
        if (state.updateShouldThrow) {
          throw new Error('DB connection lost during write')
        }
        if (collection === 'projects') {
          const existing = state.projects.get(String(id))
          if (!existing) throw new Error('Not Found')
          const next = { ...existing, ...data }
          state.projects.set(String(id), next)
          return next
        }
        return data
      },
    ),
  })),
}))

vi.mock('@/plugins/state', () => ({
  getPluginFlags: vi.fn(async () => ({ 'twin-3d': true })),
}))

vi.mock('@/lib/project-lock', () => ({
  withProjectLock: vi.fn(
    async (_payload: unknown, _id: string, run: (req: { transactionID: string }) => unknown) =>
      run({ transactionID: 'tx-twin3d-lock-1' }),
  ),
}))

vi.mock('@/lib/twin3d-server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/twin3d-server')>()
  return {
    ...actual,
    assembleProjectTwinPayload: vi.fn(
      async ({
        project,
        sheetId,
      }: {
        project: Record<string, unknown>
        sheetId?: string | null
      }) => {
        const rawTwin = project.twin3d as
          | { version?: number; defaultSheetId?: string | null; sheets?: Record<string, unknown> }
          | null
          | undefined
        const resolvedShell =
          rawTwin?.version === 2 && rawTwin.sheets
            ? ((sheetId ? rawTwin.sheets[sheetId] : undefined) ??
              (rawTwin.defaultSheetId ? rawTwin.sheets[rawTwin.defaultSheetId] : undefined) ??
              Object.values(rawTwin.sheets)[0])
            : rawTwin
        return {
          projectId: String(project.id),
          projectName: String(project.name || '项目'),
          sheet: sheetId ? { id: sheetId, name: sheetId, width: 1200, height: 800 } : null,
          shell: resolvedShell,
          points: [],
          areas: [],
        }
      },
    ),
  }
})

import { encodeDoc } from '@/board/packs/smart-home/codec'
import { createArea, createPoint, createSheet } from '@/board/packs/smart-home/ops'
import { applyBackdropUpdateToBoard } from '@/lib/floorplan-backdrop'
import { compactScene } from '@/lib/point-scene'
import { POST as postGenerate } from '@/app/api/projects/[id]/twin-3d/generate/route'
import { PUT as putData } from '@/app/api/projects/[id]/twin-3d/data/route'
import { generateProjectTwin3d } from '@/lib/twin3d-generate'
import {
  type InspectedSheetArea,
  parseAndAlignTwin3dVisionResult,
  Twin3dGenerateError,
} from '@/lib/twin3d-vision'

function buildRealScene(standardized = true) {
  let doc = createSheet({ objects: [] }, { name: '一层图', fileId: 'sh-1' }).doc
  doc = createArea(doc, { x: 100, y: 100, w: 600, h: 420 }, 'living', '客厅').doc
  doc = createPoint(
    doc,
    { symbolId: 'downlight', sizeCm: null, real: false, data: { deviceType: 'downlight' } },
    { x: 350, y: 280 },
  ).doc
  const files = {
    'sh-1': { id: 'sh-1', dataURL: '/demo-plans/gy-1f-light.png', mimeType: 'image/png' },
  }
  if (!standardized) {
    return compactScene(encodeDoc(doc), files)
  }
  const sheetObj = doc.objects.find((o) => o.kind === 'sheet')!
  const updated = applyBackdropUpdateToBoard({
    doc,
    files,
    sheetId: sheetObj.sheetId,
    mode: 'standardized',
    url: '/api/media/file/std-plan.png',
    mediaId: 'std-1',
    originalImageUrl: '/demo-plans/gy-1f-light.png',
    originalMediaId: null,
    standardizedImageUrl: '/api/media/file/std-plan.png',
    standardizedMediaId: 'std-1',
  })!
  return compactScene(encodeDoc(updated.doc), updated.files)
}

const VALID_VISION_JSON = JSON.stringify({
  outerBoundsNorm: { west: 0.08, east: 0.9, north: 0.12, south: 0.85 },
  walls: [
    { id: 'W1', start: [0, 0], end: [9000, 0], type: 'exterior' },
    { id: 'W2', start: [9000, 0], end: [9000, 6800], type: 'exterior' },
    { id: 'W3', start: [9000, 6800], end: [0, 6800], type: 'exterior' },
    { id: 'W4', start: [0, 6800], end: [0, 0], type: 'exterior' },
  ],
  openings: [{ id: 'D1', wallId: 'W3', type: 'entry_door', offsetAlongWall: 3000, width: 1000 }],
  rooms: [
    {
      id: 'living_1',
      name: '客厅',
      type: 'living',
      polygon: [
        [120, 120],
        [8880, 120],
        [8880, 6680],
        [120, 6680],
      ],
    },
  ],
  furniture: [
    {
      id: 'sofa1',
      assetId: 'sofa_3seat',
      roomId: 'living_1',
      placement: { mode: 'wall_attach', wallId: 'W4', roomId: 'living_1', anchor: 'center' },
    },
  ],
})

const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

const makeImageLoader =
  () =>
  async (_opts?: {
    sheet: { imageUrl: string; mediaId: string | null }
    mediaAuthorization?: string
  }) => ({
    buffer: ONE_PIXEL_PNG,
    sourceWidth: 2400,
    sourceHeight: 1600,
  })

const makeExtractor =
  (opts: { delayMs?: number } = {}) =>
  async ({
    areas,
    backdropImageUrl,
  }: {
    areas: InspectedSheetArea[]
    backdropImageUrl: string
  }) => {
    if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs))
    if (!state.visionAvailable) {
      throw new Twin3dGenerateError('视觉模型暂不可用', 503, 'VISION_UNAVAILABLE')
    }
    if (!state.visionResultText) {
      throw new Twin3dGenerateError('视觉超时或返回为空', 502, 'VISION_FAILED')
    }
    return {
      shell: parseAndAlignTwin3dVisionResult(state.visionResultText, {
        imageUrl: backdropImageUrl,
        sourceWidth: 2400,
        sourceHeight: 1600,
        areas,
      }),
      modelId: 'gemini-4-neon',
      durationMs: 420,
      usedFallback: false,
      attempts: [{ modelId: 'gemini-4-neon', durationMs: 420, ok: true }],
    }
  }

beforeEach(() => {
  state.balance = 200
  state.ledger = []
  state.updateShouldThrow = false
  state.visionAvailable = true
  state.visionResultText = VALID_VISION_JSON
  state.projects = new Map([
    [
      'proj-1',
      {
        id: 'proj-1',
        name: '真实户型项目 A',
        status: 'active',
        owner: 'user-owner',
        collaborators: [{ user: 'user-reader', role: 'read' }],
        pointMap: buildRealScene(),
        twin3d: null,
        isDemoTemplate: false,
      },
    ],
    [
      'proj-no-sheet',
      {
        id: 'proj-no-sheet',
        name: '未传图纸项目',
        status: 'active',
        owner: 'user-owner',
        collaborators: [],
        pointMap: null,
        twin3d: null,
        isDemoTemplate: false,
      },
    ],
    [
      'proj-archived',
      {
        id: 'proj-archived',
        name: '已归档项目',
        status: 'archived',
        owner: 'user-owner',
        collaborators: [],
        pointMap: buildRealScene(),
        twin3d: null,
        isDemoTemplate: false,
      },
    ],
    [
      'proj-2',
      {
        id: 'proj-2',
        name: '真实户型项目 B',
        status: 'active',
        owner: 'user-owner',
        collaborators: [],
        pointMap: buildRealScene(),
        twin3d: null,
        isDemoTemplate: false,
      },
    ],
  ])
  state.currentUser = { id: 'user-owner', aiCredits: 200 }
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('POST /api/projects/[id]/twin-3d/generate 与积分/权限契约', () => {
  it('未登录返回 401；跨站 Origin 拦截返回 403；非成员 / 只读协作者 / 已归档返回 403', async () => {
    state.currentUser = null
    const unauth = await postGenerate(
      new Request('http://127.0.0.1:3000/api/projects/proj-1/twin-3d/generate', { method: 'POST' }),
      { params: Promise.resolve({ id: 'proj-1' }) },
    )
    expect(unauth.status).toBe(401)

    state.currentUser = { id: 'user-owner', aiCredits: 200 }
    const csrf = await postGenerate(
      new Request('http://127.0.0.1:3000/api/projects/proj-1/twin-3d/generate', {
        method: 'POST',
        headers: { host: '127.0.0.1:3000', origin: 'https://evil.example' },
      }),
      { params: Promise.resolve({ id: 'proj-1' }) },
    )
    expect(csrf.status).toBe(403)

    const nonMember = await generateProjectTwin3d({
      projectId: 'proj-1',
      user: { id: 'stranger-u' } as never,
    })
    expect(nonMember.status).toBe(403)

    const readOnly = await generateProjectTwin3d({
      projectId: 'proj-1',
      user: { id: 'user-reader' } as never,
    })
    expect(readOnly.status).toBe(403)

    const archived = await generateProjectTwin3d({
      projectId: 'proj-archived',
      user: { id: 'user-owner' } as never,
    })
    expect(archived.status).toBe(403)

    expect(state.ledger).toHaveLength(0)
  })

  it('未上传户型图返回 400 且 0 扣费；余额 < 30 返回 402 且 0 扣费', async () => {
    const noSheet = await generateProjectTwin3d({
      projectId: 'proj-no-sheet',
      user: { id: 'user-owner', aiCredits: 200 } as never,
    })
    expect(noSheet.status).toBe(400)
    expect(state.ledger).toHaveLength(0)

    state.balance = 29
    const lowBalance = await generateProjectTwin3d({
      projectId: 'proj-1',
      user: { id: 'user-owner', aiCredits: 29 } as never,
      deps: {
        loadImage: makeImageLoader(),
        extractShell: makeExtractor(),
      },
    })
    expect(lowBalance.status).toBe(402)
    expect(lowBalance.body.ok).toBe(false)
    if (!lowBalance.body.ok) {
      expect(lowBalance.body.requiredCredits).toBe(30)
      expect(lowBalance.body.currentBalance).toBe(29)
    }
    expect(state.balance).toBe(29)
    expect(state.ledger).toHaveLength(0)
    expect(state.projects.get('proj-1')?.twin3d).toBeNull()
  })

  it('视觉模型失败 / JSON 损坏 / 写库异常时自动全额退还 +30 积分并保持 Projects.twin3d 不变', async () => {
    // 1. 视觉不可用 -> -30 后自动 +30
    state.visionAvailable = false
    const resUnavail = await generateProjectTwin3d({
      projectId: 'proj-1',
      user: { id: 'user-owner' } as never,
      deps: { loadImage: makeImageLoader(), extractShell: makeExtractor() },
    })
    expect(resUnavail.status).toBe(503)
    expect(state.balance).toBe(200)
    expect(state.ledger.map((l) => l.delta)).toEqual([-30, 30])
    expect(state.projects.get('proj-1')?.twin3d).toBeNull()

    // 2. JSON 不可解析 -> -30 后自动 +30
    state.ledger = []
    state.visionAvailable = true
    state.visionResultText = '{broken json'
    const resBadJson = await generateProjectTwin3d({
      projectId: 'proj-1',
      user: { id: 'user-owner' } as never,
      deps: { loadImage: makeImageLoader(), extractShell: makeExtractor() },
    })
    expect(resBadJson.status).toBe(502)
    expect(state.balance).toBe(200)
    expect(state.ledger.map((l) => l.delta)).toEqual([-30, 30])
    expect(state.projects.get('proj-1')?.twin3d).toBeNull()

    // 3. 落库异常 -> -30 后自动 +30
    state.ledger = []
    state.visionResultText = VALID_VISION_JSON
    state.updateShouldThrow = true
    const resDbFail = await generateProjectTwin3d({
      projectId: 'proj-1',
      user: { id: 'user-owner' } as never,
      deps: { loadImage: makeImageLoader(), extractShell: makeExtractor() },
    })
    expect(resDbFail.status).toBe(500)
    expect(state.balance).toBe(200)
    expect(state.ledger.map((l) => l.delta)).toEqual([-30, 30])
    expect(state.projects.get('proj-1')?.twin3d).toBeNull()
  })

  it('成功生成精确扣除 30 积分并落库，防并发连点绝不双扣', async () => {
    const req1 = generateProjectTwin3d({
      projectId: 'proj-1',
      user: { id: 'user-owner' } as never,
      deps: { loadImage: makeImageLoader(), extractShell: makeExtractor({ delayMs: 40 }) },
    })
    const req2 = generateProjectTwin3d({
      projectId: 'proj-1',
      user: { id: 'user-owner' } as never,
      deps: { loadImage: makeImageLoader(), extractShell: makeExtractor({ delayMs: 40 }) },
    })
    const reqOtherProjSameUser = generateProjectTwin3d({
      projectId: 'proj-2',
      user: { id: 'user-owner' } as never,
      deps: { loadImage: makeImageLoader(), extractShell: makeExtractor({ delayMs: 40 }) },
    })

    const [r1, r2, r3] = await Promise.all([req1, req2, reqOtherProjSameUser])
    expect(r1.status).toBe(200)
    expect(r2.status).toBe(409)
    expect(r3.status).toBe(429)
    expect(state.balance).toBe(170)
    expect(state.ledger).toHaveLength(1)
    expect(state.ledger[0]?.delta).toBe(-30)
    if (r1.status === 200 && r1.body.ok) {
      expect(r1.body.charged).toBe(30)
      expect(r1.body.balanceAfter).toBe(170)
      expect(r1.body.project.shell.walls.length).toBe(4)
    }
    expect(state.projects.get('proj-1')?.twin3d).not.toBeNull()
  })

  it('真实客户项目禁止通过 PUT /twin-3d/data mode=demo 载入示范白模壳', async () => {
    state.currentUser = { id: 'user-owner', collection: 'users' }
    const res = await putData(
      new Request('http://127.0.0.1:3000/api/projects/proj-1/twin-3d/data', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'demo' }),
      }),
      { params: Promise.resolve({ id: 'proj-1' }) },
    )
    expect(res.status).toBe(400)
    expect(state.projects.get('proj-1')?.twin3d).toBeNull()
  })

  it('未完成规范复刻返回 400 FLOORPLAN_NOT_STANDARDIZED 且 0 扣费；切回原图仍强制使用规范化底图', async () => {
    state.projects.set('proj-unstd', {
      id: 'proj-unstd',
      name: '未规范复刻项目',
      status: 'active',
      owner: 'user-owner',
      collaborators: [],
      pointMap: buildRealScene(false),
      twin3d: null,
      isDemoTemplate: false,
    })

    const loadSpy = vi.fn(makeImageLoader())
    const extractSpy = vi.fn(makeExtractor())
    const blocked = await generateProjectTwin3d({
      projectId: 'proj-unstd',
      user: { id: 'user-owner', aiCredits: 200 } as never,
      deps: { loadImage: loadSpy, extractShell: extractSpy },
    })
    expect(blocked.status).toBe(400)
    expect(blocked.body.ok).toBe(false)
    if (!blocked.body.ok) {
      expect(blocked.body.code).toBe('FLOORPLAN_NOT_STANDARDIZED')
      expect(blocked.body.error).toContain('规范复刻')
    }
    expect(state.balance).toBe(200)
    expect(state.ledger).toHaveLength(0)
    expect(loadSpy).not.toHaveBeenCalled()
    expect(extractSpy).not.toHaveBeenCalled()

    // 已规范复刻但 2D 画布切回查看原图时，3D 识图依然强制使用规范化底图
    let doc = createSheet({ objects: [] }, { name: '一层图', fileId: 'sh-raw' }).doc
    doc = createArea(doc, { x: 100, y: 100, w: 600, h: 420 }, 'living', '客厅').doc
    const baseFiles = {
      'sh-raw': { id: 'sh-raw', dataURL: '/demo-plans/raw-noisy.png', mimeType: 'image/png' },
    }
    const sheetObj = doc.objects.find((o) => o.kind === 'sheet')!
    const toggled = applyBackdropUpdateToBoard({
      doc,
      files: baseFiles,
      sheetId: sheetObj.sheetId,
      mode: 'original',
      url: '/demo-plans/raw-noisy.png',
      mediaId: 'orig-1',
      originalImageUrl: '/demo-plans/raw-noisy.png',
      originalMediaId: 'orig-1',
      standardizedImageUrl: '/api/media/file/std-forced.png',
      standardizedMediaId: 'std-forced-1',
    })!
    state.projects.set('proj-toggled', {
      id: 'proj-toggled',
      name: '切回原图但已复刻项目',
      status: 'active',
      owner: 'user-owner',
      collaborators: [],
      pointMap: compactScene(encodeDoc(toggled.doc), toggled.files),
      twin3d: null,
      isDemoTemplate: false,
    })

    const loadToggled = vi.fn(makeImageLoader())
    const extractToggled = vi.fn(makeExtractor())
    const okRes = await generateProjectTwin3d({
      projectId: 'proj-toggled',
      user: { id: 'user-owner', aiCredits: 200 } as never,
      deps: { loadImage: loadToggled, extractShell: extractToggled },
    })
    expect(okRes.status).toBe(200)
    expect(okRes.body.ok).toBe(true)
    expect(loadToggled).toHaveBeenCalledTimes(1)
    expect(loadToggled.mock.calls[0]?.[0]?.sheet).toMatchObject({
      imageUrl: '/api/media/file/std-forced.png',
      mediaId: 'std-forced-1',
    })
    expect(extractToggled).toHaveBeenCalledTimes(1)
    expect(extractToggled.mock.calls[0]?.[0]?.backdropImageUrl).toBe(
      '/api/media/file/std-forced.png',
    )
    expect(state.balance).toBe(170)
  })

  it('Issue #681 P0-2：未规范复刻底图显式 allowOriginalFallback=true 放行 3D 生成（扣 30 / 失败全额退 30 / 保留原图）', async () => {
    state.projects.set('proj-unstd-fb', {
      id: 'proj-unstd-fb',
      name: '原图兜底 3D 项目',
      status: 'active',
      owner: 'user-owner',
      collaborators: [],
      pointMap: buildRealScene(false),
      twin3d: null,
      isDemoTemplate: false,
    })

    // 1. 失败场景：放行后扣 30，识图异常自动全额退还 30
    const failRes = await generateProjectTwin3d({
      projectId: 'proj-unstd-fb',
      user: { id: 'user-owner', aiCredits: 200 } as never,
      allowOriginalFallback: true,
      deps: {
        loadImage: makeImageLoader(),
        extractShell: async () => {
          throw new Error('upstream down')
        },
      },
    })
    expect(failRes.status).toBe(500)
    expect(failRes.body.ok).toBe(false)
    if (!failRes.body.ok) {
      expect(failRes.body.refunded).toBe(true)
      expect(failRes.body.refundedCredits).toBe(30)
    }
    expect(state.balance).toBe(200)
    expect(state.ledger.map((l) => l.delta)).toEqual([-30, 30])

    // 2. 成功场景：直接读取原图并完成 3D 生成，余额扣除 30 积分
    const loadSpy = vi.fn(makeImageLoader())
    const extractSpy = vi.fn(makeExtractor())
    const okRes = await generateProjectTwin3d({
      projectId: 'proj-unstd-fb',
      user: { id: 'user-owner', aiCredits: 200 } as never,
      allowOriginalFallback: true,
      deps: { loadImage: loadSpy, extractShell: extractSpy },
    })
    expect(okRes.status).toBe(200)
    expect(okRes.body.ok).toBe(true)
    expect(loadSpy).toHaveBeenCalledTimes(1)
    expect(extractSpy).toHaveBeenCalledTimes(1)
    expect(state.balance).toBe(170)
  })
})
