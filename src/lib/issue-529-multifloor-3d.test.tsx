// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  balance: 300,
  ledger: [] as Array<{ user: string; delta: number; reason: string; balanceAfter: number }>,
  projects: new Map<string, Record<string, unknown>>(),
  quotes: [] as Record<string, unknown>[],
  contracts: [] as Record<string, unknown>[],
  catalog: [] as Record<string, unknown>[],
  currentUser: null as Record<string, unknown> | null,
  shareDocs: [] as Record<string, unknown>[],
  ioDelayMs: 0,
  txSeq: 0,
  lockTails: new Map<string, Promise<void>>(),
  txEvents: [] as Array<{ op: 'find' | 'update'; txId?: string }>,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}))

vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement('img', { src, alt, className }),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => vi.fn(),
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: vi.fn(async () => mocks.currentUser) },
}))

vi.mock('@/lib/cached-data', () => ({
  getCatalog: vi.fn(async () => mocks.catalog),
  resolveMediaUrl: vi.fn(() => null),
}))

vi.mock('@/plugins/state', () => ({
  getPluginFlags: vi.fn(async () => ({ 'twin-3d': true })),
}))

vi.mock('@/lib/share-unlock', () => ({
  checkShareUnlocked: vi.fn(async () => true),
}))

vi.mock('@/lib/project-lock', () => ({
  withProjectLock: vi.fn(
    async (
      _payload: unknown,
      id: string,
      run: (req: { transactionID: string }) => Promise<unknown>,
    ) => {
      const prev = mocks.lockTails.get(id) ?? Promise.resolve()
      let release!: () => void
      const next = new Promise<void>((resolve) => {
        release = resolve
      })
      mocks.lockTails.set(
        id,
        prev.then(() => next),
      )
      await prev
      const txId = `tx-529-${++mocks.txSeq}`
      try {
        return await run({ transactionID: txId })
      } finally {
        release()
      }
    },
  ),
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    findByID: vi.fn(
      async ({
        collection,
        id,
        req,
      }: {
        collection: string
        id: string
        req?: { transactionID?: string }
      }) => {
        if (mocks.ioDelayMs > 0) await new Promise((r) => setTimeout(r, mocks.ioDelayMs))
        if (collection === 'users') return { id, aiCredits: mocks.balance }
        if (collection === 'projects') {
          if (req?.transactionID) mocks.txEvents.push({ op: 'find', txId: req.transactionID })
          const doc = mocks.projects.get(String(id))
          return doc ? structuredClone(doc) : null
        }
        return null
      },
    ),
    find: vi.fn(async ({ collection }: { collection: string }) => {
      if (collection === 'projects') return { docs: mocks.shareDocs }
      if (collection === 'quotes') return { docs: mocks.quotes }
      if (collection === 'contracts') return { docs: mocks.contracts }
      return { docs: [] }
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
        const next = mocks.balance + data.delta
        if (next < 0) throw Object.assign(new Error('积分不足'), { status: 402 })
        mocks.balance = next
        const entry = { ...data, balanceAfter: next }
        mocks.ledger.push(entry)
        return entry
      },
    ),
    update: vi.fn(
      async ({
        collection,
        id,
        data,
        req,
      }: {
        collection: string
        id: string
        data: Record<string, unknown>
        req?: { transactionID?: string }
      }) => {
        if (mocks.ioDelayMs > 0) await new Promise((r) => setTimeout(r, mocks.ioDelayMs))
        if (collection === 'projects') {
          if (req?.transactionID) mocks.txEvents.push({ op: 'update', txId: req.transactionID })
          const existing = mocks.projects.get(String(id))
          if (!existing) throw new Error('Not Found')
          const next = structuredClone({ ...existing, ...data })
          mocks.projects.set(String(id), next)
          return next
        }
        return data
      },
    ),
  })),
}))

vi.mock('@/components/twin-3d/Twin3dIframeHost', () => ({
  Twin3dIframeHost: React.forwardRef(function MockTwin3dHost(
    props: {
      payload: { sheet?: { id?: string; name?: string } | null; points?: unknown[] } | null
    },
    ref,
  ) {
    React.useImperativeHandle(ref, () => ({
      highlightPoints: vi.fn(),
      setViewMode: vi.fn(),
      setWifiCoverage: vi.fn(),
      requestSnapshot: vi.fn(),
      isReady: () => true,
    }))
    return React.createElement(
      'div',
      {
        'data-slot': 'twin3d-iframe-host',
        'data-sheet-id': props.payload?.sheet?.id ?? '',
        'data-sheet-name': props.payload?.sheet?.name ?? '',
        'data-point-count': String(props.payload?.points?.length ?? 0),
      },
      props.payload?.sheet?.name ?? '3D Viewport',
    )
  }),
}))

import { WorkspaceChromeProvider } from '@/components/workspace-chrome'
import { ShareTwin3dTabs } from '@/components/twin-3d/ShareTwin3dTabs'
import { Twin3dWorkspace } from '@/app/(frontend)/(workspace)/projects/[id]/twin-3d/twin-3d-workspace'
import {
  GET as getProjectTwin3dData,
  PUT as putProjectTwin3dData,
} from '@/app/api/projects/[id]/twin-3d/data/route'
import { GET as getShareTwin3dData } from '@/app/api/share/[token]/twin-3d/data/route'
import { encodeDoc } from '@/board/packs/smart-home/codec'
import { createArea, createPoint, createSheet } from '@/board/packs/smart-home/ops'
import { applyBackdropUpdateToBoard } from '@/lib/floorplan-backdrop'
import { compactScene } from '@/lib/point-scene'
import { collectProjectBackdropAllowlist } from '@/lib/share-link'
import { generateProjectTwin3d } from '@/lib/twin3d-generate'
import {
  buildEeveeProjectTwinPayload,
  hasAnyTwin3dShell,
  hasForbiddenShellCommerceData,
  isTwin3dMultiFloorStore,
  resolveTwin3dShellForSheet,
  upsertTwin3dFloorShell,
  type EeveeProjectTwinPayload,
  type Twin3dFloorSummary,
  type Twin3dShell,
} from '@/lib/twin3d-payload'
import { TWIN_3D_GENERATE_DEFAULT_COST } from '@/lib/twin3d-credits'
import { listProjectTwin3dFloors } from '@/lib/twin3d-vision-core'

const PROJ_UUID = '11111111-2222-4333-8444-555555555529'
const OTHER_UUID = '99999999-8888-4777-8666-555555555599'
const F1_FILE = `mcp-floor-${PROJ_UUID}-1f.png`
const F2_FILE = `mcp-floor-${PROJ_UUID}-2f.png`
const OTHER_FILE = `mcp-floor-${OTHER_UUID}-secret.png`
const SHARE_TOKEN = 'share-villa-529-multifloor'

function makeShell(tag: string, imageUrl: string, widthMm = 10000): Twin3dShell {
  return {
    backdrop2d: { imageUrl, sourceWidth: 1200, sourceHeight: 800 },
    walls: [
      { id: `${tag}_W1`, start: [0, 0], end: [widthMm, 0], type: 'exterior', thickness: 240 },
      {
        id: `${tag}_W2`,
        start: [widthMm, 0],
        end: [widthMm, 6000],
        type: 'exterior',
        thickness: 240,
      },
      { id: `${tag}_W3`, start: [widthMm, 6000], end: [0, 6000], type: 'exterior', thickness: 240 },
      { id: `${tag}_W4`, start: [0, 6000], end: [0, 0], type: 'exterior', thickness: 240 },
    ],
    openings: [{ id: `${tag}_D1`, wallId: `${tag}_W1`, type: 'entry_door', offsetAlongWall: 2000 }],
    rooms: [
      {
        id: `${tag}_R1`,
        name: tag === '1F' ? '一层客厅' : '二层主卧',
        type: tag === '1F' ? 'living' : 'master_bedroom',
        polygon: [
          [240, 240],
          [widthMm - 240, 240],
          [widthMm - 240, 5760],
          [240, 5760],
        ],
      },
    ],
  }
}

function buildTwoFloorVillaScene(opts: { standardize2F?: boolean } = {}) {
  const r1 = createSheet({ objects: [] }, { name: '1F 客餐厅', fileId: 'f1' })
  let doc = r1.doc
  const sheet1Id = r1.obj.sheetId
  doc = createArea(doc, { x: 80, y: 80, w: 500, h: 360 }, 'living', '客餐厅').doc
  doc = createPoint(
    doc,
    {
      symbolId: 'downlight',
      sizeCm: null,
      real: false,
      data: { deviceType: 'downlight', code: 'L1' },
    },
    { x: 260, y: 200 },
  ).doc
  doc = createPoint(
    doc,
    {
      symbolId: 'switch-2',
      sizeCm: null,
      real: false,
      data: { deviceType: 'switch-2', code: 'K1' },
    },
    { x: 160, y: 260 },
  ).doc

  const r2 = createSheet(doc, { name: '2F 主卧', fileId: 'f2' })
  doc = r2.doc
  const sheet2Id = r2.obj.sheetId
  const s2 = r2.obj
  doc = createArea(doc, { x: s2.x + 80, y: s2.y + 80, w: 460, h: 340 }, 'bedroom', '主卧套房').doc
  doc = createPoint(
    doc,
    {
      symbolId: 'curtain-track',
      sizeCm: null,
      real: false,
      data: { deviceType: 'curtain-track', code: 'C1' },
    },
    { x: s2.x + 280, y: s2.y + 180 },
  ).doc

  let files: Record<string, { id: string; dataURL: string; mimeType: string }> = {
    f1: { id: 'f1', dataURL: `/api/media/file/${F1_FILE}`, mimeType: 'image/png' },
    f2: { id: 'f2', dataURL: `/api/media/file/${F2_FILE}`, mimeType: 'image/png' },
  }

  const upd1 = applyBackdropUpdateToBoard({
    doc,
    files,
    sheetId: sheet1Id,
    mode: 'standardized',
    url: `/api/media/file/${F1_FILE}`,
    mediaId: 'm-1f',
    originalImageUrl: `/api/media/file/${F1_FILE}`,
    originalMediaId: 'm-1f',
    standardizedImageUrl: `/api/media/file/${F1_FILE}`,
    standardizedMediaId: 'm-1f',
  })!
  doc = upd1.doc
  files = upd1.files

  if (opts.standardize2F !== false) {
    const upd2 = applyBackdropUpdateToBoard({
      doc,
      files,
      sheetId: sheet2Id,
      mode: 'standardized',
      url: `/api/media/file/${F2_FILE}`,
      mediaId: 'm-2f',
      originalImageUrl: `/api/media/file/${F2_FILE}`,
      originalMediaId: 'm-2f',
      standardizedImageUrl: `/api/media/file/${F2_FILE}`,
      standardizedMediaId: 'm-2f',
    })!
    doc = upd2.doc
    files = upd2.files
  }

  return { doc, files, scene: compactScene(encodeDoc(doc), files), sheet1Id, sheet2Id }
}

const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  mocks.balance = 300
  mocks.ledger = []
  mocks.projects.clear()
  mocks.quotes = []
  mocks.contracts = []
  mocks.catalog = []
  mocks.shareDocs = []
  mocks.ioDelayMs = 0
  mocks.txSeq = 0
  mocks.lockTails.clear()
  mocks.txEvents = []
  mocks.currentUser = { id: 'user-owner', aiCredits: 300 }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Issue #529 · D4 多楼层别墅 3D 存储、按 sheetId 生成/读取与零串层隔离', () => {
  it('100% 兼容历史 v1 单层 JSON，升级到 v2 自动保留 1F，且拒绝嵌套商业字段', () => {
    const { scene, sheet1Id, sheet2Id } = buildTwoFloorVillaScene()
    const legacyShell1F = makeShell('1F', `/api/media/file/${F1_FILE}`, 10000)
    const shell2F = makeShell('2F', `/api/media/file/${F2_FILE}`, 8600)

    // 1. 历史 v1 单层数据读出不破坏原结构：默认与 1F 命中 1F，切到 2F 返回 null 绝不串层
    expect(hasAnyTwin3dShell(legacyShell1F)).toBe(true)
    const resDefault = resolveTwin3dShellForSheet(legacyShell1F, {
      availableSheetIds: [sheet1Id, sheet2Id],
      primarySheetId: sheet1Id,
    })
    expect(resDefault.version).toBe(1)
    expect(resDefault.sheetId).toBe(sheet1Id)
    expect(resDefault.shell?.walls[0]?.id).toBe('1F_W1')

    const res2FOnLegacy = resolveTwin3dShellForSheet(legacyShell1F, {
      requestedSheetId: sheet2Id,
      availableSheetIds: [sheet1Id, sheet2Id],
      primarySheetId: sheet1Id,
    })
    expect(res2FOnLegacy.shell).toBeNull()

    // 2. 在历史 v1 基础上生成 2F 自动平滑升级到 v2，同时完整保留 1F
    const upgraded = upsertTwin3dFloorShell(legacyShell1F, {
      sheetId: sheet2Id,
      shell: shell2F,
      legacySheetId: sheet1Id,
    })
    expect(isTwin3dMultiFloorStore(upgraded)).toBe(true)
    if (isTwin3dMultiFloorStore(upgraded)) {
      expect(upgraded.defaultSheetId).toBe(sheet1Id)
      expect(Object.keys(upgraded.sheets).sort()).toEqual([sheet1Id, sheet2Id].sort())
      expect(upgraded.sheets[sheet1Id]?.walls[0]?.id).toBe('1F_W1')
      expect(upgraded.sheets[sheet2Id]?.walls[0]?.id).toBe('2F_W1')
    }

    // 3. 禁止在 v2 任意楼层中夹带 SKU / 价格 / 成本
    const poisonedV2 = {
      version: 2,
      defaultSheetId: sheet1Id,
      sheets: { [sheet1Id]: { ...legacyShell1F, price: 999 } },
    }
    expect(hasForbiddenShellCommerceData(poisonedV2)).toBe(true)
    expect(isTwin3dMultiFloorStore(poisonedV2)).toBe(false)

    // 4. 按 sheetId 拼装载荷：1F 与 2F 各自仅包含本层图纸、区域与点位（零串层）
    const p1 = buildEeveeProjectTwinPayload({
      project: { id: PROJ_UUID, name: '湖山独栋别墅', pointMap: scene, twin3d: upgraded },
      products: [],
      sheetId: sheet1Id,
    })
    const p2 = buildEeveeProjectTwinPayload({
      project: { id: PROJ_UUID, name: '湖山独栋别墅', pointMap: scene, twin3d: upgraded },
      products: [],
      sheetId: sheet2Id,
    })
    expect(p1?.sheet?.id).toBe(sheet1Id)
    expect(p1?.areas?.map((a) => a.name)).toEqual(['客餐厅'])
    expect(p1?.points?.map((p) => p.deviceType).sort()).toEqual(['downlight', 'switch-2'])
    expect(p1?.shell.walls[0]?.id).toBe('1F_W1')

    expect(p2?.sheet?.id).toBe(sheet2Id)
    expect(p2?.areas?.map((a) => a.name)).toEqual(['主卧套房'])
    expect(p2?.points?.map((p) => p.deviceType)).toEqual(['curtain-track'])
    expect(p2?.shell.walls[0]?.id).toBe('2F_W1')

    // 5. 底图代理白名单自动覆盖 v2 全部楼层私有图，且仍阻断跨项目私图
    const allow = collectProjectBackdropAllowlist({
      id: PROJ_UUID,
      pointMap: scene,
      twin3d: {
        version: 2,
        defaultSheetId: sheet1Id,
        sheets: {
          [sheet1Id]: legacyShell1F,
          [sheet2Id]: shell2F,
          poisoned: makeShell('X', `/api/media/file/${OTHER_FILE}`),
        },
      },
    })
    expect(allow.allowedMediaFiles.has(F1_FILE)).toBe(true)
    expect(allow.allowedMediaFiles.has(F2_FILE)).toBe(true)
    expect(allow.allowedMediaFiles.has(OTHER_FILE)).toBe(false)
  })

  it('按 sheetId 分别生成 1F 与 2F（互不覆盖），非法/未复刻楼层 0 扣费；工作台与分享 API 按层返回', async () => {
    const { doc, files, scene, sheet1Id, sheet2Id } = buildTwoFloorVillaScene({
      standardize2F: false,
    })
    mocks.projects.set(PROJ_UUID, {
      id: PROJ_UUID,
      name: '湖山独栋别墅',
      status: 'active',
      owner: 'user-owner',
      collaborators: [],
      pointMap: scene,
      twin3d: null,
      shareConfig: { enabled: true, token: SHARE_TOKEN },
    })

    const loadImage = vi.fn(async () => ({
      buffer: ONE_PIXEL_PNG,
      sourceWidth: 1200,
      sourceHeight: 800,
    }))
    const extractShell = vi.fn(async ({ sheet }: { sheet: { id: string; imageUrl: string } }) => ({
      shell: makeShell(
        sheet.id === sheet1Id ? '1F' : '2F',
        sheet.imageUrl,
        sheet.id === sheet1Id ? 10000 : 8400,
      ),
      modelId: 'gemini-4-neon',
      durationMs: 200,
      usedFallback: false,
      attempts: [{ modelId: 'gemini-4-neon', durationMs: 200, ok: true }],
    }))

    // 1. 无效 sheetId -> 400 且 0 扣费
    const badSheet = await generateProjectTwin3d({
      projectId: PROJ_UUID,
      user: { id: 'user-owner', aiCredits: 300 } as never,
      sheetId: 'non-existent-floor',
      deps: { loadImage, extractShell },
    })
    expect(badSheet.status).toBe(400)
    expect(mocks.balance).toBe(300)

    // 2. 2F 尚未规范复刻 -> 400 FLOORPLAN_NOT_STANDARDIZED 且 0 扣费
    const unstd2F = await generateProjectTwin3d({
      projectId: PROJ_UUID,
      user: { id: 'user-owner', aiCredits: 300 } as never,
      sheetId: sheet2Id,
      deps: { loadImage, extractShell },
    })
    expect(unstd2F.status).toBe(400)
    if (!unstd2F.body.ok) expect(unstd2F.body.code).toBe('FLOORPLAN_NOT_STANDARDIZED')
    expect(mocks.balance).toBe(300)

    // 3. 生成 1F（消耗 30 积分）
    const gen1 = await generateProjectTwin3d({
      projectId: PROJ_UUID,
      user: { id: 'user-owner', aiCredits: 300 } as never,
      sheetId: sheet1Id,
      deps: { loadImage, extractShell },
    })
    expect(gen1.status).toBe(200)
    expect(mocks.balance).toBe(270)
    if (gen1.status === 200 && gen1.body.ok) {
      expect(gen1.body.sheetId).toBe(sheet1Id)
      expect((gen1.body.floors ?? []).map((f) => [f.sheetId, f.hasShell])).toEqual([
        [sheet1Id, true],
        [sheet2Id, false],
      ])
    }

    // 4. 在同一份点位图上完成 2F 规范复刻（保持原 sheet1Id / sheet2Id 不变）后再生成 2F，确认 1F 与 2F 均完整留存
    const upd2 = applyBackdropUpdateToBoard({
      doc,
      files,
      sheetId: sheet2Id,
      mode: 'standardized',
      url: `/api/media/file/${F2_FILE}`,
      mediaId: 'm-2f',
      originalImageUrl: `/api/media/file/${F2_FILE}`,
      originalMediaId: 'm-2f',
      standardizedImageUrl: `/api/media/file/${F2_FILE}`,
      standardizedMediaId: 'm-2f',
    })!
    const curProj = mocks.projects.get(PROJ_UUID)!
    curProj.pointMap = compactScene(encodeDoc(upd2.doc), upd2.files)
    const gen2 = await generateProjectTwin3d({
      projectId: PROJ_UUID,
      user: { id: 'user-owner', aiCredits: 270 } as never,
      sheetId: sheet2Id,
      deps: { loadImage, extractShell },
    })
    expect(gen2.status).toBe(200)
    expect(mocks.balance).toBe(240)
    const savedTwin3d = mocks.projects.get(PROJ_UUID)!.twin3d
    expect(isTwin3dMultiFloorStore(savedTwin3d)).toBe(true)

    // 5. 工作台数据接口与分享数据接口分别按 ?sheetId= 精准返回对应楼层与代理底图
    const wsRes = await getProjectTwin3dData(
      new Request(
        `http://127.0.0.1:3000/api/projects/${PROJ_UUID}/twin-3d/data?sheetId=${sheet2Id}`,
      ),
      { params: Promise.resolve({ id: PROJ_UUID }) },
    )
    const wsJson = (await wsRes.json()) as {
      ok: boolean
      activeSheetId: string
      floors: Twin3dFloorSummary[]
      project: EeveeProjectTwinPayload
    }
    expect(wsRes.status).toBe(200)
    expect(wsJson.activeSheetId).toBe(sheet2Id)
    expect(wsJson.floors).toHaveLength(2)
    expect(wsJson.project.sheet?.id).toBe(sheet2Id)
    expect(wsJson.project.points?.map((p) => p.deviceType)).toEqual(['curtain-track'])

    mocks.shareDocs = [mocks.projects.get(PROJ_UUID)!]
    const shRes = await getShareTwin3dData(
      new Request(
        `http://127.0.0.1:3000/api/share/${SHARE_TOKEN}/twin-3d/data?sheetId=${sheet2Id}`,
      ),
      { params: Promise.resolve({ token: SHARE_TOKEN }) },
    )
    const shJson = (await shRes.json()) as {
      ok: boolean
      activeSheetId: string
      floors: Array<{ sheetId: string; name: string }>
      project: EeveeProjectTwinPayload
    }
    expect(shRes.status).toBe(200)
    expect(shJson.activeSheetId).toBe(sheet2Id)
    expect(shJson.floors.map((f) => f.name)).toEqual(['1F 客餐厅', '2F 主卧'])
    expect(shJson.project.sheet?.imageUrl).toContain(
      `/api/share/${SHARE_TOKEN}/twin-3d/backdrop?file=`,
    )
    expect(shJson.project.shell.backdrop2d?.imageUrl).toContain(encodeURIComponent(F2_FILE))
  })

  it('UI 楼层切换器：单层项目零冗余；多楼层工作台与分享页丝滑切层且不串点位', async () => {
    const { scene, sheet1Id, sheet2Id } = buildTwoFloorVillaScene()
    const twinStore = {
      version: 2 as const,
      defaultSheetId: sheet1Id,
      sheets: {
        [sheet1Id]: makeShell('1F', `/api/media/file/${F1_FILE}`),
      },
    }
    const floorMeta = listProjectTwin3dFloors(scene, twinStore)
    const payload1F = buildEeveeProjectTwinPayload({
      project: { id: PROJ_UUID, name: '湖山独栋别墅', pointMap: scene, twin3d: twinStore },
      products: [],
      sheetId: sheet1Id,
    })!
    const payload2F = buildEeveeProjectTwinPayload({
      project: {
        id: PROJ_UUID,
        name: '湖山独栋别墅',
        pointMap: scene,
        twin3d: {
          ...twinStore,
          sheets: {
            ...twinStore.sheets,
            [sheet2Id]: makeShell('2F', `/api/media/file/${F2_FILE}`),
          },
        },
      },
      products: [],
      sheetId: sheet2Id,
    })!

    // 1. 单层项目：绝不渲染楼层切换器
    act(() => {
      root.render(
        React.createElement(
          WorkspaceChromeProvider,
          null,
          React.createElement(Twin3dWorkspace, {
            projectId: PROJ_UUID,
            projectName: '单层平层',
            readOnly: false,
            archived: false,
            pluginEnabled: true,
            initialPayload: payload1F,
            floors: [floorMeta.floors[0]!],
            initialSheetId: sheet1Id,
            sheetPreview: {
              hasSheet: true,
              isStandardized: true,
              sheetId: sheet1Id,
              sheetName: '1F 客餐厅',
              imageUrl: `/api/media/file/${F1_FILE}`,
              areaCount: 1,
              pointCount: 2,
              areaNames: ['客餐厅'],
            },
            generateCost: TWIN_3D_GENERATE_DEFAULT_COST,
            initialCredits: 200,
          }),
        ),
      )
    })
    expect(host.querySelector('[data-slot="twin3d-floor-switcher"]')).toBeNull()

    // 2. 多楼层工作台（1F 已生成、2F 待生成）：渲染顶栏切换器，切到 2F 显示待生成空态，切回 1F 立刻恢复 1F 视口
    act(() => {
      root.render(
        React.createElement(
          WorkspaceChromeProvider,
          null,
          React.createElement(Twin3dWorkspace, {
            projectId: PROJ_UUID,
            projectName: '湖山独栋别墅',
            readOnly: false,
            archived: false,
            pluginEnabled: true,
            initialPayload: payload1F,
            floors: floorMeta.floors,
            initialSheetId: sheet1Id,
            sheetPreview: {
              hasSheet: true,
              isStandardized: true,
              sheetId: sheet1Id,
              sheetName: '1F 客餐厅',
              imageUrl: `/api/media/file/${F1_FILE}`,
              areaCount: 1,
              pointCount: 2,
              areaNames: ['客餐厅'],
            },
            generateCost: TWIN_3D_GENERATE_DEFAULT_COST,
            initialCredits: 200,
          }),
        ),
      )
    })
    const switcher = host.querySelector('[data-slot="twin3d-floor-switcher"]')
    expect(switcher).not.toBeNull()
    expect(
      host.querySelector('[data-slot="twin3d-iframe-host"]')?.getAttribute('data-point-count'),
    ).toBe('2')

    const f2Btn = host.querySelector<HTMLButtonElement>(`[data-floor-sheet-id="${sheet2Id}"]`)!
    expect(f2Btn.getAttribute('data-floor-ready')).toBe('false')
    await act(async () => {
      f2Btn.click()
    })
    expect(host.querySelector('[data-slot="twin3d-empty-real-generate"]')).not.toBeNull()
    expect(host.textContent).toContain('2F 主卧')

    const f1Btn = host.querySelector<HTMLButtonElement>(`[data-floor-sheet-id="${sheet1Id}"]`)!
    await act(async () => {
      f1Btn.click()
    })
    expect(
      host.querySelector('[data-slot="twin3d-iframe-host"]')?.getAttribute('data-sheet-id'),
    ).toBe(sheet1Id)

    // 3. 分享页多楼层切换：切到 3D 后拉取 1F，点击 2F 拉取 ?sheetId=2F 并切换 3D 载荷
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => ({
        ok: true,
        activeSheetId: url.includes(sheet2Id) ? sheet2Id : sheet1Id,
        floors: [
          { sheetId: sheet1Id, name: '1F 客餐厅', floorTag: '1F', areaCount: 1, pointCount: 2 },
          { sheetId: sheet2Id, name: '2F 主卧', floorTag: '2F', areaCount: 1, pointCount: 1 },
        ],
        project: url.includes(sheet2Id) ? payload2F : payload1F,
      }),
    }))
    vi.stubGlobal('fetch', fetchMock)

    act(() => {
      root.render(
        React.createElement(ShareTwin3dTabs, {
          shareToken: SHARE_TOKEN,
          shareTitle: '湖山独栋别墅',
          floors: [
            { sheetId: sheet1Id, name: '1F 客餐厅', floorTag: '1F', areaCount: 1, pointCount: 2 },
            { sheetId: sheet2Id, name: '2F 主卧', floorTag: '2F', areaCount: 1, pointCount: 1 },
          ],
          planeSlot: React.createElement('div', null, '2D Plan'),
        }),
      )
    })
    const tab3d = Array.from(host.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent?.includes('3D 空间漫游'),
    ) as HTMLElement
    await act(async () => {
      tab3d.click()
      await Promise.resolve()
    })
    expect(host.querySelector('[data-slot="twin3d-floor-switcher"]')).not.toBeNull()
    expect(
      host.querySelector('[data-slot="twin3d-iframe-host"]')?.getAttribute('data-sheet-id'),
    ).toBe(sheet1Id)

    const shareF2Btn = host.querySelector<HTMLButtonElement>(`[data-floor-sheet-id="${sheet2Id}"]`)!
    await act(async () => {
      shareF2Btn.click()
      await Promise.resolve()
    })
    expect(fetchMock).toHaveBeenLastCalledWith(
      `/api/share/${SHARE_TOKEN}/twin-3d/data?sheetId=${encodeURIComponent(sheet2Id)}`,
      expect.objectContaining({ cache: 'no-store' }),
    )
    expect(
      host.querySelector('[data-slot="twin3d-iframe-host"]')?.getAttribute('data-sheet-id'),
    ).toBe(sheet2Id)
    expect(
      host.querySelector('[data-slot="twin3d-iframe-host"]')?.getAttribute('data-point-count'),
    ).toBe('1')
  })

  it('行锁事务防丢层：同一项目并发 PUT 1F/2F 与并发生成+保存均双双完整落库', async () => {
    const { scene, sheet1Id, sheet2Id } = buildTwoFloorVillaScene({ standardize2F: true })
    mocks.projects.set(PROJ_UUID, {
      id: PROJ_UUID,
      name: '湖山独栋别墅',
      status: 'active',
      owner: 'user-owner',
      collaborators: [],
      pointMap: scene,
      twin3d: {
        version: 2,
        defaultSheetId: sheet1Id,
        sheets: {
          [sheet1Id]: makeShell('1F', `/api/media/file/${F1_FILE}`, 10000),
          [sheet2Id]: makeShell('2F', `/api/media/file/${F2_FILE}`, 8600),
        },
      },
    })
    mocks.ioDelayMs = 12

    // 1. Promise.all 并发 PUT 修改 1F 与 2F 墙体标识（模拟真实并发读-改-写）
    const shell1Next = makeShell('1F_NEXT', `/api/media/file/${F1_FILE}`, 10200)
    const shell2Next = makeShell('2F_NEXT', `/api/media/file/${F2_FILE}`, 8800)
    const [put1, put2] = await Promise.all([
      putProjectTwin3dData(
        new Request(`http://127.0.0.1:3000/api/projects/${PROJ_UUID}/twin-3d/data`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sheetId: sheet1Id, shell: shell1Next }),
        }),
        { params: Promise.resolve({ id: PROJ_UUID }) },
      ),
      putProjectTwin3dData(
        new Request(`http://127.0.0.1:3000/api/projects/${PROJ_UUID}/twin-3d/data`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sheetId: sheet2Id, shell: shell2Next }),
        }),
        { params: Promise.resolve({ id: PROJ_UUID }) },
      ),
    ])
    expect(put1.status).toBe(200)
    expect(put2.status).toBe(200)

    const storedAfterConcurrentPut = mocks.projects.get(PROJ_UUID)!.twin3d
    expect(isTwin3dMultiFloorStore(storedAfterConcurrentPut)).toBe(true)
    if (isTwin3dMultiFloorStore(storedAfterConcurrentPut)) {
      expect(storedAfterConcurrentPut.sheets[sheet1Id]?.walls[0]?.id).toBe('1F_NEXT_W1')
      expect(storedAfterConcurrentPut.sheets[sheet2Id]?.walls[0]?.id).toBe('2F_NEXT_W1')
    }
    // 验证每次写回均在独立 transactionID 下完成「锁内重读 -> 锁内更新」
    expect(mocks.txEvents.map((e) => e.op)).toEqual(['find', 'update', 'find', 'update'])
    expect(mocks.txEvents[0]?.txId).toBe(mocks.txEvents[1]?.txId)
    expect(mocks.txEvents[2]?.txId).toBe(mocks.txEvents[3]?.txId)
    expect(mocks.txEvents[0]?.txId).not.toBe(mocks.txEvents[2]?.txId)

    // 2. 并发生成 1F（耗时长）期间同时 PUT 保存 2F 新版本：生成落库时在行锁内重读最新 2F，绝不覆盖
    let releaseExtract!: () => void
    const extractGate = new Promise<void>((r) => {
      releaseExtract = r
    })
    const shell1Gen = makeShell('1F_GEN', `/api/media/file/${F1_FILE}`, 10500)
    const shell2Mid = makeShell('2F_MID', `/api/media/file/${F2_FILE}`, 9100)

    const genPromise = generateProjectTwin3d({
      projectId: PROJ_UUID,
      user: { id: 'user-owner', aiCredits: 300 } as never,
      sheetId: sheet1Id,
      deps: {
        loadImage: async () => ({ buffer: ONE_PIXEL_PNG, sourceWidth: 1200, sourceHeight: 800 }),
        extractShell: async () => {
          await extractGate
          return {
            shell: shell1Gen,
            modelId: 'gemini-4-neon',
            durationMs: 120,
            usedFallback: false,
            attempts: [{ modelId: 'gemini-4-neon', durationMs: 120, ok: true }],
          }
        },
      },
    })

    // 在 1F 视觉识别尚未返回时并发保存 2F
    const midPutRes = await putProjectTwin3dData(
      new Request(`http://127.0.0.1:3000/api/projects/${PROJ_UUID}/twin-3d/data`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId: sheet2Id, shell: shell2Mid }),
      }),
      { params: Promise.resolve({ id: PROJ_UUID }) },
    )
    expect(midPutRes.status).toBe(200)

    // 放行 1F 生成落库
    releaseExtract()
    const genRes = await genPromise
    expect(genRes.status).toBe(200)

    const storedAfterGenAndPut = mocks.projects.get(PROJ_UUID)!.twin3d
    expect(isTwin3dMultiFloorStore(storedAfterGenAndPut)).toBe(true)
    if (isTwin3dMultiFloorStore(storedAfterGenAndPut)) {
      expect(storedAfterGenAndPut.sheets[sheet1Id]?.walls[0]?.id).toBe('1F_GEN_W1')
      expect(storedAfterGenAndPut.sheets[sheet2Id]?.walls[0]?.id).toBe('2F_MID_W1')
    }
  })

  it('双层项目 PUT { shell: null } 省略 sheetId 时仅清除默认 1F、完整保留 2F，全部清空后才置 null', async () => {
    const { scene, sheet1Id, sheet2Id } = buildTwoFloorVillaScene()
    const shell1 = makeShell('1F_CLR', `/api/media/file/${F1_FILE}`, 10000)
    const shell2 = makeShell('2F_KEEP', `/api/media/file/${F2_FILE}`, 9200)

    // 1. 纯函数层：省略 sheetId 清空默认 1F 仅删 1F 并把 defaultSheetId 切至 2F
    const initialV2 = {
      version: 2 as const,
      defaultSheetId: sheet1Id,
      sheets: { [sheet1Id]: shell1, [sheet2Id]: shell2 },
    }
    const afterClear1 = upsertTwin3dFloorShell(initialV2, {
      shell: null,
      legacySheetId: sheet1Id,
      availableSheetIds: [sheet1Id, sheet2Id],
    })
    expect(isTwin3dMultiFloorStore(afterClear1)).toBe(true)
    if (isTwin3dMultiFloorStore(afterClear1)) {
      expect(afterClear1.defaultSheetId).toBe(sheet2Id)
      expect(afterClear1.sheets[sheet1Id]).toBeUndefined()
      expect(afterClear1.sheets[sheet2Id]?.walls[0]?.id).toBe('2F_KEEP_W1')
    }
    expect(
      upsertTwin3dFloorShell(afterClear1, {
        shell: null,
        legacySheetId: sheet1Id,
        availableSheetIds: [sheet1Id, sheet2Id],
      }),
    ).toBeNull()

    // 2. API 层：PUT /twin-3d/data 仅传 { shell: null }（省略 sheetId）
    mocks.projects.set(PROJ_UUID, {
      id: PROJ_UUID,
      name: '双层清空防误删测试别墅',
      owner: 'user-owner',
      collaborators: [],
      pointMap: scene,
      twin3d: initialV2,
      defaultProducts: [],
      finalQuote: null,
      shareConfig: { enabled: false },
    })

    const res1 = await putProjectTwin3dData(
      new Request(`http://127.0.0.1:3000/api/projects/${PROJ_UUID}/twin-3d/data`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shell: null }),
      }),
      { params: Promise.resolve({ id: PROJ_UUID }) },
    )
    expect(res1.status).toBe(200)
    const body1 = (await res1.json()) as { ok: boolean; hasShell: boolean; sheetId?: string }
    expect(body1.ok).toBe(true)
    expect(body1.hasShell).toBe(true)
    expect(body1.sheetId).toBe(sheet1Id)

    const dbAfterFirstClear = mocks.projects.get(PROJ_UUID)!.twin3d
    expect(isTwin3dMultiFloorStore(dbAfterFirstClear)).toBe(true)
    if (isTwin3dMultiFloorStore(dbAfterFirstClear)) {
      expect(dbAfterFirstClear.defaultSheetId).toBe(sheet2Id)
      expect(dbAfterFirstClear.sheets[sheet1Id]).toBeUndefined()
      expect(dbAfterFirstClear.sheets[sheet2Id]?.walls[0]?.id).toBe('2F_KEEP_W1')
    }

    // 再清一次剩余默认 2F 后整栋变空，此时才落库 null
    const res2 = await putProjectTwin3dData(
      new Request(`http://127.0.0.1:3000/api/projects/${PROJ_UUID}/twin-3d/data`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shell: null }),
      }),
      { params: Promise.resolve({ id: PROJ_UUID }) },
    )
    expect(res2.status).toBe(200)
    const body2 = (await res2.json()) as { ok: boolean; hasShell: boolean; sheetId?: string }
    expect(body2.ok).toBe(true)
    expect(body2.hasShell).toBe(false)
    expect(body2.sheetId).toBe(sheet2Id)
    expect(mocks.projects.get(PROJ_UUID)!.twin3d).toBeNull()
  })
})
