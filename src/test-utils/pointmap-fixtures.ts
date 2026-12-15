import { act, type ComponentProps, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import sharp from 'sharp'
import { expect, vi } from 'vitest'

import type { PointMapCanvasPane } from '@/app/(frontend)/(workspace)/projects/[id]/point-map/editor-canvas-pane'
import type { PointMapDialogs } from '@/app/(frontend)/(workspace)/projects/[id]/point-map/editor-dialogs'
import type { PointMapEditor } from '@/app/(frontend)/(workspace)/projects/[id]/point-map/point-map-editor'
import type { BoardDoc, SheetObj, SymbolObj, Vec, ViewSettings } from '@/board/core/types'
import { encodeDoc } from '@/board/packs/smart-home/codec'
import { createArea, createPoint, createSheet, updateSheet } from '@/board/packs/smart-home/ops'
import type { AreaType } from '@/lib/area-types'
import { applyStandardizedSheetToStoredScene } from '@/lib/floorplan-backdrop'
import {
  parseAndValidateSmartPointsVisionResult,
  type SmartPointAnnotationMode,
} from '@/lib/point-map-smart-vision-core'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import { compactScene, sceneSheets, type StoredScene } from '@/lib/point-scene'
import type { User } from '@/payload-types'
import type { VisionCapableModelEntry } from '@/plugins/ai-copilot/channels'
import type { AiModelConfig } from '@/plugins/ai-copilot/templates'

const noop = () => {}
const asyncNoop = async () => {}
const fill = (keys: string, val: unknown) =>
  Object.fromEntries(keys.split(' ').map((k) => [k, val]))
const EMPTY_SNAP = { elements: [], sheets: [], areas: [], points: [] }

// ── Board core primitives ──────────────────────────────────────────────────

export const vecPath = (pts: Array<[number, number]>): Vec[] => pts.map(([x, y]) => ({ x, y }))

export function makeSymbolObj(o: Partial<SymbolObj> = {}): SymbolObj {
  const dt = (o.data?.deviceType as string) ?? o.symbolId ?? 'downlight'
  return {
    kind: 'symbol',
    id: 'sym-1',
    symbolId: dt,
    x: 200,
    y: 200,
    angle: 0,
    code: 'L1',
    sizeCm: null,
    real: false,
    ...o,
    data: { deviceType: dt, ...o.data },
  }
}

export const makeSheetObj = (o: Partial<SheetObj> = {}): SheetObj => ({
  kind: 'sheet',
  id: 'sh-1',
  sheetId: 'sh-1',
  x: 0,
  y: 0,
  name: '一层平面图',
  w: 1000,
  h: 800,
  fileId: 'f1',
  mediaId: null,
  mmPerUnit: 12,
  ...o,
})

export const defaultBoardView = (o: Partial<ViewSettings> = {}): ViewSettings => ({
  grid: false,
  rulers: false,
  labels: true,
  symbolStyle: 'plan',
  symbolSize: 28,
  sheetOpacity: 1,
  layers: { sheet: true, area: true, shape: true, symbol: true },
  overlays: {},
  ...o,
})

// ── Board scene fixtures ───────────────────────────────────────────────────

type SceneOpts = {
  blank?: boolean
  sheetId?: string
  sheetName?: string
  fileId?: string
  mediaId?: string | null
  imageUrl?: string
  mmPerUnit?: number
  scaleSource?: 'auto' | 'manual'
  sheets?: Array<{ name: string; fileId: string; mediaId?: string; dataURL?: string }>
  areas?: Array<[number, number, number, number, AreaType, string]>
  points?: Array<[string, number, number, Record<string, unknown>?]>
  standardized?:
    | boolean
    | { url?: string; mediaId?: string; origUrl?: string; origMediaId?: string }
}

export function buildPointMapScene(o: SceneOpts = {}): StoredScene {
  const isBlank = Boolean(o.blank)
  const imageUrl = isBlank ? BLANK_SHEET_URL : (o.imageUrl ?? '/sample-floor.png')
  let doc: BoardDoc = { objects: [] }
  const files: StoredScene['files'] = {}
  const mediaId = isBlank || o.mediaId === null ? undefined : (o.mediaId ?? 'm1')
  const sheets = o.sheets ?? [
    {
      name: isBlank ? '空白' : (o.sheetName ?? '一层平面'),
      fileId: isBlank ? BLANK_SHEET_FILE_ID : (o.fileId ?? 'sheet-1'),
      mediaId,
      dataURL: imageUrl,
    },
  ]
  let firstSheetId = ''
  sheets.forEach((s, i) => {
    const res = createSheet(doc, { name: s.name, fileId: s.fileId, mediaId: s.mediaId ?? null })
    if (i === 0) {
      firstSheetId = o.sheetId ?? res.obj.sheetId
      if (o.sheetId) res.obj.sheetId = o.sheetId
    }
    doc = res.doc
    files[s.fileId] = {
      id: s.fileId,
      dataURL: s.dataURL ?? imageUrl,
      mimeType: isBlank ? 'image/svg+xml' : 'image/png',
      created: i + 1,
    }
  })
  if (o.mmPerUnit !== undefined) {
    doc = updateSheet(doc, firstSheetId, {
      mmPerUnit: o.mmPerUnit,
      scaleSource: o.scaleSource ?? 'manual',
    })
  }
  for (const [x, y, w, h, areaType, name] of o.areas ?? []) {
    doc = createArea(doc, { x, y, w, h }, areaType, name).doc
  }
  for (const [symbolId, x, y, data] of o.points ?? []) {
    doc = createPoint(
      doc,
      { symbolId, sizeCm: null, real: false, data: { deviceType: symbolId, ...data } },
      { x, y },
    ).doc
  }
  const base = compactScene(encodeDoc(doc), files)
  if (!o.standardized) return base
  const cfg = o.standardized === true ? {} : o.standardized
  return applyStandardizedSheetToStoredScene({
    stored: base,
    sheetId: sceneSheets(base.elements, base.files)[0]!.id,
    standardizedUrl: cfg.url ?? '/api/media/file/std-plan.png',
    standardizedMediaId: cfg.mediaId ?? 'std-media-1',
    originalImageUrl: cfg.origUrl ?? imageUrl,
    originalMediaId: cfg.origMediaId ?? mediaId ?? null,
  })!.pointMap
}

// ── Smart-vision JSON & validation builders ────────────────────────────────

const splitRows = (raw: string) =>
  raw
    .trim()
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
const parseNum = (s: string) => {
  const [a, b] = s.split('/')
  return b !== undefined ? Number(a) / Number(b) : Number(a)
}

export const rectNormPoly = (x0: number, y0: number, x1: number, y1: number) => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
]

/** `id | name | areaType | x0 y0 x1 y1` */
export const visionRooms = (raw: string) =>
  splitRows(raw).map((line) => {
    const [id, name, areaType, coords] = line.split('|').map((s) => s.trim())
    const [x0, y0, x1, y1] = coords.split(/\s+/).map(parseNum)
    return { id, name, areaType, poly: rectNormPoly(x0, y0, x1, y1) }
  })

/** `roomId | room | deviceType | x y [| origin [| reason]]` (`-` omits optional field) */
export const visionPlacements = (raw: string) =>
  splitRows(raw).map((line) => {
    const [roomId, room, deviceType, coords, origin, reason] = line.split('|').map((s) => s.trim())
    const [x, y] = coords.split(/\s+/).map(parseNum)
    return {
      ...(roomId && roomId !== '-' ? { roomId } : {}),
      ...(room && room !== '-' ? { room } : {}),
      deviceType,
      x,
      y,
      ...(origin && origin !== '-' ? { origin } : {}),
      ...(reason && reason !== '-' ? { reason } : {}),
    }
  })

export type VisionJsonSpec = {
  rooms: string | unknown[]
  placements: string | unknown[]
  drawingType?: string
  hasExistingAnnotations?: boolean
  scaleEstimate?: Record<string, unknown>
  notes?: string
}

export const visionJson = ({ rooms, placements, ...rest }: VisionJsonSpec) =>
  JSON.stringify({
    ...rest,
    rooms: typeof rooms === 'string' ? visionRooms(rooms) : rooms,
    placements: typeof placements === 'string' ? visionPlacements(placements) : placements,
  })

export const parseVisionPlan = (
  input: string | VisionJsonSpec,
  o: Partial<Parameters<typeof parseAndValidateSmartPointsVisionResult>[1]> = {},
) =>
  parseAndValidateSmartPointsVisionResult(typeof input === 'string' ? input : visionJson(input), {
    sheetX: 0,
    sheetY: 0,
    sheetWidth: 1200,
    sheetHeight: 800,
    includeLighting: true,
    existingAreas: [],
    ...o,
  })

export const makeVisionModel = (id: string, o: Record<string, unknown> = {}) =>
  ({
    ...fill('id name apiModel', id),
    ...fill('tag description', ''),
    ...fill('enabled vision', true),
    provider: 'test',
    channelId: 'dashscope',
    cost: 1,
    baseUrl: 'https://api.example.invalid/v1',
    apiKeyEnv: 'TEST_VISION_KEY',
    isDefault: false,
    reasoning: id.includes('neon'),
    ...o,
  }) as unknown as AiModelConfig & VisionCapableModelEntry

export const visionReply = <M>(text: string, model: M, durationMs = 800) => ({
  text,
  usage: null,
  model,
  durationMs,
})

export const expectedRefund502 = (code: string, kind: 'smart' | 'standardize') => ({
  status: 502,
  body: {
    ok: false,
    code,
    error: `${kind === 'smart' ? 'AI 视觉智能布点' : '规范复刻'}服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）`,
    refunded: true,
    refundedCredits: 2,
  },
})

// ── Mock Payload backend, PNG, async & fetch helpers ───────────────────────

export const makePostReq = (path: string, body?: unknown) =>
  new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: {
      origin: 'http://localhost:3000',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })

export function createBackendEnv(txId = 'tx-lock-1', updatedAt = '2026-12-11T12:00:00.000Z') {
  type LedgerEntry = { user: string; delta: number; reason: string; balanceAfter: number }
  type MutArg = { collection: string; id?: string; data: Record<string, unknown> }
  const init = () => ({
    balance: 20,
    ledger: [] as LedgerEntry[],
    projects: new Map<string, Record<string, unknown>>(),
    mediaSeq: 1,
    currentUser: null as Record<string, unknown> | null,
    projectLockDelayMs: 0,
    projectUpdateCount: 0,
  })
  const s = {
    ...init(),
    reset: () => Object.assign(s, init()),
    makeUser(id = 'user-1', balance = 20): User {
      s.balance = balance
      const ts = '2026-12-11T00:00:00.000Z'
      return {
        id,
        email: `${id}@example.com`,
        name: '测试设计师',
        aiCredits: balance,
        createdAt: ts,
        updatedAt: ts,
      } as unknown as User
    },
    seedProject(
      id: string,
      owner: string,
      pointMap: unknown,
      extra: Partial<{ name: string; status: string; collaborators: unknown[] }> = {},
    ) {
      s.projects.set(id, {
        id,
        name: '测试项目',
        status: 'active',
        owner,
        collaborators: [],
        pointMap,
        ...extra,
      })
    },
    setupProject(
      projectId: string,
      pointMap: unknown,
      o: { userId?: string; balance?: number; name?: string } = {},
    ) {
      const user = s.makeUser(o.userId ?? `u-${projectId}`, o.balance ?? 20)
      s.seedProject(projectId, user.id, pointMap, o.name ? { name: o.name } : {})
      return user
    },
    expectRefunded(balance = 20) {
      expect(s.balance).toBe(balance)
      expect(s.ledger.map((l) => l.delta)).toEqual([-2, 2])
    },
    async runLock<T>(run: (req: { transactionID: string }) => T) {
      if (s.projectLockDelayMs > 0) await new Promise((r) => setTimeout(r, s.projectLockDelayMs))
      return run({ transactionID: txId })
    },
    client: () => ({
      findByID: vi.fn(async ({ collection, id }: { collection: string; id: string }) =>
        collection === 'users'
          ? { id, aiCredits: s.balance }
          : collection === 'projects'
            ? (s.projects.get(String(id)) ?? null)
            : null,
      ),
      create: vi.fn(async ({ collection, data }: MutArg) => {
        if (collection === 'media') {
          const id = `std-media-${s.mediaSeq++}`
          return { id, filename: `${id}.png`, url: `/api/media/file/${id}.png` }
        }
        if (collection !== 'ai-credit-ledger') return { id: 'x' }
        const c = data as { user: string; delta: number; reason: string }
        const next = s.balance + c.delta
        if (next < 0) throw Object.assign(new Error('积分不足'), { status: 402 })
        s.balance = next
        const entry = { ...c, balanceAfter: next }
        s.ledger.push(entry)
        return { id: `ledger-${s.ledger.length}`, ...entry }
      }),
      update: vi.fn(async ({ collection, id, data }: MutArg) => {
        if (collection !== 'projects') return data
        s.projectUpdateCount += 1
        const existing = s.projects.get(String(id))
        if (!existing) throw new Error('Not Found')
        const next = { ...existing, ...data, updatedAt }
        s.projects.set(String(id), next)
        return next
      }),
    }),
  }
  return s
}

export const makePngBuffer = (
  width = 360,
  height = 240,
  o: { drawWall?: boolean; background?: string | { r: number; g: number; b: number } } = {},
) => {
  const img = sharp({
    create: { width, height, channels: 3, background: o.background ?? '#ffffff' },
  })
  if (o.drawWall) {
    img.composite([
      {
        input: {
          create: { width: 30, height: 30, channels: 3, background: { r: 20, g: 20, b: 20 } },
        },
        left: 10,
        top: 10,
      },
    ])
  }
  return img.png().toBuffer()
}

export function deferred<T = void>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

export const delayedAbortableResponse = (
  delayMs: number,
  buildRes: () => Response,
  signal?: AbortSignal | null,
  onAbort?: () => void,
) =>
  new Promise<Response>((resolve, reject) => {
    const timer = setTimeout(() => resolve(buildRes()), delayMs)
    signal?.addEventListener(
      'abort',
      () => {
        onAbort?.()
        clearTimeout(timer)
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
      },
      { once: true },
    )
  })

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

export function stubRouteFetch(
  routes: Record<string, (init?: RequestInit) => Response | Promise<Response>>,
  fallback: () => Response = () => jsonResponse({ ok: true }),
) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    for (const [suffix, handler] of Object.entries(routes)) {
      if (url.endsWith(suffix)) return handler(init)
    }
    return fallback()
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

export const smartVisionDeps = (
  models: Array<AiModelConfig | VisionCapableModelEntry>,
  o: {
    png?: Buffer
    sourceWidth?: number
    sourceHeight?: number
    reply?: string
    loadImage?: (arg: {
      sheet: { imageUrl: string }
    }) => Promise<{ buffer: Buffer; sourceWidth: number; sourceHeight: number }>
    encodeImage?: (buf: Buffer) => Promise<string>
    callVisionFn?: unknown
  } = {},
) => {
  const [w, h] = [o.sourceWidth ?? 360, o.sourceHeight ?? 240]
  return {
    getModels: async () => models as never,
    loadImage:
      o.loadImage ??
      (async () => ({
        buffer: o.png ?? (await makePngBuffer(w, h)),
        sourceWidth: w,
        sourceHeight: h,
      })),
    encodeImage: o.encodeImage ?? (async () => 'data:image/png;base64,AA=='),
    ...(o.callVisionFn
      ? { callVisionFn: o.callVisionFn as never }
      : o.reply !== undefined
        ? { callVisionFn: vi.fn(async () => visionReply(o.reply!, models[0]!, 600)) as never }
        : {}),
  }
}

// ── DOM / React UI harness & PointMap component props builders ─────────────

export const mockTheme = () => ({ resolvedTheme: 'light', theme: 'light', setTheme: vi.fn() })
export const mockWorkspaceChrome = () => ({
  sidebarCollapsed: false,
  setSidebarCollapsed: vi.fn(),
  activeRightPanel: 'none',
})
export const mockSyncQuoteOk = (quoteId = 'q1', total = 1000) => ({
  ok: true as const,
  quoteId,
  pending: 0,
  total,
  scope: 'all' as const,
})
export const toastWith = (substr: string) =>
  expect.objectContaining({ body: expect.stringContaining(substr) })

export function createDomHarness() {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  let container!: HTMLDivElement
  let root!: Root
  const runAct = (fn: () => void) =>
    act(async () => {
      fn()
      await Promise.resolve()
      await Promise.resolve()
    })
  const slotSel = (name: string) => `[data-slot="point-map-${name}"]`
  return {
    get container() {
      return container
    },
    setup() {
      if (!globalThis.ResizeObserver) {
        globalThis.ResizeObserver = class {
          observe = noop
          unobserve = noop
          disconnect = noop
        }
      }
      container = document.createElement('div')
      document.body.append(container)
      root = createRoot(container)
    },
    async teardown() {
      await act(async () => root.unmount())
      container.remove()
    },
    mount: (ui: ReactElement) => runAct(() => root.render(ui)),
    async remount(ui: ReactElement) {
      await act(async () => root.unmount())
      root = createRoot(container)
      await runAct(() => root.render(ui))
    },
    click: (el: Element) =>
      runAct(() => {
        el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
        el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      }),
    keydown: (key: string, init: KeyboardEventInit = {}) =>
      runAct(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }))
      }),
    q: <T extends Element = Element>(sel: string) => container.querySelector<T>(sel),
    qBody: <T extends Element = Element>(sel: string) => document.body.querySelector<T>(sel),
    slot: <T extends Element = HTMLButtonElement>(name: string) =>
      container.querySelector<T>(slotSel(name)),
    bodySlot: <T extends Element = HTMLButtonElement>(name: string) =>
      document.body.querySelector<T>(slotSel(name)),
    openSlot: <T extends Element = HTMLButtonElement>(name: string) =>
      document.body.querySelector<T>(`dialog[open] ${slotSel(name)}`),
    findButton: (rootEl: Element | null, name: string) =>
      Array.from(rootEl?.querySelectorAll('button') ?? []).find(
        (b) => b.getAttribute('aria-label')?.includes(name) || b.textContent?.includes(name),
      ) ?? null,
  }
}

export const pointMapEditorProps = (
  initialScene: StoredScene,
  o: Partial<ComponentProps<typeof PointMapEditor>> = {},
): ComponentProps<typeof PointMapEditor> =>
  ({
    ...fill('warnings products quotes', []),
    ...fill('needsSave readOnly', false),
    projectId: 'proj-1',
    projectName: '湖山赋',
    platform: null,
    initialScene,
    serverRevision: 'rev-1',
    initialDefaults: {},
    plugins: { smartSelect: false, dwg: false, roomInsights: false, proposal: true },
    ...o,
  }) as ComponentProps<typeof PointMapEditor>

export const makeCanvasPaneProps = (
  o: Partial<ComponentProps<typeof PointMapCanvasPane>> = {},
): ComponentProps<typeof PointMapCanvasPane> =>
  ({
    ...fill(
      'setViewport onSize setSelection setCtxMenu switchSheetBackdrop commit placePoint createAreaBox onCalibrateLine startCalibrate onContextMenu onDrop setArmed setTool openStandardizeConfirm setStandardizeBannerSheet updatePointType duplicate removeIds updateArea addAreaAt fitSheet setFiles setDraft showToast setNotices',
      noop,
    ),
    ...fill(
      'armed standardizeBannerSheet activeSheet activeBackdrop ctxMenu draft serverUpdatedAt',
      null,
    ),
    ...fill('readOnly dwgEnabled aiCopilot', false),
    ...fill('isOriginalReferenceView mounted ready', true),
    ...fill('files defaults', {}),
    doc: { objects: [] },
    view: defaultBoardView(),
    viewport: { zoom: 1, scrollX: 0, scrollY: 0 },
    tool: 'select',
    selection: new Set(),
    hidden: new Set(),
    resolvedTheme: 'light',
    activeSheetId: 'sheet-1',
    productImage: () => null,
    armedLabel: '',
    standardizeCost: 2,
    projectId: 'p1',
    notices: [],
    missingSheets: 0,
    snap: EMPTY_SNAP,
    ...o,
  }) as ComponentProps<typeof PointMapCanvasPane>

export const makeDialogsProps = (
  o: Partial<ComponentProps<typeof PointMapDialogs>> = {},
): ComponentProps<typeof PointMapDialogs> =>
  ({
    ...fill(
      'setRenaming renameSheet setConfirmDelete deleteSheet setCalib applyCalibration setQuotePickerOpen setAutoGenOpen setAutoGenScope setAutoGenIncludeLighting setAutoGenAnnotationMode setStandardizeConfirmSheetId setAiStyleOpen',
      noop,
    ),
    ...fill('syncQuote runAutoGeneratePoints runStandardize', asyncNoop),
    ...fill(
      'renaming confirmDelete calib activeQuote activeSheet smartGenStage smartGenError standardizeError aiStyleSource',
      null,
    ),
    ...fill(
      'quotePickerOpen syncingQuote autoGenOpen smartGenerating standardizing standardizeAuthExpired aiStyleOpen aiCopilot',
      false,
    ),
    ...fill('activeSheetId standardizeConfirmSheetId', 'sheet-1'),
    ...fill('smartPointsCost standardizeCost', 2),
    projectId: 'p1',
    snap: EMPTY_SNAP,
    scope: 'all',
    quotes: [],
    autoGenScope: 'current',
    autoGenIncludeLighting: true,
    autoGenAnnotationMode: 'preserve_and_supplement' as SmartPointAnnotationMode,
    ...o,
  }) as ComponentProps<typeof PointMapDialogs>

export const makeStandardizeOkPayload = (sheetId: string, o: Record<string, unknown> = {}) => ({
  ok: true,
  charged: 2,
  balanceAfter: 18,
  model: 'gpt-image-2.5-flare',
  durationMs: 1100,
  sheetId,
  fileId: 'sheet-1',
  ...fill('mediaId standardizedMediaId', 'std-media-1'),
  ...fill('url standardizedImageUrl', '/api/media/file/std-floor.png'),
  width: 2400,
  height: 1600,
  originalImageUrl: '/sample-floor.png',
  originalMediaId: 'm1',
  activeBackdrop: 'standardized',
  revision: 'rev-std-2',
  savedAt: '2026-12-07T16:40:00.000Z',
  ...o,
})

export const makeSmartGenOkPayload = (pointMap: StoredScene, o: Record<string, unknown> = {}) => ({
  ok: true,
  charged: 2,
  balanceAfter: 196,
  modelId: 'gemini-4-neon',
  durationMs: 1200,
  addedPoints: 3,
  ...fill('removedPoints addedAreas roomsCount', 2),
  preservedExistingAreas: false,
  pointMap,
  revision: 'rev-smart-3',
  savedAt: '2026-12-11T12:00:00.000Z',
  notes: null,
  ...o,
})
