import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { analyzeScene, buildSheetElements } from '@/lib/point-scene'
import { parsePointImport } from '@/plugins/ai-import/point-import'

import { mcpMediaFilename, resolveMcpFloorPlan, uploadMcpFloorPlan } from './mcp-floor-plan'

const projectId = '01234567-1234-5678-9abc-123456789abc'
const otherProject = '11234567-1234-5678-9abc-123456789abc'
const mediaId = '21234567-1234-5678-9abc-123456789abc'
const user = { id: 'member', collection: 'users', status: 'active' }
const payload = { find: vi.fn(), findByID: vi.fn(), create: vi.fn() }
const access = { payload, user, projectId } as unknown as Parameters<typeof resolveMcpFloorPlan>[0]
const media = (filename: string) => ({
  id: mediaId,
  filename,
  mimeType: 'image/png',
  filesize: 42,
  width: 2400,
  height: 1600,
})
const mediaPath = (filename: string) => '/api/media/file/' + filename

beforeEach(() => vi.resetAllMocks())

describe('MCP 户型图媒体', () => {
  it.each([
    'http://127.0.0.1:3000/a.png',
    'http://169.254.169.254/a.png',
    'http://192.168.1.1/a.png',
    'http://localhost/a.png',
    'https://evil.example/a.png',
    'file:///tmp/a.png',
    '//evil.example/api/media/file/a.png',
    '/api/media/file/%2e%2e',
    '/api/media/file/a%2fb.png',
    '/api/media/file/a.png?redirect=1',
  ])('拒绝不安全路径且不读取媒体：%s', async (url) => {
    expect(mcpMediaFilename(url)).toBeNull()
    expect(await resolveMcpFloorPlan(access, [], { url, mediaId })).toBeNull()
    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.findByID).not.toHaveBeenCalled()
  })

  it('校验当前项目授权，兼容已挂载的旧图纸', async () => {
    payload.findByID.mockResolvedValue(media(`mcp-floor-${otherProject}-a.png`))
    expect(await resolveMcpFloorPlan(access, [], { mediaId })).toBeNull()
    payload.findByID.mockResolvedValue(media('legacy.png'))
    expect(await resolveMcpFloorPlan(access, [], { mediaId })).toBeNull()
    const fileId = `sheet-${mediaId}`
    const { sheets } = analyzeScene({
      elements: buildSheetElements({ index: 0, name: '客厅', fileId }),
      files: { [fileId]: { id: fileId, mimeType: 'image/png', dataURL: mediaPath('legacy.png') } },
    })
    expect(await resolveMcpFloorPlan(access, sheets, { mediaId })).toEqual({
      mediaId,
      url: mediaPath('legacy.png'),
      width: 2400,
      height: 1600,
    })
    expect(payload.findByID).toHaveBeenLastCalledWith(
      expect.objectContaining({ user, overrideAccess: false }),
    )
  })

  it('拒绝 MIME 不符、无效 Base64 和超限输入，合法 PNG 以项目文件名落库', async () => {
    const imageBase64 = (
      await sharp({ create: { width: 30, height: 20, channels: 3, background: 'white' } })
        .png()
        .toBuffer()
    ).toString('base64')
    expect(
      await uploadMcpFloorPlan(access, { imageBase64, mimeType: 'image/jpeg' }),
    ).toHaveProperty('error')
    expect(
      await uploadMcpFloorPlan(access, { imageBase64: '!', mimeType: 'image/png' }),
    ).toHaveProperty('error')
    expect(
      await uploadMcpFloorPlan(access, {
        imageBase64: 'A'.repeat(14_000_000),
        mimeType: 'image/png',
      }),
    ).toHaveProperty('error')
    expect(payload.create).not.toHaveBeenCalled()
    payload.create.mockImplementation(async ({ file }) => media(file.name))
    const uploaded = await uploadMcpFloorPlan(access, { imageBase64, mimeType: 'image/png' })
    expect(uploaded).toMatchObject({ mediaId, width: 2400, height: 1600 })
    expect(payload.create).toHaveBeenCalledWith(
      expect.objectContaining({
        user,
        overrideAccess: false,
        file: expect.objectContaining({
          name: expect.stringContaining(`mcp-floor-${projectId}-`),
          mimetype: 'image/png',
        }),
      }),
    )
  })
})

it('用 sheetId 精确消歧，replace 不接受模糊图纸名，领域过滤后统计实际点数', () => {
  const { sheets } = analyzeScene({
    elements: ['客厅', '客厅平面图'].flatMap((name, index) =>
      buildSheetElements({ index, name, fileId: name }),
    ),
  })
  const points = [
    { type: 'ap-node', x: 0.25, y: 0.5, source: 'design' },
    { type: 'touch-panel', x: 0.25, y: 0.5, source: 'design' },
  ]
  expect(parsePointImport({ name: '客', points }, sheets, null, true)).toMatchObject({ ok: false })
  expect(parsePointImport({ sheetId: sheets[1].id, points }, sheets, null, true)).toMatchObject({
    ok: true,
    plan: {
      pointCount: 1,
      sheets: [{ sheet: { id: sheets[1].id } }],
      warnings: [expect.stringContaining('1 个')],
    },
  })
})
