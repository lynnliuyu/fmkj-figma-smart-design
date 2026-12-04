import { beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  project: vi.fn(),
  unlocked: vi.fn(),
  stat: vi.fn(),
  ls: vi.fn(),
}))
vi.mock('@/lib/app-auth', () => ({ appAuth: { getCurrentUser: mocks.user } }))
vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => ({ findByID: mocks.project }) }))
vi.mock('@/app/(frontend)/share/[token]/actions', () => ({ isShareUnlocked: mocks.unlocked }))
vi.mock('node:fs/promises', () => ({
  mkdir: vi.fn(),
  readdir: mocks.ls,
  stat: mocks.stat,
  unlink: vi.fn(async () => undefined),
  rename: vi.fn(),
  readFile: vi.fn(),
}))
vi.mock('node:fs', async (importOriginal) => {
  const { Writable } = await import('node:stream')
  return {
    ...(await importOriginal<typeof import('node:fs')>()),
    createWriteStream: () =>
      new Writable({
        write(_chunk, _encoding, cb) {
          cb()
        },
      }),
  }
})

import { hashSharePassword } from '@/lib/project-access'
import { resetRateLimits } from '@/lib/rate-limit'
import { POST } from './route'

function req(body: BodyInit, headers: Record<string, string> = {}) {
  return new Request('http://localhost/print/export-file', {
    method: 'POST',
    body,
    headers,
    ...{ duplex: 'half' },
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  resetRateLimits()
  mocks.user.mockResolvedValue({ id: 'member' })
  mocks.ls.mockResolvedValue([])
})

it('匿名需要有效分享凭证，受密码保护的分享需要解锁', async () => {
  mocks.user.mockResolvedValue(null)
  expect((await POST(req('%PDF-'))).status).toBe(401)
  expect(mocks.user).toHaveBeenCalledWith(false)
  const token = 'share-token-for-test'
  const headers = { 'x-share-token': token, 'x-share-project': 'project' }
  mocks.project.mockResolvedValue({
    shareConfig: { enabled: true, token, passwordHash: hashSharePassword('test') },
  })
  expect((await POST(req('%PDF-', headers))).status).toBe(401)
  mocks.unlocked.mockResolvedValue(true)
  expect((await POST(req('%PDF-', headers))).status).toBe(200)
})

it('先检查长度；流里检查文件头与实际长度', async () => {
  const limit = 40 * 1024 * 1024
  expect((await POST(req('%PDF-', { 'content-length': String(limit + 1) }))).status).toBe(413)
  expect(mocks.user).not.toHaveBeenCalled()
  expect((await POST(req('不是 PDF'))).status).toBe(400)
  const chunks = [Buffer.from('%P'), Buffer.from('DF-'), Buffer.alloc(limit)]
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = chunks.shift()
      if (next) controller.enqueue(next)
      else controller.close()
    },
  })
  expect((await POST(req(body))).status).toBe(413)
})

it('目录配额满时拒绝写入，连续请求触发 IP 限流', async () => {
  mocks.ls.mockResolvedValue(['file.pdf'])
  mocks.stat.mockResolvedValue({ size: 400 * 1024 * 1024, mtimeMs: Date.now(), isFile: () => true })
  for (let i = 0; i < 12; i++) expect((await POST(req('%PDF-'))).status).toBe(507)
  expect((await POST(req('%PDF-'))).status).toBe(429)
})
