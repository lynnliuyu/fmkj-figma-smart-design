import { AcDbDatabase, AcDbFileType } from '@mlightcad/data-model'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getCurrentUserMock, findByIDMock } = vi.hoisted(() => ({
  getCurrentUserMock: vi.fn(),
  findByIDMock: vi.fn(),
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: getCurrentUserMock },
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    findByID: findByIDMock,
  })),
}))

import { CONSTRUCTION_CAD_LAYERS } from '@/lib/dxf-construction-export'
import { buildPointMapScene } from '@/test-utils/pointmap-fixtures'

import { GET } from './route'

const req = (url = 'http://localhost:3000/api/projects/p1/cad-dxf') => new Request(url)
const ctx = (id = 'p1') => ({ params: Promise.resolve({ id }) })

beforeEach(() => {
  getCurrentUserMock.mockReset()
  findByIDMock.mockReset()
})

describe('GET /api/projects/[id]/cad-dxf (#770)', () => {
  it('未登录请求返回 401 且带 private, no-store', async () => {
    getCurrentUserMock.mockResolvedValue(null)
    const res = await GET(req(), ctx())
    expect(res.status).toBe(401)
    expect(res.headers.get('cache-control')).toContain('no-store')
    expect(findByIDMock).not.toHaveBeenCalled()
  })

  it('跨租户或不存在的项目返回 404，且严格传 overrideAccess: false', async () => {
    getCurrentUserMock.mockResolvedValue({ id: 'u1' })
    findByIDMock.mockResolvedValue(null)
    const res = await GET(req(), ctx('other-proj'))
    expect(res.status).toBe(404)
    expect(findByIDMock).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'projects',
        id: 'other-proj',
        user: { id: 'u1' },
        overrideAccess: false,
      }),
    )
  })

  it('非 owner 且非协作者返回 403', async () => {
    getCurrentUserMock.mockResolvedValue({ id: 'u-stranger' })
    findByIDMock.mockResolvedValue({
      id: 'p1',
      name: '私有项目',
      owner: 'u-owner',
      collaborators: [],
      pointMap: null,
    })
    const res = await GET(req(), ctx('p1'))
    expect(res.status).toBe(403)
  })

  it('授权用户返回 200 及可被 @mlightcad/data-model 解析的 8 图层 UTF-8 DXF', async () => {
    getCurrentUserMock.mockResolvedValue({ id: 'u1' })
    findByIDMock.mockResolvedValue({
      id: 'p1',
      name: '仁恒公园世纪 180㎡',
      platform: 'Aqara',
      owner: 'u1',
      collaborators: [],
      pointMap: buildPointMapScene({
        mmPerUnit: 10,
        scaleSource: 'manual',
        points: [
          ['switch-2', 200, 200],
          ['ceiling-ap', 420, 260],
          ['curtain-track', 520, 340],
        ],
      }),
    })

    const res = await GET(req(), ctx('p1'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/dxf')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('x-cad-scale-mode')).toBe('all')
    expect(res.headers.get('x-cad-point-count')).toBe('3')

    const buf = await res.arrayBuffer()
    expect(buf.byteLength).toBeGreaterThan(2000)

    const db = new AcDbDatabase()
    await db.read(buf, { readOnly: true }, AcDbFileType.DXF)
    const layerNames = new Set([...db.tables.layerTable.newIterator()].map((r) => r.name))
    for (const expected of CONSTRUCTION_CAD_LAYERS) {
      expect(layerNames.has(expected.name)).toBe(true)
    }
  })

  it('R3 / Y15：超大图纸触发安全上限返回 422；数据库故障返回 500；项目名含单引号时 Content-Disposition 合规转义', async () => {
    getCurrentUserMock.mockResolvedValue({ id: 'u-limit' })
    findByIDMock.mockResolvedValue({
      id: 'p-huge',
      name: "O'Connor's 豪宅(A)",
      platform: 'Aqara Home',
      owner: 'u-limit',
      collaborators: [],
      pointMap: {
        elements: [
          {
            id: 'huge',
            type: 'image',
            x: 0,
            y: 0,
            width: 1e7,
            height: 1e7,
            customData: { kind: 'sheet', sheetId: 'huge', name: '巨图', mmPerUnit: 10 },
          },
        ],
        files: {},
      },
    })
    const res422 = await GET(req(), ctx('p-huge'))
    expect(res422.status).toBe(422)

    findByIDMock.mockRejectedValueOnce(new Error('DB connection lost'))
    const res500 = await GET(req(), ctx('p-err'))
    expect(res500.status).toBe(500)

    findByIDMock.mockResolvedValueOnce({
      id: 'p-quote',
      name: "O'Connor's 豪宅",
      platform: 'Aqara Home',
      owner: 'u-limit',
      collaborators: [],
      pointMap: { elements: [], files: {} },
    })
    const res200 = await GET(req(), ctx('p-quote'))
    expect(res200.status).toBe(200)
    const cd = res200.headers.get('content-disposition') ?? ''
    const extVal = cd.split("UTF-8''")[1] ?? ''
    expect(extVal.length).toBeGreaterThan(0)
    expect(extVal).not.toContain("'")
    expect(extVal).not.toContain('(')
    expect(extVal).not.toContain(')')
  })
})
