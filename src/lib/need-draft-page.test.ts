import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

import { fnProps, kv } from '@/test-utils/ui-fixtures'

const storageKey = 'fmkj_need_draft_v2'
const ticket = 'test-ticket'

type Reply = Record<string, any>
type ReqOpts = { method?: string; data?: { revision?: string; answers?: object } }

const deferred = <T>() => {
  let resolve!: (value: T) => void
  return { promise: new Promise<T>((done) => (resolve = done)), resolve }
}
const readMini = (rel: string) =>
  readFileSync(new URL(`../../miniprogram/${rel}`, import.meta.url), 'utf8')
const ds = (dataset: Record<string, unknown>) => ({ currentTarget: { dataset } })
const failed = (message: string, code = 'NETWORK') => Object.assign(new Error(message), { code })
const postCalls = (req: ReturnType<typeof vi.fn>) =>
  req.mock.calls.filter(([, o]) => o.method === 'POST')
const lastData = (req: ReturnType<typeof vi.fn>) => req.mock.lastCall?.[1].data
const lastUrl = (fn: ReturnType<typeof vi.fn>) => fn.mock.lastCall?.[0].url
const setPhone = (page: Reply, value: string) => page.onPhoneInput({ detail: { value } })
const putDraft = (storage: Map<string, unknown>, spec: string, answers: Reply) =>
  storage.set(storageKey, kv(spec, { answers }))

function setup(handler: (path: string, opts: ReqOpts) => Reply | Promise<Reply> = () => ({})) {
  const storage = new Map<string, unknown>()
  const [format, identity] = [{ exports: {} as Reply }, { exports: {} }]
  const request = vi.fn(async (path: string, opts: ReqOpts) => {
    if (path.endsWith('/catalog')) return { steps: [] }
    if (path === '/need-leads' && !opts.method) return { token: ticket }
    return handler(path, opts)
  })
  const navigate = vi.fn((o: { url: string; complete?: () => void }) => o.complete?.())
  const { toast, redirectTo, navigateBack } = fnProps('toast redirectTo navigateBack')
  const wx = {
    getStorageSync: (k: string) => structuredClone(storage.get(k)),
    setStorageSync: (k: string, d: unknown) => storage.set(k, structuredClone(d)),
    removeStorageSync: (k: string) => storage.delete(k),
    navigateTo: navigate,
    redirectTo,
    navigateBack,
    ...fnProps('pageScrollTo setNavigationBarTitle'),
  }
  runInNewContext(readMini('utils/format.js'), { module: format, exports: format.exports })
  runInNewContext(readMini('utils/identity.js'), { module: identity, wx })

  const load = (name: 'need' | 'need-result') => {
    let page: Reply = {}
    runInNewContext(readMini(`pages/${name}/index.js`), {
      Page: (cfg: Reply) =>
        (page = {
          ...cfg,
          setData: (p: object, done?: () => void) => (Object.assign(page.data, p), done?.()),
        }),
      require: (id: string) =>
        id.endsWith('/identity') ? identity.exports : { request, toast, ...format.exports },
      clearTimeout,
      setTimeout,
      wx,
      getCurrentPages: () => [{ route: `pages/${name}/index` }],
    })
    return page
  }
  const openNeed = (opts: Reply = { entry: 'scene' }) => {
    const p = load('need')
    p.onLoad(opts)
    return p
  }
  const openResult = async (opts: Reply = { token: ticket, revision: 'current' }) => {
    const p = load('need-result')
    await p.onLoad(opts)
    return p
  }
  const startInFlightEdit = async (respond: ReturnType<typeof vi.fn>) => {
    const page = openNeed()
    page.setAnswer('sceneCards', ['security'])
    const save = page.save()
    await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1))
    page.setAnswer('sceneCards', ['security', 'curtain'])
    return { page, save }
  }
  return {
    load,
    openNeed,
    openResult,
    startInFlightEdit,
    request,
    navigate,
    storage,
    toast,
    redirectTo,
  }
}

describe('need draft pages', () => {
  it('loads prior contact details for resubmission under the current owner ticket', async () => {
    const { load, request } = setup(() => ({
      contact: { phone: '13812345678', community: '青禾花园' },
    }))
    const page = load('need-result')
    page.setData({ token: ticket, projectId: 'project-1', submitted: true })
    await page.editSubmission()
    expect(request).toHaveBeenCalledWith(
      '/owner/project/project-1?contact=1',
      kv('auth=false|silent=true', { headers: { Authorization: `Bearer ${ticket}` } }),
    )
    expect(page.data).toMatchObject(
      kv('phone=13812345678|community=青禾花园|editingSubmission=true'),
    )
  })

  it('opens the entry chooser without fetching or expanding an input form', () => {
    const { load, request, navigate } = setup()
    const page = load('need')
    page.onLoad()
    expect(page.data.entry).toBe('')
    expect(request).not.toHaveBeenCalled()
    page.switchEntry(ds({ key: 'budget' }))
    expect(page.data.entry).toBe('budget')
    expect(navigate).not.toHaveBeenCalled()
    page.prevStep()
    expect(page.data.entry).toBe('')
  })

  it('restores details and writes them explicitly to the existing converted demand', async () => {
    const house = { bedrooms: 3, livingRooms: 2 }
    const { openNeed, request, redirectTo } = setup((path, opts) => {
      if (path.endsWith('/structure')) return { structured: { house, devices: [] } }
      return opts.method === 'POST'
        ? { revision: 'saved' }
        : { revision: 'current', status: 'converted', answers: { house } }
    })
    const page = openNeed({ token: ticket, detail: '1' })
    await page._restoring
    expect(page.data.answers.house.bedrooms).toBe(3)
    page.pickHouse(ds({ field: 'bedrooms', value: 4 }))
    expect(request.mock.calls.filter(([path]) => path === '/need-leads')).toHaveLength(0)
    await page.openResult()
    expect(request.mock.lastCall).toMatchObject([
      '/need-leads',
      {
        data: kv(`token=${ticket}|revision=current|syncProject=true`, {
          answers: { house: { bedrooms: 4, livingRooms: 2 } },
        }),
      },
    ])
    expect(lastUrl(redirectTo)).toContain('&revision=saved')
  })

  it('waits for the in-flight save and then confirms edits made during it before opening the result', async () => {
    const [first, next] = [deferred<Reply>(), deferred<Reply>()]
    const respond = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(next.promise)
    const { startInFlightEdit, request, navigate } = setup(respond)
    const { page, save } = await startInFlightEdit(respond)
    const opening = page.openResult()
    expect(navigate).not.toHaveBeenCalled()
    first.resolve({ revision: 'r1' })
    await save
    await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(2))
    expect(lastData(request)).toMatchObject(
      kv(`token=${ticket}|revision=r1`, { answers: { sceneCards: ['security', 'curtain'] } }),
    )
    expect(navigate).not.toHaveBeenCalled()
    next.resolve({ revision: 'r2' })
    await opening
    expect(lastUrl(navigate)).toContain('&revision=r2')
    page.onUnload()
  })

  it('reopens with the exact unacknowledged write and retains the newer local answers', async () => {
    const first = deferred<Reply>()
    const respond = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ revision: 'r1' })
      .mockResolvedValueOnce({ revision: 'r2' })
    const { openNeed, startInFlightEdit, request, navigate } = setup(respond)
    const { page, save } = await startInFlightEdit(respond)
    page.onUnload()
    first.resolve({ revision: 'r1' })
    await save

    const reopened = openNeed()
    expect(reopened.data.answers.sceneCards).toEqual(['security', 'curtain'])
    await reopened.openResult()
    const writes = postCalls(request)
    expect(writes[1]).toEqual(writes[0])
    expect(writes[2][1].data).toMatchObject({
      revision: 'r1',
      answers: { sceneCards: ['security', 'curtain'] },
    })
    expect(lastUrl(navigate)).toContain('&revision=r2')
    reopened.onUnload()
  })

  it.each(['NETWORK', 'RATE_LIMITED'])(
    'keeps %s failures visible and permits a manual retry',
    async (code) => {
      const respond = vi
        .fn()
        .mockRejectedValueOnce(failed('稍后重试', code))
        .mockResolvedValueOnce({ revision: 'r1' })
      const { openNeed, navigate, storage } = setup(respond)
      const page = openNeed()
      page.setAnswer('sceneCards', ['curtain'])
      await page.openResult()
      expect(page.data).toMatchObject({ saveFailed: true, saveMessage: '稍后重试' })
      expect(navigate).not.toHaveBeenCalled()
      expect(storage.get(storageKey)).toMatchObject({ answers: { sceneCards: ['curtain'] } })
      await page.openResult()
      expect(lastUrl(navigate)).toContain('&revision=r1')
      expect(respond).toHaveBeenCalledTimes(2)
      page.onUnload()
    },
  )

  it('does not replace local edits with a late resume response', async () => {
    const remote = deferred<Reply>()
    const { openNeed, storage } = setup(() => remote.promise)
    storage.set('fmkj_need_token', ticket)
    const page = openNeed()
    page.setAnswer('sceneCards', ['curtain'])
    remote.resolve({ revision: 'r1', answers: { sceneCards: ['security'] } })
    await page._restoring
    expect([page.data.answers.sceneCards, page.isSaved()]).toEqual([['curtain'], false])
    page.onUnload()
  })

  it('clears a stale estimate and sends the confirmed revision on submit', async () => {
    const { openResult, request } = setup((path) => {
      if (path.endsWith('/submit')) throw failed('答案已更新', 'DRAFT_CHANGED')
      return { structured: { house: {} } }
    })
    const page = await openResult({ token: ticket, revision: 'r1' })
    expect(page.data.result).not.toBeNull()
    setPhone(page, '13812345678')
    await page.submit()
    expect(lastData(request)).toMatchObject({ revision: 'r1', phone: '13812345678' })
    expect(page.data).toMatchObject({ result: null, needsSave: true })
  })

  it('recovers a rejected save once with a new token and the latest local answers', async () => {
    const { openNeed, request, storage } = setup((_p, opts) => {
      if (opts.data?.revision === 'expired')
        throw Object.assign(new Error('需求单已过期'), { status: 404 })
      return { revision: 'fresh' }
    })
    storage.set('fmkj_need_token', 'old-token')
    putDraft(storage, 'token=old-token|revision=expired|change=#1|confirmed=#0|pending=null', {
      sceneCards: ['curtain'],
    })
    const page = openNeed()
    expect(await page.save()).toBe(true)
    expect(postCalls(request).map(([, o]) => o.data)).toEqual([
      expect.objectContaining({ token: 'old-token', answers: { sceneCards: ['curtain'] } }),
      expect.objectContaining(
        kv(`token=${ticket}|revision=`, { answers: { sceneCards: ['curtain'] } }),
      ),
    ])
    expect(storage.has('fmkj_need_token')).toBe(false)
    expect(storage.get(storageKey)).toMatchObject({ token: ticket, revision: 'fresh' })
    page.onUnload()
  })

  it('loads the explicit token and restores the matching answers and revision', async () => {
    const { openNeed, request, storage } = setup(() => ({
      revision: 'linked',
      answers: { sceneCards: ['lighting'] },
    }))
    putDraft(storage, 'token=other|revision=other-rev', { sceneCards: ['curtain'] })
    const page = openNeed({ entry: 'scene', token: 'linked-token' })
    await page._restoring
    expect(request).toHaveBeenCalledWith('/need-leads/linked-token', { auth: false, silent: true })
    expect([page.data.answers.sceneCards, page.isSaved()]).toEqual([['lighting'], true])
    page.onUnload()
  })

  it('fetches the revision before previewing and hides the blank form when already submitted', async () => {
    const { openResult, request, redirectTo } = setup((_p, opts) =>
      opts.method === 'POST'
        ? { structured: { house: {} }, status: 'converted', projectId: 'project-id' }
        : { revision: 'current' },
    )
    const page = await openResult({ token: ticket })
    expect(request.mock.calls.map(([p]) => p)).toEqual([
      `/need-leads/${ticket}`,
      `/need-leads/${ticket}/structure`,
    ])
    expect(lastData(request)).toEqual({ revision: 'current' })
    expect(page.data).toMatchObject(
      kv('submitted=true|editingSubmission=false|projectId=project-id'),
    )
    await page.submit()
    expect(request).toHaveBeenCalledTimes(2)
    page.goBack()
    expect(redirectTo).toHaveBeenCalledWith({ url: `/pages/need/index?detail=1&token=${ticket}` })
  })

  it('retries the exact quantity change, retains other quantities and updates the confirmed revision', async () => {
    const row = { deviceType: 'curtain-track', qty: 2, editable: true }
    const structReply = (qty: number, eq: number, total: number, extra?: Reply) => ({
      structured: { devices: [{ ...row, qty }], maxDeviceQuantity: 1000 },
      pricing: { totals: { equipment: eq, total }, pendingPrice: [] },
      ...extra,
    })
    const pending = deferred<Reply>()
    const { openResult, request, storage } = setup((path) =>
      path.endsWith('/structure')
        ? structReply(2, 100, 200, { deviceEdits: { 'switch-2': 3 } })
        : pending.promise,
    )
    putDraft(storage, `token=${ticket}|revision=current|confirmed=#1|change=#1`, { house: {} })
    const page = await openResult()
    const click = ds({ type: row.deviceType, delta: -1 })
    const save = page.adjustQuantity(click)
    expect([page.adjustQuantity(click), page.data.savingQuantity]).toEqual([undefined, true])
    pending.resolve({})
    await save
    expect(page.data.quantityError).toBeTruthy()
    const firstWrite = request.mock.lastCall
    request.mockResolvedValueOnce(structReply(1, 50, 100, { revision: 'new-revision' }))
    await page.retryQuantity()
    expect(request.mock.lastCall).toEqual(firstWrite)
    expect(lastData(request)).toMatchObject(
      kv('revision=current|includeEstimate=true', {
        answers: { deviceEdits: { 'switch-2': 3, 'curtain-track': 1 } },
      }),
    )
    expect(page.data).toMatchObject(
      kv('quantityError=|revision=new-revision', { fee: { totalText: '¥100' } }),
    )
    expect(storage.get(storageKey)).toMatchObject({
      revision: 'new-revision',
      answers: { house: {}, deviceEdits: { 'switch-2': 3, 'curtain-track': 1 } },
    })
  })

  it('requires a valid phone before a new submission and keeps the old estimate on input error', async () => {
    const { openResult, request, toast } = setup((path) =>
      path.endsWith('/submit')
        ? { projectId: 'project-id', revision: 'after-submit' }
        : { structured: { house: {} } },
    )
    const page = await openResult()
    for (const value of ['', '123', '00012345678']) {
      setPhone(page, value)
      await page.submit()
    }
    expect(request).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenLastCalledWith('请输入有效的 11 位手机号')
    expect(page.data.result).not.toBeNull()
    setPhone(page, '13812345678')
    await page.submit()
    expect(page.data).toMatchObject(
      kv('submitted=true|editingSubmission=false|revision=after-submit'),
    )
  })
})
