import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

const storageKey = 'fmkj_need_draft_v2'
const ticket = 'test-ticket'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

type Reply = {
  token?: string
  revision?: string
  answers?: object
  steps?: object[]
  structured?: object
  pricing?: object
  deviceEdits?: object
  projectId?: string
  status?: string
  contact?: { phone: string; community: string }
}
type RequestOptions = { method?: string; data?: { revision?: string; answers?: object } }

function setup(
  handler: (path: string, opts: RequestOptions) => Reply | Promise<Reply> = () => ({}),
) {
  const storage = new Map<string, unknown>()
  const format = { exports: {} as Record<string, any> }
  runInNewContext(
    readFileSync(new URL('../../miniprogram/utils/format.js', import.meta.url), 'utf8'),
    { module: format, exports: format.exports },
  )
  const request = vi.fn(async (path: string, opts: RequestOptions) => {
    if (path.endsWith('/catalog')) return { steps: [] }
    if (path === '/need-leads' && !opts.method) return { token: ticket }
    return handler(path, opts)
  })
  const navigate = vi.fn((options: { url: string; complete?: () => void }) => options.complete?.())
  const toast = vi.fn()
  const redirectTo = vi.fn()
  const navigateBack = vi.fn()
  const previousPages: { route: string }[] = []
  const wx = {
    getStorageSync: (key: string) => structuredClone(storage.get(key)),
    setStorageSync: (key: string, data: unknown) => storage.set(key, structuredClone(data)),
    pageScrollTo: vi.fn(),
    removeStorageSync: (key: string) => storage.delete(key),
    navigateTo: navigate,
    redirectTo,
    navigateBack,
    setNavigationBarTitle: vi.fn(),
  }
  const identity = { exports: {} }
  runInNewContext(
    readFileSync(new URL('../../miniprogram/utils/identity.js', import.meta.url), 'utf8'),
    { module: identity, wx },
  )
  function load(name: 'need' | 'need-result') {
    let page: Record<string, any> = {}
    const code = readFileSync(
      new URL(`../../miniprogram/pages/${name}/index.js`, import.meta.url),
      'utf8',
    )
    runInNewContext(code, {
      Page: (config: typeof page) => {
        page = {
          ...config,
          setData: (patch: object, done?: () => void) => {
            Object.assign(page.data, patch)
            done?.()
          },
        }
      },
      require: (id: string) =>
        id.endsWith('/identity') ? identity.exports : { request, toast, ...format.exports },
      clearTimeout,
      setTimeout,
      wx,
      getCurrentPages: () => [...previousPages, { route: 'pages/' + name + '/index' }],
    })
    return page
  }
  return { load, request, navigate, storage, toast, redirectTo, navigateBack, previousPages }
}

const failed = (message: string, code = 'NETWORK') => Object.assign(new Error(message), { code })

describe('need draft pages', () => {
  it('loads prior contact details for resubmission under the current owner ticket', async () => {
    const { load, request } = setup(() => ({
      contact: { phone: '13812345678', community: '青禾花园' },
    }))
    const page = load('need-result')
    page.setData({ token: ticket, projectId: 'project-1', submitted: true })
    await page.editSubmission()
    expect(request).toHaveBeenCalledWith('/owner/project/project-1?contact=1', {
      auth: false,
      silent: true,
      headers: { Authorization: 'Bearer ' + ticket },
    })
    expect(page.data).toMatchObject({
      phone: '13812345678',
      community: '青禾花园',
      editingSubmission: true,
    })
  })

  it('opens the entry chooser without fetching or expanding an input form', () => {
    const { load, request, navigate } = setup()
    const page = load('need')
    page.onLoad()
    expect(page.data.entry).toBe('')
    expect(request).not.toHaveBeenCalled()
    page.switchEntry({ currentTarget: { dataset: { key: 'budget' } } })
    expect(page.data.entry).toBe('budget')
    expect(navigate).not.toHaveBeenCalled()
    page.prevStep()
    expect(page.data.entry).toBe('')
  })

  it('restores details and writes them explicitly to the existing converted demand', async () => {
    const { load, request, redirectTo } = setup((path, opts) => {
      if (path.endsWith('/structure'))
        return { structured: { house: { bedrooms: 3, livingRooms: 2 }, devices: [] } }
      if (opts.method === 'POST') return { revision: 'saved' }
      return {
        revision: 'current',
        status: 'converted',
        answers: { house: { bedrooms: 3, livingRooms: 2 } },
      }
    })
    const page = load('need')
    page.onLoad({ token: ticket, detail: '1' })
    await page._restoring
    expect(page.data.answers.house.bedrooms).toBe(3)
    page.pickHouse({ currentTarget: { dataset: { field: 'bedrooms', value: 4 } } })
    expect(request.mock.calls.filter(([path]) => path === '/need-leads')).toHaveLength(0)
    await page.openResult()
    expect(request.mock.lastCall).toMatchObject([
      '/need-leads',
      {
        data: {
          token: ticket,
          revision: 'current',
          syncProject: true,
          answers: { house: { bedrooms: 4, livingRooms: 2 } },
        },
      },
    ])
    expect(redirectTo.mock.lastCall?.[0].url).toContain('&revision=saved')
  })

  it('waits for the in-flight save and then confirms edits made during it before opening the result', async () => {
    const first = deferred<Reply>()
    const next = deferred<Reply>()
    const respond = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(next.promise)
    const { load, request, navigate } = setup(respond)
    const page = load('need')
    page.onLoad({ entry: 'scene' })
    page.setAnswer('sceneCards', ['security'])
    const save = page.save()
    await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1))
    page.setAnswer('sceneCards', ['security', 'curtain'])
    const opening = page.openResult()
    expect(navigate).not.toHaveBeenCalled()
    first.resolve({ revision: 'r1' })
    await save
    await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(2))
    expect(request.mock.lastCall?.[1].data).toMatchObject({
      token: ticket,
      revision: 'r1',
      answers: { sceneCards: ['security', 'curtain'] },
    })
    expect(navigate).not.toHaveBeenCalled()
    next.resolve({ revision: 'r2' })
    await opening
    expect(navigate.mock.lastCall?.[0].url).toContain('&revision=r2')
    page.onUnload()
  })

  it('reopens with the exact unacknowledged write and retains the newer local answers', async () => {
    const first = deferred<Reply>()
    const respond = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ revision: 'r1' })
      .mockResolvedValueOnce({ revision: 'r2' })
    const { load, request, navigate } = setup(respond)
    const page = load('need')
    page.onLoad({ entry: 'scene' })
    page.setAnswer('sceneCards', ['security'])
    const save = page.save()
    await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1))
    page.setAnswer('sceneCards', ['security', 'curtain'])
    page.onUnload()
    first.resolve({ revision: 'r1' })
    await save

    const reopened = load('need')
    reopened.onLoad({ entry: 'scene' })
    expect(reopened.data.answers.sceneCards).toEqual(['security', 'curtain'])
    await reopened.openResult()
    const writes = request.mock.calls.filter(([, opts]) => opts.method === 'POST')
    expect(writes[1]).toEqual(writes[0])
    expect(writes[2][1].data).toMatchObject({
      revision: 'r1',
      answers: { sceneCards: ['security', 'curtain'] },
    })
    expect(navigate.mock.lastCall?.[0].url).toContain('&revision=r2')
    reopened.onUnload()
  })

  it.each(['NETWORK', 'RATE_LIMITED'])(
    'keeps %s failures visible and permits a manual retry',
    async (code) => {
      const respond = vi
        .fn()
        .mockRejectedValueOnce(failed('稍后重试', code))
        .mockResolvedValueOnce({ revision: 'r1' })
      const { load, navigate, storage } = setup(respond)
      const page = load('need')
      page.onLoad({ entry: 'scene' })
      page.setAnswer('sceneCards', ['curtain'])
      await page.openResult()
      expect(page.data.saveFailed).toBe(true)
      expect(page.data.saveMessage).toBe('稍后重试')
      expect(navigate).not.toHaveBeenCalled()
      expect(storage.get(storageKey)).toMatchObject({ answers: { sceneCards: ['curtain'] } })
      await page.openResult()
      expect(navigate.mock.lastCall?.[0].url).toContain('&revision=r1')
      expect(respond).toHaveBeenCalledTimes(2)
      page.onUnload()
    },
  )

  it('does not replace local edits with a late resume response', async () => {
    const remote = deferred<Reply>()
    const { load, storage } = setup(() => remote.promise)
    storage.set('fmkj_need_token', ticket)
    const page = load('need')
    page.onLoad({ entry: 'scene' })
    page.setAnswer('sceneCards', ['curtain'])
    remote.resolve({ revision: 'r1', answers: { sceneCards: ['security'] } })
    await page._restoring
    expect(page.data.answers.sceneCards).toEqual(['curtain'])
    expect(page.isSaved()).toBe(false)
    page.onUnload()
  })

  it('clears a stale estimate and sends the confirmed revision on submit', async () => {
    const { load, request } = setup((path) => {
      if (path.endsWith('/submit')) throw failed('答案已更新', 'DRAFT_CHANGED')
      return { structured: { house: {} } }
    })
    const page = load('need-result')
    await page.onLoad({ token: ticket, revision: 'r1' })
    expect(page.data.result).not.toBeNull()
    page.onPhoneInput({ detail: { value: '13812345678' } })
    await page.submit()
    expect(request.mock.lastCall?.[1].data).toMatchObject({ revision: 'r1', phone: '13812345678' })
    expect(page.data.result).toBeNull()
    expect(page.data.needsSave).toBe(true)
  })

  it('recovers a rejected save once with a new token and the latest local answers', async () => {
    const { load, request, storage } = setup((_path, opts) => {
      if (opts.data?.revision === 'expired')
        throw Object.assign(new Error('需求单已过期'), { status: 404 })
      return { revision: 'fresh' }
    })
    storage.set('fmkj_need_token', 'old-token')
    storage.set(storageKey, {
      token: 'old-token',
      revision: 'expired',
      change: 1,
      confirmed: 0,
      pending: null,
      answers: { sceneCards: ['curtain'] },
    })
    const page = load('need')
    page.onLoad({ entry: 'scene' })
    expect(await page.save()).toBe(true)
    expect(
      request.mock.calls.filter(([, opts]) => opts.method === 'POST').map(([, opts]) => opts.data),
    ).toEqual([
      expect.objectContaining({ token: 'old-token', answers: { sceneCards: ['curtain'] } }),
      expect.objectContaining({
        token: ticket,
        revision: '',
        answers: { sceneCards: ['curtain'] },
      }),
    ])
    expect(storage.has('fmkj_need_token')).toBe(false)
    expect(storage.get(storageKey)).toMatchObject({ token: ticket, revision: 'fresh' })
    page.onUnload()
  })

  it('loads the explicit token and restores the matching answers and revision', async () => {
    const { load, request, storage } = setup(() => ({
      revision: 'linked',
      answers: { sceneCards: ['lighting'] },
    }))
    storage.set(storageKey, {
      token: 'other',
      revision: 'other-rev',
      answers: { sceneCards: ['curtain'] },
    })
    const page = load('need')
    page.onLoad({ entry: 'scene', token: 'linked-token' })
    await page._restoring
    expect(request).toHaveBeenCalledWith('/need-leads/linked-token', { auth: false, silent: true })
    expect(page.data.answers.sceneCards).toEqual(['lighting'])
    expect(page.isSaved()).toBe(true)
    page.onUnload()
  })

  it('fetches the revision before previewing and hides the blank form when already submitted', async () => {
    const { load, request, redirectTo } = setup((_path, opts) =>
      opts.method === 'POST'
        ? { structured: { house: {} }, status: 'converted', projectId: 'project-id' }
        : { revision: 'current' },
    )
    const page = load('need-result')
    await page.onLoad({ token: ticket })
    expect(request.mock.calls.map(([path]) => path)).toEqual([
      '/need-leads/' + ticket,
      '/need-leads/' + ticket + '/structure',
    ])
    expect(request.mock.lastCall?.[1].data).toEqual({ revision: 'current' })
    expect(page.data).toMatchObject({
      submitted: true,
      editingSubmission: false,
      projectId: 'project-id',
    })
    await page.submit()
    expect(request).toHaveBeenCalledTimes(2)
    page.goBack()
    expect(redirectTo).toHaveBeenCalledWith({ url: '/pages/need/index?detail=1&token=' + ticket })
  })

  it('retries the exact quantity change, retains other quantities and updates the confirmed revision', async () => {
    const pricing = { totals: { equipment: 100, total: 200 }, pendingPrice: [] }
    const row = { deviceType: 'curtain-track', qty: 2, editable: true }
    const pending = deferred<Reply>()
    const { load, request, storage } = setup((path) => {
      if (path.endsWith('/structure'))
        return {
          structured: { devices: [row], maxDeviceQuantity: 1000 },
          pricing,
          deviceEdits: { 'switch-2': 3 },
        }
      return pending.promise
    })
    storage.set(storageKey, {
      token: ticket,
      revision: 'current',
      confirmed: 1,
      change: 1,
      answers: { house: {} },
    })
    const page = load('need-result')
    await page.onLoad({ token: ticket, revision: 'current' })
    const click = { currentTarget: { dataset: { type: row.deviceType, delta: -1 } } }
    const save = page.adjustQuantity(click)
    expect(page.adjustQuantity(click)).toBeUndefined()
    expect(page.data.savingQuantity).toBe(true)
    const firstReply = {
      structured: { devices: [{ ...row, qty: 1 }], maxDeviceQuantity: 1000 },
      pricing: { totals: { equipment: 50, total: 100 }, pendingPrice: [] },
      revision: 'new-revision',
    }
    pending.resolve({})
    await save
    expect(page.data.quantityError).toBeTruthy()
    const firstWrite = request.mock.lastCall
    request.mockResolvedValueOnce(firstReply)
    await page.retryQuantity()
    expect(request.mock.lastCall).toEqual(firstWrite)
    expect(request.mock.lastCall?.[1].data).toMatchObject({
      revision: 'current',
      includeEstimate: true,
      answers: { deviceEdits: { 'switch-2': 3, 'curtain-track': 1 } },
    })
    expect(page.data).toMatchObject({
      quantityError: '',
      revision: 'new-revision',
      fee: { totalText: '¥100' },
    })
    expect(storage.get(storageKey)).toMatchObject({
      revision: 'new-revision',
      answers: { house: {}, deviceEdits: { 'switch-2': 3, 'curtain-track': 1 } },
    })
  })

  it('requires a valid phone before a new submission and keeps the old estimate on input error', async () => {
    const { load, request, toast } = setup((path) =>
      path.endsWith('/submit')
        ? { projectId: 'project-id', revision: 'after-submit' }
        : { structured: { house: {} } },
    )
    const page = load('need-result')
    await page.onLoad({ token: ticket, revision: 'current' })
    for (const value of ['', '123', '00012345678']) {
      page.onPhoneInput({ detail: { value } })
      await page.submit()
    }
    expect(request).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenLastCalledWith('请输入有效的 11 位手机号')
    expect(page.data.result).not.toBeNull()
    page.onPhoneInput({ detail: { value: '13812345678' } })
    await page.submit()
    expect(page.data).toMatchObject({
      submitted: true,
      editingSubmission: false,
      revision: 'after-submit',
    })
  })
})
