const { absUrl, request, toast } = require('../../utils/request')
const { clearOwnerNeedToken, ownerShare } = require('../../utils/identity')

const TOKEN_KEY = 'fmkj_need_token'
const DRAFT_KEY = 'fmkj_need_answers'
const SYNC_KEY = 'fmkj_need_draft_v2'

const DEFAULT_ANSWERS = {
      house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: null, stage: 'rough' },
      lighting: { design: 'main', color: 'warm' },
      level: { tier: 'light', prefer: 'mixed' },
      security: { camera: 'none', sensors: [] },
      panels: { screenSwitch: false, centralScreen: 'none', lock: false },
      scenes: [],
      ecosystem: { primary: 'mijia' },
      sceneCards: [],
      budgetBand: null,
}
function displayedAnswers(answers) {
  return {
    ...DEFAULT_ANSWERS,
    ...answers,
    house: { ...DEFAULT_ANSWERS.house, ...answers.house },
    lighting: { ...DEFAULT_ANSWERS.lighting, ...answers.lighting },
    security: { ...DEFAULT_ANSWERS.security, ...answers.security },
  }
}

const ENTRIES = [
  { key: 'scene', label: '按场景', detail: '比如回家自动亮灯、早上自动开窗帘。', steps: ['scene', 'house', 'lighting', 'security'] },
  { key: 'budget', label: '按预算', detail: '先说可接受的花费，再补充户型和用途。', steps: ['budget', 'house', 'scene'] },
  { key: 'wizard', label: '分步问卷', detail: '从几室几厅开始，逐项选灯光、安防和控制方式。' },
]

const PAGE_DETAILS = {
  scene: { title: '你想让家帮你做什么？', hint: '比如晚上回家自动开玄关灯，或出门一键关灯。可多选，没想好可以跳过。' },
  budget: { title: '这套房子大概想花多少？', hint: '选能接受的设备和安装花费。目录没价格的设备会单列，没定预算可先跳过。' },
}

const QUANTITIES = [
  { key: 'curtain-track', label: '窗帘电机', unit: '套' },
  { key: 'switch-2', label: '普通开关', unit: '个' },
  { key: 'screen-switch', label: '带屏开关', unit: '个' },
  { key: 'ambient-light-strip', label: '灯带', unit: '米' },
  { key: 'smart-downlight', label: '筒灯', unit: '个' },
]

const TOGGLES = [{ value: 'auto', label: '按推荐' }, { value: 'yes', label: '需要' }, { value: 'no', label: '暂不需要' }]
const HVAC = [
  { value: 'auto', label: '待确认' }, { value: 'none', label: '暂不需要' },
  { value: 'ac', label: '空调' }, { value: 'heating', label: '地暖' }, { value: 'both', label: '空调和地暖' },
]

/** 需求小助手：三条入口（场景/预算/问卷）写同一份 answers（issue #194） */
Page({
  data: {
    catalog: null,
    failedAssets: {},
    entries: ENTRIES,
    entry: '',
    detail: false,
    detailUnavailable: false,
    basis: null,
    quantityFields: [],
    controlFields: [],
    step: 0,
    answers: DEFAULT_ANSWERS,
    steps: [],
    saving: false,
    opening: false,
    saveMessage: '',
    saveFailed: false,
    draftConflict: false,
    loading: true,
    catalogError: false,
    restoring: false,
  },

  onLoad(options) {
    this._fromChooser = !options?.entry && options?.detail !== '1'
    this.startFlow(options)
  },

  startFlow(options) {
    const entry = ENTRIES.find((item) => item.key === options?.entry)
    const detail = options?.detail === '1' && Boolean(options?.token)
    if (!detail && !entry) return
    this._detail = detail
    this._returnToResult = options?.from === 'result'
    this.setData({ entry: entry?.key || '', detail, step: 0, fromChooser: Boolean(this._fromChooser) })
    if (detail) wx.setNavigationBarTitle({ title: '修改需求' })
    const token = typeof options?.token === 'string' ? options.token : ''
    const stored = wx.getStorageSync(SYNC_KEY)
    const legacy = wx.getStorageSync(DRAFT_KEY)
    const localToken = stored ? stored.token : wx.getStorageSync(TOKEN_KEY)
    const hasLegacyAnswers = legacy && typeof legacy === 'object'
    this._draft = token && token !== localToken ? {
      answers: this.data.answers,
      token,
      revision: '',
      change: 0,
      confirmed: -1,
      pending: null,
    } : stored || {
      answers: Object.assign({}, this.data.answers, hasLegacyAnswers ? legacy : {}),
      token: localToken || '',
      revision: '',
      change: hasLegacyAnswers ? 1 : 0,
      confirmed: -1,
      pending: null,
    }
    this._source = entry?.key
    this.setData({ answers: displayedAnswers(this._draft.answers) })
    this.showSaveStatus()
    if (detail || (this._draft.token && !this._draft.pending && (!this._draft.revision || (token && this.isSaved())))) {
      this.startRestore()
    }
    this.loadCatalog()
  },

  onShareAppMessage: ownerShare,

  startRestore() {
    const draft = this._draft
    const replaceAnswers = this.isSaved() || draft.change === 0
    this.setData({ restoring: true })
    this._restoring = this.restoreFromServer(replaceAnswers).catch((error) => {
      if (this._closed) return
      if (this._detail) this.setData({ detailUnavailable: true })
      else if (error.status === 404) this.resetExpiredDraft()
      this.showSaveError(error)
    }).finally(() => {
      if (!this._closed) this.setData({ restoring: false })
    })
  },

  onUnload() {
    this._closed = true
    clearTimeout(this._saveTimer)
  },

  async restoreFromServer(replaceAnswers = this._draft.change === 0) {
    const draft = this._draft
    const change = draft.change
    const data = await request('/need-leads/' + encodeURIComponent(draft.token), { auth: false, silent: true })
    if (this._closed) return
    if (!data?.revision) throw new Error('服务器未返回草稿版本，请重试')
    this._source = this._detail ? data.source || undefined : this._source
    this._converted = data.status === 'converted'
    if (this._detail) {
      const estimate = await request('/need-leads/' + encodeURIComponent(draft.token) + '/structure', {
        method: 'POST', auth: false, silent: true, data: { revision: data.revision },
      })
      if (this._closed) return
      this._basis = estimate.structured
      this.setData({ basis: this._basis, detailUnavailable: false })
    }
    draft.revision = data.revision
    if (replaceAnswers && draft.change === change) {
      draft.answers = this._detail ? data.answers || {} : { ...draft.answers, ...data.answers }
      draft.confirmed = draft.change
      this.setData(Object.assign({ answers: displayedAnswers(draft.answers) }, this.buildView(draft.answers, this.data.catalog)))
    }
    this.persistDraft()
    this.showSaveStatus()
  },

  async loadCatalog() {
    if (this._loadingCatalog) return
    this._loadingCatalog = true
    this.setData({ loading: true, catalogError: false })
    try {
      const data = await request('/need-leads/catalog', { auth: false, silent: true })
      const options = data.options || {}
      for (const key of ['lightingDesigns', 'lightingColors']) {
        options[key] = (options[key] || []).map((option) => ({
          ...option,
          assetUrl: option.alt && /^\/need-assets\/[a-z0-9.-]+$/.test(option.asset) ? absUrl(option.asset) : '',
        }))
      }
      const entry = ENTRIES.find((item) => item.key === this.data.entry)
      const allSteps = [...(data.steps || []), ...Object.entries(PAGE_DETAILS).map(([key, value]) => ({ key, ...value }))]
      const steps = entry?.steps ? entry.steps.map((key) => allSteps.find((item) => item.key === key)) : data.steps || []
      this.setData(Object.assign(
        { catalog: { ...data, options }, steps, loading: false },
        this.buildView(this._draft.answers, { options }),
      ))
    } catch (e) {
      this.setData({ loading: false, catalogError: true })
    } finally {
      this._loadingCatalog = false
    }
  },

  switchEntry(e) {
    if (this.data.entry) return
    const entry = ENTRIES.find((item) => item.key === e.currentTarget.dataset.key)
    if (!entry) return
    if (!this._draft) this.startFlow({ entry: entry.key })
    else {
      this._source = entry.key
      this.setData({ entry: entry.key, step: 0 })
      this.loadCatalog()
    }
  },

  // ── 场景入口 ───────────────────────────────────────────────
  toggleSceneCard(e) {
    const v = e.currentTarget.dataset.value
    const list = (this.data.answers.sceneCards || []).slice()
    const i = list.indexOf(v)
    if (i >= 0) list.splice(i, 1)
    else list.push(v)
    this.setAnswer('sceneCards', list)
  },

  onLightingAssetError(e) {
    const assetUrl = e.currentTarget.dataset.url
    this.setData({ failedAssets: { ...this.data.failedAssets, [assetUrl]: true } })
  },

  pickLighting(e) {
    const { field, value } = e.currentTarget.dataset
    const lighting = Object.assign({}, this.data.answers.lighting, { [field]: value })
    this.setAnswer('lighting', lighting)
  },

  // ── 预算入口 ───────────────────────────────────────────────
  pickBudget(e) {
    this.setAnswer('budgetBand', e.currentTarget.dataset.value)
  },

  // ── 问卷入口 ───────────────────────────────────────────────
  nextStep() {
    const last = Math.max(0, (this.data.steps || []).length - 1)
    this.setData({ step: Math.min(this.data.step + 1, last) }, () => wx.pageScrollTo({ scrollTop: 0, duration: 0 }))
  },
  prevStep() {
    const { step, fromChooser } = this.data
    const next = step === 0 && fromChooser ? { entry: '' } : { step: Math.max(step - 1, 0) }
    this.setData(next, () => wx.pageScrollTo({ scrollTop: 0, duration: 0 }))
  },
  pickHouse(e) {
    const { field, value } = e.currentTarget.dataset
    const house = Object.assign({}, this.data.answers.house)
    house[field] = field === 'area' || field === 'bedrooms' || field === 'livingRooms' ? Number(value) : value
    this.setAnswer('house', house)
  },
  onAreaInput(e) {
    const house = Object.assign({}, this.data.answers.house, { area: Number(e.detail.value) || null })
    this.setAnswer('house', house)
  },
  pickTier(e) {
    this.setAnswer('level', Object.assign({}, this.data.answers.level, { tier: e.currentTarget.dataset.value }))
  },
  pickHabit(e) {
    this.setAnswer('level', Object.assign({}, this.data.answers.level, { prefer: e.currentTarget.dataset.value }))
  },
  pickCamera(e) {
    this.setAnswer('security', Object.assign({}, this.data.answers.security, { camera: e.currentTarget.dataset.value, cameraConfirmed: true }))
  },
  toggleSensor(e) {
    const v = e.currentTarget.dataset.value
    const list = (this.data.answers.security.sensors || []).slice()
    const i = list.indexOf(v)
    if (i >= 0) list.splice(i, 1)
    else list.push(v)
    this.setAnswer('security', Object.assign({}, this.data.answers.security, { sensors: list }))
  },
  togglePanel(e) {
    const v = e.currentTarget.dataset.value
    const panels = Object.assign({}, this.data.answers.panels)
    panels[v] = !panels[v]
    this.setAnswer('panels', panels)
  },
  pickCentral(e) {
    this.setAnswer('panels', Object.assign({}, this.data.answers.panels, { centralScreen: e.currentTarget.dataset.value }))
  },
  toggleScene(e) {
    const v = e.currentTarget.dataset.value
    const list = (this.data.answers.scenes || []).slice()
    const i = list.indexOf(v)
    if (i >= 0) list.splice(i, 1)
    else list.push(v)
    this.setAnswer('scenes', list)
  },
  pickEcosystem(e) {
    this.setAnswer('ecosystem', { primary: e.currentTarget.dataset.value })
  },

  pickControl(e) {
    const { key, value } = e.currentTarget.dataset
    const controls = { ...this.data.answers.controls }
    if (value === 'auto') delete controls[key]
    else controls[key] = key === 'hvac' ? value : value === 'yes'
    this.setAnswer('controls', controls)
  },

  onQuantityInput(e) {
    const { key } = e.currentTarget.dataset
    const quantity = e.detail.value.trim()
    if (quantity && !/^\d{1,4}$/.test(quantity)) return
    const edits = { ...this.data.answers.deviceEdits }
    if (quantity) edits[key] = Math.min(1000, Number(quantity))
    else delete edits[key]
    this.setAnswer('deviceEdits', edits)
  },

  /**
   * 把「哪些选项已选中」预计算成布尔/子数组。
   * WXML 表达式不支持调用 indexOf，直接在模板里比较会永远得到 false（#229 首轮就栽在这）。
   */
  buildView(answers, catalog) {
    const options = (catalog && catalog.options) || {}
    const sceneCards = answers.sceneCards || []
    const sensors = (answers.security && answers.security.sensors) || []
    const camera = answers.security && answers.security.camera
    const cameraConfirmed = Boolean(answers.security && answers.security.cameraConfirmed)
    const mark = (list, chosen) => list.map((item) => ({ ...item, selected: chosen.includes(item.value) }))
    return {
      quantityFields: QUANTITIES.map((field) => {
        const actual = this._basis?.devices?.find((device) => device.deviceType === field.key)?.qty || 0
        const edited = answers.deviceEdits?.[field.key]
        return { ...field, value: edited ?? '', recommendation: actual + ' ' + field.unit }
      }),
      controlFields: [
        { key: 'hvac', label: '暖通控制', hint: '比如到家前开空调。选型和安装费用由顾问确认。', choices: HVAC, current: answers.controls?.hvac || 'auto' },
        ...[
          { key: 'voice', label: '语音控制', hint: '比如对音箱说「关客厅灯」。' },
          { key: 'curtain', label: '窗帘控制', hint: '比如早上定时拉开卧室窗帘。' },
        ].map((item) => ({
          ...item, choices: TOGGLES,
          current: answers.controls?.[item.key] === undefined ? 'auto' : answers.controls[item.key] ? 'yes' : 'no',
          recommendation: this._basis?.controlBasis?.[item.key] ? '当前估算已配置' : '当前估算未配置',
        })),
      ],
      sceneCardsView: mark(options.sceneCards || [], sceneCards),
      selectedSceneCards: (options.sceneCards || []).filter((item) => sceneCards.includes(item.value)),
      scenesView: mark(options.scenes || [], answers.scenes || []),
      camerasView: mark(options.cameras || [], cameraConfirmed && camera !== 'none' ? [camera] : (camera === 'none' && cameraConfirmed ? ['none'] : [])),
      sensorsView: mark(options.sensors || [], sensors),
      selectedSensors: (options.sensors || []).filter((item) => sensors.includes(item.value)),
    }
  },

  setAnswer(key, value) {
    const draft = this._draft
    draft.answers = Object.assign({}, draft.answers, { [key]: value })
    draft.change += 1
    this.setData(Object.assign({ answers: displayedAnswers(draft.answers) }, this.buildView(draft.answers, this.data.catalog)))
    this.persistDraft()
    if (!this.data.draftConflict) {
      this.showSaveStatus()
      if (!this._detail) this.saveDebounced()
    }
  },

  persistDraft() {
    wx.setStorageSync(SYNC_KEY, this._draft)
  },

  resetExpiredDraft() {
    const draft = this._draft
    const stored = wx.getStorageSync(SYNC_KEY)
    const keepLocalDraft = stored?.token && stored.token !== draft.token && draft.change === 0
    clearOwnerNeedToken(draft.token)
    Object.assign(draft, { token: '', revision: '', pending: null, confirmed: -1 })
    if (!keepLocalDraft) this.persistDraft()
    this.showSaveStatus()
  },

  isSaved() {
    const { revision, pending, confirmed, change } = this._draft
    return Boolean(revision && !pending && confirmed === change)
  },

  showSaveStatus() {
    const draft = this._draft
    const message = this._detail
      ? (draft.change !== draft.confirmed ? '修改已保留在本机，保存后重算' : '')
      : this.isSaved() ? '已同步到服务器' : draft.change > 0 ? '已保留在本机，待同步' : ''
    this.setData({ saveMessage: message, saveFailed: false, draftConflict: false })
  },

  showSaveError(error) {
    if (this._closed) return
    const conflict = error?.code === 'DRAFT_CHANGED'
    const reason = conflict ? '另一处已更新。用本机答案重试将覆盖服务端草稿。' : error?.message || '保存未完成，请重试'
    this.setData({ saveMessage: reason, saveFailed: true, draftConflict: conflict })
  },

  saveDebounced() {
    clearTimeout(this._saveTimer)
    this._saveTimer = setTimeout(() => {
      if (!this.data.opening && !this._retrying) this.save()
    }, 600)
  },

  save() {
    if (this._saving) return this._saving
    if (this.isSaved()) return Promise.resolve(true)
    this.setData({ saving: true })
    this._saving = this.saveDraft().catch((error) => {
      if (this._detail || error.status !== 404 || this._closed) throw error
      this.resetExpiredDraft()
      return this.saveDraft()
    }).then(
      () => {
        if (!this._closed) {
          this.showSaveStatus()
          if (!this._detail && !this.isSaved() && !this.data.opening) this.saveDebounced()
        }
        return true
      },
      (error) => {
        this.showSaveError(error)
        return false
      },
    ).finally(() => {
      this._saving = null
      if (!this._closed) this.setData({ saving: false })
    })
    return this._saving
  },

  async saveDraft() {
    const draft = this._draft
    if (this._restoring) {
      const restoring = this._restoring
      this._restoring = null
      await restoring
    }
    if (this._closed || this.isSaved()) return
    if (!draft.token) {
      const ticket = await request('/need-leads', { auth: false, silent: true })
      if (this._closed) return
      draft.token = ticket.token
    } else if (!draft.revision && !draft.pending) {
      await this.restoreFromServer()
      if (this._closed || this.isSaved()) return
    }

    // Persist the exact payload before sending. After a lost acknowledgement, replay it first.
    draft.pending ||= { change: draft.change, answers: draft.answers, source: this._source, ...(this._detail && this._converted ? { syncProject: true } : {}) }
    const pending = draft.pending
    this.persistDraft()
    const saved = await request('/need-leads', {
      method: 'POST',
      auth: false,
      silent: true,
      data: { token: draft.token, revision: draft.revision, source: pending.source, answers: pending.answers, syncProject: pending.syncProject },
    })
    if (this._closed) return
    if (!saved?.revision) throw new Error('服务器未确认保存，请重试')
    draft.revision = saved.revision
    draft.confirmed = pending.change
    draft.pending = null
    this.persistDraft()
  },

  async retrySave() {
    if (this._retrying || this._saving || this.data.opening) return
    if (this.data.detailUnavailable) return this.startRestore()
    this._retrying = true
    try {
      if (this.data.draftConflict) {
        await this.restoreFromServer(false).catch((error) => {
          if (error.status !== 404 || this._closed) throw error
          this.resetExpiredDraft()
        })
        if (this._closed) return
        this._draft.pending = null
        this._draft.confirmed = -1
        this.persistDraft()
      }
      await this.save()
    } catch (error) {
      this.showSaveError(error)
    } finally {
      this._retrying = false
    }
  },

  refreshSavedDraft(revision) {
    if (this._closed || !this.isSaved()) return
    if (revision) {
      const saved = wx.getStorageSync(SYNC_KEY)
      if (saved?.token === this._draft.token && saved.revision === revision && saved.answers?.deviceEdits) {
        this._draft.answers = { ...this._draft.answers, deviceEdits: saved.answers.deviceEdits }
        this.setData({ answers: displayedAnswers(this._draft.answers) })
      }
      this._draft.revision = revision
      this.persistDraft()
      return
    }
    this._draft.revision = ''
    this._draft.change = 0
    this._draft.confirmed = -1
    this.persistDraft()
    this.startRestore()
  },

  async openResult() {
    if (this.data.opening || this._retrying || this.data.draftConflict || this.data.restoring || this.data.detailUnavailable) return
    clearTimeout(this._saveTimer)
    this.setData({ opening: true })
    try {
      // At most one pending snapshot and one follow-up containing the latest edits.
      for (let attempt = 0; attempt < 2 && !this.isSaved(); attempt += 1) {
        if (!(await this.save()) || this._closed) return
      }
      if (!this.isSaved()) {
        this.showSaveError(new Error('答案刚有更新，请再试一次'))
        return
      }
      const { token, revision } = this._draft
      const url = '/pages/need-result/index?token=' + encodeURIComponent(token) + '&revision=' + encodeURIComponent(revision)
      if (this._detail && this._returnToResult) {
        this.getOpenerEventChannel()?.emit('needDetailsSaved', revision)
        wx.navigateBack({ fail: () => wx.redirectTo({ url }) })
      } else if (this._detail) wx.redirectTo({ url })
      else await new Promise((resolve) => wx.navigateTo({
        url,
        events: { needDraftChanged: (revision) => this.refreshSavedDraft(revision) },
        fail: () => toast('无法打开清单，请重试'),
        complete: resolve,
      }))
    } finally {
      if (!this._closed) this.setData({ opening: false })
    }
  },
})
