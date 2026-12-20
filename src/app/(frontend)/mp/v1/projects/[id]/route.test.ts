import { readdirSync, readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { Script } from 'node:vm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  mpUser: { id: 'u-owner', name: '负责人', email: 'owner@eevee.test' } as Record<
    string,
    unknown
  > | null,
  docs: null as Record<string, unknown> | null,
  findByID: vi.fn(),
  find: vi.fn(),
  update: vi.fn(),
  pluginFlags: { proposal: true, 'after-sales': false },
}))

vi.mock('@/lib/mp/auth', () => ({
  getMpUser: vi.fn(async () => mockState.mpUser),
}))

vi.mock('@/lib/project-docs', () => ({
  loadProjectDocs: vi.fn(async () => mockState.docs),
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    findByID: mockState.findByID,
    find: mockState.find,
    update: mockState.update,
  })),
}))

vi.mock('@/lib/project-lock', () => ({
  withProjectLock: vi.fn(
    async (_payload: unknown, _id: string, fn: (req: unknown) => Promise<unknown>) =>
      fn({ transactionID: 'tx-1' }),
  ),
}))

vi.mock('@/plugins/state', () => ({
  getPluginFlags: vi.fn(async () => mockState.pluginFlags),
}))

vi.mock('@/lib/mp/templates', () => ({
  presentProjectTemplates: vi.fn(async () => ({
    current: {
      slug: 'modern-clean',
      label: '素白极简',
      thumb: '/templates/modern-clean.png',
      audience: '现代极简业主',
    },
    chosen: true,
    options: [{ slug: 'modern-clean' }],
  })),
}))

import { GET } from './route'
import { POST as POST_SHARE } from './share/route'

const SAMPLE_SHELL = {
  version: 1,
  units: 'mm',
  boundsMm: { width: 10000, height: 8000 },
  wallHeightMm: 2800,
  walls: [
    {
      id: 'w1',
      start: [0, 0],
      end: [6000, 0],
      thicknessMm: 200,
      type: 'exterior',
    },
  ],
  openings: [],
  rooms: [
    {
      id: 'r1',
      name: '客厅',
      type: 'living',
      polygon: [
        [0, 0],
        [6000, 0],
        [6000, 4000],
        [0, 4000],
      ],
    },
  ],
}

function makeProjectDocs() {
  return {
    project: {
      id: 'p-1',
      name: '静安府 120㎡',
      owner: 'u-owner',
      customerName: '林先生',
      customerPhone: '13800138000',
      community: '静安府',
      address: '3 栋 1201',
      platform: 'Aqara',
      budget: 35000,
      status: 'active',
      updatedAt: '2026-12-14T10:00:00.000Z',
    },
    owner: { id: 'u-owner', name: '负责人', phone: '13900000000' },
    sheets: [
      { id: 's-1', name: '一层平面图', url: '/api/media/file/floor-1.png', index: 0 },
      { id: 's-2', name: '二层平面图', url: '/api/media/file/floor-2.png', index: 1 },
    ],
    points: [
      { id: 'pt-1', sheetId: 's-1' },
      { id: 'pt-2', sheetId: 's-1' },
      { id: 'pt-3', sheetId: 's-2' },
    ],
    rooms: [{ areaId: 'a-1' }, { areaId: 'a-2' }],
    total: 12800,
    pending: 0,
    categories: [],
    floors: [],
    quotes: [
      { id: 'q-pending', title: '初版待报价', total: 0, status: 'draft', scope: 'all' },
      { id: 'q-gift', title: '0 元赠品单', total: 0, status: 'sent', scope: 'all' },
      { id: 'q-empty', title: '空白草稿', total: 0, status: 'draft', scope: 'all' },
      { id: 'q-priced', title: '正式报价单', total: 28600, status: 'accepted', scope: 'all' },
    ],
    quote: null,
    contract: null,
    proposalTemplate: 'modern-clean',
  }
}

describe('MP 项目详情与安全业主分享 API（Issue #638）', () => {
  beforeEach(() => {
    mockState.mpUser = { id: 'u-owner', name: '负责人', email: 'owner@eevee.test' }
    mockState.docs = makeProjectDocs()
    mockState.findByID.mockReset()
    mockState.find.mockReset()
    mockState.update.mockReset()
  })

  it('GET 返回只读 preview 与脱敏 share，严禁泄露 passwordHash / sharePasswordHash，且区分待定价与 ¥0.00', async () => {
    const secretHash = 'a1b2c3d4e5f60718293a4b5c6d7e8f901234567890abcdef1234567890abcdef'
    mockState.findByID.mockResolvedValue({
      id: 'p-1',
      owner: 'u-owner',
      collaborators: [],
      shareConfig: {
        enabled: true,
        token: 'owner-share-token-2026',
        role: 'read',
        expiresAt: null,
        passwordHash: secretHash,
        sharePasswordHash: secretHash,
      },
      twin3d: {
        version: 2,
        defaultSheetId: 's-1',
        sheets: { 's-1': SAMPLE_SHELL },
      },
    })
    mockState.find.mockResolvedValue({
      docs: [
        {
          id: 'q-pending',
          status: 'draft',
          total: 0,
          items: [{ name: '智能开关', price: 0, pricePending: true, quantity: 6 }],
          fees: [],
          discount: 0,
        },
        {
          id: 'q-gift',
          status: 'sent',
          total: 0,
          items: [
            { product: 'prod-1', name: '赠品网关', price: 0, pricePending: false, quantity: 1 },
          ],
          fees: [],
          discount: 0,
        },
        {
          id: 'q-empty',
          status: 'draft',
          total: 0,
          items: [],
          fees: [],
          discount: 0,
        },
        {
          id: 'q-priced',
          status: 'accepted',
          total: 28600,
          items: [
            { product: 'prod-2', name: '窗帘电机', price: 680, pricePending: false, quantity: 4 },
          ],
          fees: [],
          discount: 0,
        },
      ],
    })

    const res = await GET(new Request('http://localhost/mp/v1/projects/p-1'), {
      params: Promise.resolve({ id: 'p-1' }),
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toContain('no-store')

    const rawText = await res.text()
    expect(rawText).not.toContain('passwordHash')
    expect(rawText).not.toContain('sharePasswordHash')
    expect(rawText).not.toContain(secretHash)

    const body = JSON.parse(rawText) as {
      ok: boolean
      data: {
        preview: {
          hasTwin3d: boolean
          twin3dFloorCount: number
          sheets: Array<{ id: string; pointCount: number; hasTwin3d: boolean }>
        }
        share: {
          enabled: boolean
          token: string | null
          path: string | null
          hasPassword: boolean
          expiresAt: string | null
          canManage: boolean
        }
        quotes: Array<{
          id: string
          totalDisplay: string
          allPending: boolean
          emptyDraft: boolean
        }>
      }
    }
    expect(body.ok).toBe(true)
    expect(body.data.preview).toMatchObject({
      hasTwin3d: true,
      twin3dFloorCount: 1,
    })
    expect(body.data.preview.sheets).toEqual([
      expect.objectContaining({ id: 's-1', pointCount: 2, hasTwin3d: true }),
      expect.objectContaining({ id: 's-2', pointCount: 1, hasTwin3d: false }),
    ])
    expect(body.data.share).toEqual({
      enabled: true,
      token: 'owner-share-token-2026',
      path: '/share/owner-share-token-2026',
      hasPassword: true,
      expiresAt: null,
      expired: false,
      canManage: true,
    })

    const quoteMap = new Map(body.data.quotes.map((q) => [q.id, q]))
    expect(quoteMap.get('q-pending')?.totalDisplay).toBe('待定价')
    expect(quoteMap.get('q-pending')?.allPending).toBe(true)
    expect(quoteMap.get('q-gift')?.totalDisplay).toBe('¥0.00')
    expect(quoteMap.get('q-gift')?.allPending).toBe(false)
    expect(quoteMap.get('q-empty')?.totalDisplay).toBe('—')
    expect(quoteMap.get('q-priced')?.totalDisplay).toBe('¥28,600.00')
  })

  it('GET 当分享关闭时隐藏 token 与 path', async () => {
    mockState.findByID.mockResolvedValue({
      id: 'p-1',
      owner: 'u-owner',
      collaborators: [],
      shareConfig: {
        enabled: false,
        token: 'hidden-disabled-token-1234',
        role: 'read',
        passwordHash: 'secret-should-never-leak',
      },
      twin3d: null,
    })
    mockState.find.mockResolvedValue({ docs: [] })

    const res = await GET(new Request('http://localhost/mp/v1/projects/p-1'), {
      params: Promise.resolve({ id: 'p-1' }),
    })
    const raw = await res.text()
    expect(raw).not.toContain('hidden-disabled-token-1234')
    expect(raw).not.toContain('secret-should-never-leak')
    const body = JSON.parse(raw)
    expect(body.data.share).toMatchObject({
      enabled: false,
      token: null,
      path: null,
      hasPassword: true,
    })
    expect(body.data.preview.hasTwin3d).toBe(false)
  })

  it('POST /share 对不存在的项目返回 404，对非项目负责人返回 403 且禁止写入', async () => {
    mockState.findByID.mockResolvedValueOnce(null)
    const missing = await POST_SHARE(
      new Request('http://localhost/mp/v1/projects/p-404/share', { method: 'POST' }),
      {
        params: Promise.resolve({ id: 'p-404' }),
      },
    )
    expect(missing.status).toBe(404)
    expect(mockState.update).not.toHaveBeenCalled()

    mockState.mpUser = { id: 'u-other', name: '协作者' }
    mockState.findByID.mockResolvedValueOnce({
      id: 'p-1',
      owner: 'u-owner',
      collaborators: [{ user: 'u-other', role: 'edit' }],
      shareConfig: null,
    })
    const forbidden = await POST_SHARE(
      new Request('http://localhost/mp/v1/projects/p-1/share', { method: 'POST' }),
      {
        params: Promise.resolve({ id: 'p-1' }),
      },
    )
    expect(forbidden.status).toBe(403)
    expect(mockState.update).not.toHaveBeenCalled()
  })

  it('POST /share 首次生成并落库，已开启时幂等复用且零口令哈希泄露', async () => {
    mockState.findByID.mockResolvedValueOnce({
      id: 'p-1',
      owner: 'u-owner',
      collaborators: [],
      shareConfig: null,
    })
    mockState.update.mockResolvedValueOnce({ id: 'p-1' })

    const created = await POST_SHARE(
      new Request('http://localhost/mp/v1/projects/p-1/share', { method: 'POST' }),
      {
        params: Promise.resolve({ id: 'p-1' }),
      },
    )
    expect(created.status).toBe(200)
    expect(mockState.update).toHaveBeenCalledTimes(1)
    const createdBody = await created.json()
    expect(createdBody.data.share.enabled).toBe(true)
    expect(createdBody.data.share.token.length).toBeGreaterThanOrEqual(12)
    expect(createdBody.data.share.path).toBe(`/share/${createdBody.data.share.token}`)
    expect(createdBody.data.share.hasPassword).toBe(false)

    // 已开启时幂等复用，不重复写库，且绝不泄露 passwordHash
    mockState.update.mockClear()
    const pwHash = 'deadbeefcafebabe00112233445566778899aabbccddeeff0011223344556677'
    mockState.findByID.mockResolvedValueOnce({
      id: 'p-1',
      owner: 'u-owner',
      collaborators: [],
      shareConfig: {
        enabled: true,
        token: 'stable-owner-token-9999',
        role: 'read',
        expiresAt: null,
        passwordHash: pwHash,
      },
    })
    const reused = await POST_SHARE(
      new Request('http://localhost/mp/v1/projects/p-1/share', { method: 'POST' }),
      {
        params: Promise.resolve({ id: 'p-1' }),
      },
    )
    expect(reused.status).toBe(200)
    expect(mockState.update).not.toHaveBeenCalled()
    const reusedText = await reused.text()
    expect(reusedText).not.toContain('passwordHash')
    expect(reusedText).not.toContain('sharePasswordHash')
    expect(reusedText).not.toContain(pwHash)
    const reusedBody = JSON.parse(reusedText)
    expect(reusedBody.data.share).toMatchObject({
      enabled: true,
      token: 'stable-owner-token-9999',
      path: '/share/stable-owner-token-9999',
      hasPassword: true,
    })
  })
})

describe('小程序极简重构规范守卫（Issue #638）', () => {
  const mpRoot = path.resolve(process.cwd(), 'miniprogram')

  function walk(dir: string): string[] {
    const out: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) out.push(...walk(full))
      else out.push(full)
    }
    return out
  }

  it('所有 miniprogram/**/*.js 语法合法、所有 .json 合法且 app.json 路由与 3 项 Tab 闭环', () => {
    const files = walk(mpRoot)
    const jsFiles = files.filter((f) => f.endsWith('.js'))
    const jsonFiles = files.filter((f) => f.endsWith('.json'))
    expect(jsFiles.length).toBeGreaterThan(20)
    for (const file of jsFiles) {
      const code = readFileSync(file, 'utf8')
      expect(() => new Script(code, { filename: file }), `JS syntax error in ${file}`).not.toThrow()
    }
    for (const file of jsonFiles) {
      expect(
        () => JSON.parse(readFileSync(file, 'utf8')),
        `JSON syntax error in ${file}`,
      ).not.toThrow()
    }

    const appJson = JSON.parse(readFileSync(path.join(mpRoot, 'app.json'), 'utf8'))
    expect(appJson.window.navigationBarBackgroundColor).toBe('#f8f9fb')
    expect(appJson.window.backgroundColor).toBe('#f8f9fb')
    expect(appJson.tabBar.list).toEqual([
      { pagePath: 'pages/ai/index', text: 'AI 助手' },
      { pagePath: 'pages/projects/index', text: '我的方案' },
      { pagePath: 'pages/mine/index', text: '我的' },
    ])
    const mainPages = new Set<string>(appJson.pages)
    for (const tab of appJson.tabBar.list) {
      expect(mainPages.has(tab.pagePath)).toBe(true)
    }
    // 兼容旧入口与路由不 404
    expect(mainPages.has('pages/home/index')).toBe(true)
    expect(mainPages.has('pages/products/index')).toBe(true)
  })

  it('清除遗留 DEEPSEEK_API_KEY、旧暖黄纸色、会员等级徽标与点位图全部写调用', () => {
    const files = walk(mpRoot)
    for (const file of files.filter((f) => /\.(js|json|wxml|wxss)$/.test(f))) {
      const text = readFileSync(file, 'utf8')
      expect(text, `legacy DEEPSEEK_API_KEY in ${file}`).not.toContain('DEEPSEEK_API_KEY')
      expect(text, `legacy warm #f7f4ee in ${file}`).not.toMatch(/#f7f4ee/i)
    }

    const pointmapJs = readFileSync(path.join(mpRoot, 'pages/pointmap/index.js'), 'utf8')
    expect(pointmapJs).not.toMatch(/\bapi\.(post|put|del)\b/)
    expect(pointmapJs).not.toMatch(
      /\b(upload|placeAt|moveTo|deletePoint|changeType|onSmartSelect|generateQuote)\b/,
    )

    const mineWxml = readFileSync(path.join(mpRoot, 'pages/mine/index.wxml'), 'utf8')
    expect(mineWxml).not.toMatch(/membershipBadge|tier-pill|Plus 专业版|Pro 旗舰版|会员等级/)

    const projectWxml = readFileSync(path.join(mpRoot, 'pages/project/index.wxml'), 'utf8')
    const projectJs = readFileSync(path.join(mpRoot, 'pages/project/index.js'), 'utf8')
    expect(projectWxml).toContain('open-type="share"')
    expect(projectJs).toContain('onShareAppMessage')
    expect(projectJs).toContain("'/share'")

    // 所有 WXML 引用的图标资源均存在
    for (const file of files.filter((f) => f.endsWith('.wxml'))) {
      const text = readFileSync(file, 'utf8')
      for (const m of text.matchAll(/\/assets\/icons\/([a-z0-9-]+\.svg)/g)) {
        const iconPath = path.join(mpRoot, 'assets/icons', m[1]!)
        expect(existsSync(iconPath), `missing icon ${m[1]} referenced in ${file}`).toBe(true)
      }
    }
  })
})
