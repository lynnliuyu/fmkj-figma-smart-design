import { act, type ComponentProps, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { expect, vi } from 'vitest'

import type { PointMapCanvasPane } from '@/app/(frontend)/(workspace)/projects/[id]/point-map/editor-canvas-pane'
import type { PointMapDialogs } from '@/app/(frontend)/(workspace)/projects/[id]/point-map/editor-dialogs'
import type { SidebarPlugin } from '@/components/app-sidebar'
import type { AiChannelRow } from '@/lib/ai-channels'
import type { CatalogProduct } from '@/lib/cached-data'
import type { DesktopReleaseManifest } from '@/lib/desktop-release-shared'
import type { ProjectDocsData } from '@/lib/project-docs'
import type { ManagedScene } from '@/lib/scenes'
import type { ToolContext } from '@/plugins/ai-copilot/tools/context'

type Rec = Record<string, unknown>
type Tokens = string | readonly string[]
const toList = (v?: Tokens) => (!v ? [] : typeof v === 'string' ? v.split('|') : v)
const noop = () => {}
const SCALARS: Rec = { null: null, true: true, false: false }
const scalar = (v: string): unknown => {
  if (v in SCALARS) return SCALARS[v]
  if (v === '[]' || v === '{}') return JSON.parse(v)
  return v.startsWith('#') ? Number(v.slice(1)) : v
}

export const kv = (spec: string, extra?: Rec): Rec => {
  const out: Rec = {}
  for (const s of spec.split('|')) {
    const i = s.indexOf('=')
    out[s.slice(0, i)] = scalar(s.slice(i + 1))
  }
  return extra ? Object.assign(out, extra) : out
}

export const table = (cols: string, raw: string, extra?: Rec): Rec[] => {
  const ks = cols.split(' ')
  return raw
    .trim()
    .split('\n')
    .map((l) => {
      const out: Rec = { ...extra }
      l.trim()
        .split('|')
        .forEach((v, i) => (out[ks[i]!] = scalar(v)))
      return out
    })
}

export const mapKeys = <T>(keys: string, make: () => T) =>
  Object.fromEntries(keys.split(' ').map((k) => [k, make()]))
export const fnProps = (keys: string) => mapKeys(keys, () => vi.fn())
export const asyncOkProps = (keys: string) =>
  mapKeys(keys, () => vi.fn().mockResolvedValue({ ok: true }))
export const flushMicrotasks = (n = 2) =>
  act(async () => {
    for (let i = 0; i < n; i++) await Promise.resolve()
  })

export function expectTexts(text: string | null | undefined, includes: Tokens, excludes?: Tokens) {
  const s = text ?? ''
  for (const t of toList(includes)) expect(s, t).toContain(t)
  for (const t of toList(excludes)) expect(s, t).not.toContain(t)
}

export function expectAttrs(el: Element | null | undefined, attrs: Record<string, string | null>) {
  expect(el).not.toBeNull()
  for (const [k, v] of Object.entries(attrs)) expect(el!.getAttribute(k), k).toBe(v)
}

export function createDomHarness(tag: 'div' | 'section' = 'div') {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const el = document.createElement(tag)
  document.body.append(el)
  let root: Root = createRoot(el)
  const q = <T extends Element = HTMLElement>(s: string) => el.querySelector<T>(s)
  const qa = <T extends Element = HTMLElement>(s: string) => [...el.querySelectorAll<T>(s)]
  const slot = <T extends Element = HTMLElement>(name: string) => q<T>(`[data-slot="${name}"]`)
  const byText = <T extends Element = HTMLElement>(s: string, t: string, p: ParentNode = el) =>
    [...p.querySelectorAll<T>(s)].find((n) => n.textContent?.includes(t)) ?? null
  const need = (t: string | Element) => {
    const n = typeof t === 'string' ? q(t) : t
    expect(n, typeof t === 'string' ? t : 'element').not.toBeNull()
    return n as HTMLElement
  }
  const setVal = (i: HTMLInputElement, value: string, ch: boolean) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(i, value)
    i.dispatchEvent(new Event('input', { bubbles: true }))
    if (ch) i.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const sendKey = (t: EventTarget, key: string, o?: KeyboardEventInit) =>
    void t.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...o }))
  const asyncAct = (fn: () => void, flush = 0) =>
    act(async () => {
      fn()
      for (let i = 0; i < flush; i++) await Promise.resolve()
    })
  const click = (t: string | Element) => act(() => need(t).click())
  const render = (n: ReactNode) => act(() => root.render(n))
  const renderAsync = (n: ReactNode) => asyncAct(() => root.render(n))
  return {
    el,
    q,
    qa,
    slot,
    byText,
    render,
    renderAsync,
    click,
    remount: (n?: ReactNode) => (
      act(() => root.unmount()),
      (root = createRoot(el)),
      n !== undefined ? render(n) : undefined
    ),
    remountAsync: async (n?: ReactNode) => {
      await asyncAct(() => root.unmount())
      root = createRoot(el)
      if (n !== undefined) await renderAsync(n)
    },
    unmount: () => (act(() => root.unmount()), el.remove()),
    unmountAsync: async () => (await asyncAct(() => root.unmount()), el.remove()),
    clicks: (sels: Tokens) => toList(sels).forEach(click),
    clickAsync: (t: string | Element, flush = 0) => asyncAct(() => need(t).click(), flush),
    key: (t: EventTarget, k: string, o?: KeyboardEventInit) => act(() => sendKey(t, k, o)),
    keys: (t: EventTarget | (() => EventTarget), ks: string) =>
      ks.split('|').forEach((k) => act(() => sendKey(typeof t === 'function' ? t() : t, k))),
    keyAsync: (t: EventTarget, k: string, o?: KeyboardEventInit) =>
      asyncAct(() => sendKey(t, k, o)),
    setInput: (i: HTMLInputElement, v: string, ch = false) => act(() => setVal(i, v, ch)),
    setInputAsync: (i: HTMLInputElement, v: string, ch = false) => asyncAct(() => setVal(i, v, ch)),
    expectPresent: (sels: Tokens) => toList(sels).forEach((s) => expect(q(s), s).not.toBeNull()),
    expectAbsent: (sels: Tokens) => toList(sels).forEach((s) => expect(q(s), s).toBeNull()),
  }
}

export function stubBrowserApis(flags = '', canvas?: 'webgl' | null) {
  const has = (k: string) => flags.includes(k)
  if (canvas !== undefined) {
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    if (canvas === 'webgl')
      spy.mockImplementation(
        vi.fn(() => ({ getExtension: () => ({ loseContext: noop }) })) as never,
      )
    else spy.mockReturnValue(null)
  }
  if (has('animate'))
    vi.spyOn(Element.prototype, 'animate').mockReturnValue({
      ...mapKeys('cancel finish pause play', () => noop),
      finished: Promise.resolve(),
    } as unknown as Animation)
  if (has('scrollTo')) vi.spyOn(window, 'scrollTo').mockImplementation(noop)
  if (has('resizeObserver'))
    globalThis.ResizeObserver ??= class {
      observe = noop
      unobserve = noop
      disconnect = noop
    } as never
  if (has('scrollIntoView')) Element.prototype.scrollIntoView ??= noop
}

export const stubReducedMotion = () =>
  vi.spyOn(window, 'matchMedia').mockReturnValue({
    matches: true,
    ...mapKeys('addEventListener removeEventListener addListener removeListener', () => noop),
  } as unknown as MediaQueryList)

export function installTwin3dFetchStub() {
  const dom = (window as any).happyDOM
  const prev = dom.settings.fetch.interceptor
  dom.settings.fetch.interceptor = {
    async beforeAsyncRequest({ request, window: win }: { request: Request; window: any }) {
      if (new URL(request.url).pathname === '/twin-3d/index.html')
        return new win.Response('<!doctype html><html lang="zh-CN"></html>')
    },
  }
  return () => {
    dom.settings.fetch.interceptor = prev
  }
}

export const UNRELEASED_DESKTOP_MANIFEST = kv(
  'app=fanmeng-space|windows=null|mac=null',
) as unknown as DesktopReleaseManifest

export function makeReleasedDesktopManifest(v = '1.2.3'): DesktopReleaseManifest {
  const rel = (rows: string) => ({
    version: v,
    releaseDate: '2026-12-01T00:00:00.000Z',
    assets: table('file size arch format', rows).map((a) => ({
      ...a,
      url: `/downloads/desktop/${a.file}`,
      size: Number(a.size) * 1048576,
    })),
  })
  return {
    app: 'fanmeng-space',
    windows: rel(`fanmeng-space-setup-${v}.exe|#98|x64|exe`) as any,
    mac: rel(
      `fanmeng-space-${v}-arm64.dmg|#112|arm64|dmg\nfanmeng-space-${v}-x64.dmg|#118|x64|dmg`,
    ) as any,
  }
}

export const makeSidebarPlugins = (
  entries: ReadonlyArray<Partial<SidebarPlugin> & { id: string; name: string }>,
): SidebarPlugin[] =>
  entries.map(
    (p) =>
      kv('description=|status=ready|where=', {
        enabled: (p.status ?? 'ready') === 'ready',
        ...p,
        provides: [...(p.provides ?? [])],
      }) as unknown as SidebarPlugin,
  )

export function createMemoryPayload(seed: Record<string, Rec>) {
  const db = new Map(Object.entries(seed).map(([id, doc]) => [id, structuredClone(doc)]))
  return {
    db,
    payload: {
      async findByID({ id }: { id: string }) {
        const doc = db.get(String(id))
        if (!doc) throw new Error('not found')
        return structuredClone(doc)
      },
      async update({ id, data }: { id: string; data: Rec }) {
        const next = Object.assign(structuredClone(db.get(String(id))!), structuredClone(data))
        db.set(String(id), next)
        return structuredClone(next)
      },
    },
  }
}

export const mockWrite = <T>(result: T) =>
  vi.fn(async (_args: { data: Record<string, any> }) => result)

export const createStubPayload = (overrides: Rec = {}) => ({
  findByID: vi.fn(async () => null as any),
  create: mockWrite({ id: 'p-new', name: '新项目' } as any),
  update: mockWrite({ id: 'p-1', name: '新项目' } as any),
  find: vi.fn(async () => ({ docs: [] as any[] })),
  count: vi.fn(async () => ({ totalDocs: 0 })),
  ...overrides,
})

export const makeCatalogProduct = (over: Partial<CatalogProduct> = {}): CatalogProduct =>
  kv(
    'id=prod-1|name=智能开关（双键）|shortName=双键开关|sku=SW-2|price=#199|unit=只|stock=null|description=null|status=active|deviceType=switch-2|tags=[]|updatedAt=2026-01-01|brand=null|category=null',
    { platforms: ['米家'], image: kv('id=m-1|url=/img/sw.jpg|alt=switch'), ...over },
  ) as unknown as CatalogProduct

export const makeNeedProduct = (over: Rec = {}): Rec =>
  kv(
    'id=p-1|name=米家双键开关|sku=MJ-SW-2|status=active|deviceType=switch-2|price=#99|stock=#100|marketPrice=null|priceSource=null',
    {
      brand: kv('id=b-1|name=小米'),
      platforms: ['米家'],
      image: kv('id=m-1|filename=switch.png'),
      ...over,
    },
  )

export const makeQuoteItem = (over: Rec = {}) =>
  kv(
    'id=row-1|product=prod-1|deviceType=switch-2|image=m-1|name=双键开关|shortName=双键|sku=SW-2|unit=只|price=#199|quantity=#1',
    over,
  )

export const makeQuote = (over: Rec = {}) =>
  kv(
    'id=q-1|title=全屋智能方案|status=draft|total=#0|discount=#0|notes=null|fees=[]|items=[]',
    over,
  )

export const makeChannelInput = (key = 'c1', over: Rec = {}) =>
  kv(
    `key=${key}|label=${key.toUpperCase()}|baseUrl=https://api.example.com/v1|apiKey=sk-abcdefgh`,
    over,
  )

export const makeUserChannelsDoc = (channels: AiChannelRow[] = []) => ({
  id: 'u1',
  name: '用户一',
  companyProfile: { name: '抬头一', aiChannels: channels },
})

export const makeToolContext = (over: Rec = {}): ToolContext =>
  kv('projectId=proj1|project=null|mutated=false', {
    user: { id: 'u1' } as never,
    ...over,
  }) as unknown as ToolContext

export const makeDeckPoint = (row: string, over: Rec = {}) => {
  const [id, deviceType, code, cxS, cyS, areaId] = row.split(' ')
  const [cx, cy] = [Number(cxS), Number(cyS)]
  return kv(
    `productId=null|sheetId=s1|angle=#0|source=pending|id=${id}|deviceType=${deviceType}|code=${code}|cx=#${cx}|cy=#${cy}|rx=#${cx / 1000}|ry=#${cy / 700}|areaId=${areaId}`,
    over,
  )
}

export const DEFAULT_DECK_POINTS =
  'p1 switch-2 K01 100 100 a1|p2 downlight L01 150 120 a1|p3 downlight L02 180 120 a1|p4 motion-sensor S01 600 150 a2|p5 switch-2 K02 620 180 a2'
    .split('|')
    .map((r) => makeDeckPoint(r))

export function makeProjectDocs(over: Rec = {}): ProjectDocsData {
  const room = (areaId: string, name: string, areaType: string, scenes: string[]) => {
    const points = DEFAULT_DECK_POINTS.filter((p) => p.areaId === areaId)
    const lines = points.map((p) =>
      kv(
        `product=null|count=#1|unitPrice=#0|subtotal=#0|deviceType=${p.deviceType}|typeName=${p.deviceType}`,
        { codes: [p.code] },
      ),
    )
    return kv(
      `devices=[]|met=[]|missing=[]|warnings=[]|score=#100|floorName=一层|subtotal=#0|areaId=${areaId}|name=${name}|areaType=${areaType}|typeLabel=${name}|displayName=${name}|total=#${points.length}`,
      { areaIds: [areaId], scenes, sheets: ['一层平面'], points, lines },
    )
  }
  return kv(
    'sceneLibrary=[]|sceneSource=builtin|roomKey={}|analysis={}|products=[]|categories=[]|total=#0|pending=#5|quote=null|quotes=[]|contract=null|projectList=[]|scope=all|finalQuoteId=null|finalQuoteSource=latest|proposalTemplate=null',
    {
      project: kv(
        'id=p|name=证据项目|community=某小区|address=1-101|customerName=张三|platform=米家',
      ),
      owner: kv('name=李顾问|phone=13900000000'),
      company: kv('name=证据公司|phone=400-000-0000|address=公司地址|qrCaption=扫码'),
      sheets: [
        kv(
          'id=s1|elementId=e1|index=#0|name=一层平面|x=#0|y=#0|width=#1000|height=#700|fileId=floor|url=/sample-floor.png|missing=false',
        ),
      ],
      areas: table(
        'id name areaType x width',
        'a1|客厅|living|#0|#500\na2|主卧|bedroom|#500|#400',
        kv('sheetId=s1|y=#0|height=#350|poly=null'),
      ),
      points: DEFAULT_DECK_POINTS,
      rooms: [
        room('a1', '客厅', 'living', ['回家模式：开灯并拉开窗帘', '观影模式：只留灯带']),
        room('a2', '主卧', 'bedroom', ['睡眠模式：关闭主灯']),
      ],
      floors: [
        kv('sheetId=s1|floorName=一层|sheetName=一层平面|roomCount=#2|pointCount=#5|subtotal=#0'),
      ],
      productById: new Map(),
      ...over,
    },
  ) as unknown as ProjectDocsData
}

export const makeManagedScene = (over: Partial<ManagedScene> = {}): ManagedScene =>
  kv(
    'id=sc-1|name=回家|summary=开灯并拉开窗帘|headline=null|subtitle=null|tagline=null|image=null|scope=room|chapter=arrive|anyDevices=[]',
    {
      steps: ['门锁解锁', '玄关灯亮起'],
      roomTypes: ['living'],
      requiredDevices: ['switch-2'],
      ...over,
    },
  ) as unknown as ManagedScene

export const makePointMapCanvasProps = (
  over: Partial<ComponentProps<typeof PointMapCanvasPane>> = {},
) =>
  kv(
    'armed=null|activeSheetId=null|standardizeBannerSheet=null|activeSheet=null|activeBackdrop=null|ctxMenu=null|draft=null|serverUpdatedAt=null|readOnly=false|dwgEnabled=false|aiCopilot=false|mounted=true|ready=true|files={}|view={}|defaults={}|tool=select|resolvedTheme=light|armedLabel=|standardizeCost=#2|projectId=p-1|notices=[]|missingSheets=#0',
    {
      ...fnProps(
        'setViewport onSize setSelection setCtxMenu commit placePoint createAreaBox onCalibrateLine startCalibrate onContextMenu onDrop setArmed setTool openStandardizeConfirm setStandardizeBannerSheet updatePointType duplicate removeIds updateArea addAreaAt fitSheet setFiles setDraft showToast setNotices',
      ),
      selection: new Set<string>(),
      hidden: new Set<string>(),
      doc: { objects: [], groups: [] },
      viewport: { zoom: 1, scrollX: 0, scrollY: 0 },
      productImage: () => null,
      snap: { sheets: [], areas: [], points: [] },
      ...over,
    },
  ) as unknown as ComponentProps<typeof PointMapCanvasPane>

export const makePointMapDialogProps = (
  over: Partial<ComponentProps<typeof PointMapDialogs>> = {},
) =>
  kv(
    'renaming=null|confirmDelete=null|calib=null|activeQuote=null|smartGenStage=null|smartGenError=null|standardizeError=null|aiStyleSource=null|quotePickerOpen=false|syncingQuote=false|smartGenerating=false|standardizing=false|aiStyleOpen=false|aiCopilot=false|projectId=p-1|scope=all|quotes=[]|autoGenOpen=true|autoGenScope=current|autoGenIncludeLighting=true|autoGenAnnotationMode=preserve_and_supplement|activeSheetId=sh-1|smartPointsCost=#2|standardizeConfirmSheetId=sh-1|standardizeCost=#2',
    {
      ...fnProps(
        'setRenaming renameSheet setConfirmDelete deleteSheet setCalib applyCalibration setQuotePickerOpen setAutoGenOpen setAutoGenScope setAutoGenIncludeLighting setAutoGenAnnotationMode setStandardizeConfirmSheetId setAiStyleOpen',
      ),
      ...mapKeys('syncQuote runAutoGeneratePoints runStandardize', () => vi.fn(async () => {})),
      activeSheet: { sheetId: 'sh-1', name: '一层' },
      snap: { sheets: [{ sheetId: 'sh-1', name: '一层' }], areas: [], points: [] },
      ...over,
    },
  ) as unknown as ComponentProps<typeof PointMapDialogs>
