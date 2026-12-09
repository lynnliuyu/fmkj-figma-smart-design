const { request, toast } = require('../../utils/request')
const { clearOwnerNeedToken, ownerNeedToken, ownerShare, isOwner } = require('../../utils/identity')
const { feeView, yuan } = require('../../utils/format')
const { syncTabBar } = require('../../utils/tabbar-sync')

const SYNC_KEY = 'fmkj_need_draft_v2'
const installRows = (pricing) => (pricing?.install || []).map((item) => ({
  ...item, unitPriceText: yuan(item.unitPrice), amountText: yuan(item.subtotal),
}))

/** 需求清单 + 估算 + 提交草稿（issue #194） */
Page({
  data: {
    token: '',
    ownerTab: false,
    noDraft: false,
    install: [],
    revision: '',
    loading: true,
    loadError: '',
    needsSave: false,
    expired: false,
    result: null,
    pricing: null,
    fee: null,
    copyingTpwdId: '',
    savingQuantity: false,
    quantityError: '',
    submitting: false,
    submitted: false,
    converted: false,
    editingSubmission: false,
    loadingContact: false,
    projectId: null,
    phone: '',
    community: '',
  },

  onLoad(options) {
    // Tokens and revisions use URL-safe characters and require no extra decoding.
    const token = options?.token || ''
    const ownerTab = options?.tab === '1' && isOwner()
    this.setData({ token, revision: options?.revision || '', ownerTab })
    if (ownerTab && !token) {
      this.setData({ loading: false, noDraft: true })
      return
    }
    return this.load()
  },

  onShow() {
    if (!this.data.ownerTab) return
    syncTabBar(this)
    const token = ownerNeedToken()
    if (token && token !== this.data.token) {
      this.setData({ token, revision: '', noDraft: false })
      return this.load()
    }
  },

  onShareAppMessage: ownerShare,

  onUnload() {
    if (this._draftChanged) this.getOpenerEventChannel?.()?.emit('needDraftChanged', this._submittedRevision)
  },

  hasConfirmedAnswers() {
    const { token, revision } = this.data
    if (!token || !revision) return false
    const draft = wx.getStorageSync(SYNC_KEY)
    return !draft || draft.token !== token || (
      draft.revision === revision && !draft.pending && draft.confirmed === draft.change
    )
  },

  showStaleAnswers() {
    this._draftChanged = true
    this._submittedRevision = ''
    this.setData({
      loading: false,
      result: null,
      pricing: null,
      fee: null,
      needsSave: true,
      loadError: '请返回保存最新答案，再重新生成清单。',
    })
  },

  async load() {
    const { token } = this.data
    if (!token) return this.showStaleAnswers()
    this.setData({ loading: true, loadError: '', needsSave: false, expired: false, result: null, pricing: null, fee: null })
    const path = '/need-leads/' + encodeURIComponent(token)
    try {
      if (!this.data.revision) {
        const draft = await request(path, { auth: false, silent: true })
        if (!draft.revision) throw new Error('服务器未返回草稿版本')
        this.setData({ revision: draft.revision })
      }
      if (!this.hasConfirmedAnswers()) return this.showStaleAnswers()
      const data = await request(path + '/structure', {
        method: 'POST',
        auth: false,
        silent: true,
        data: { revision: this.data.revision },
      })
      if (!this.hasConfirmedAnswers()) return this.showStaleAnswers()
      this._deviceEdits = data.deviceEdits || {}
      const submitted = data.status === 'submitted' || (data.status === 'converted' && Boolean(data.projectId))
      this.setData({
        result: data.structured, pricing: data.pricing, fee: feeView(data.pricing), loading: false,
        install: installRows(data.pricing),
        submitted, converted: data.status === 'converted', projectId: data.projectId || null, editingSubmission: false,
      })
    } catch (error) {
      if (error.code === 'DRAFT_CHANGED') return this.showStaleAnswers()
      if (error.status === 404) return this.showExpired()
      this.setData({ loading: false, loadError: '清单生成失败，已保留你的答案，可重试。' })
    }
  },

  showExpired() {
    clearOwnerNeedToken(this.data.token)
    this._draftChanged = true
    this._submittedRevision = ''
    this.setData({ loading: false, result: null, expired: true, loadError: '需求单已失效。返回填写后可以重新保存。' })
  },

  retryLoad() {
    if (!this.data.loading) return this.load()
  },

  adjustQuantity(event) {
    const { result, submitting, savingQuantity, quantityError } = this.data
    if (!result || submitting || savingQuantity || quantityError) return
    const { type, delta } = event.currentTarget.dataset
    const row = result.devices.find((item) => item.deviceType === type && item.editable)
    if (!row || (Number(delta) !== -1 && Number(delta) !== 1)) return
    const qty = Math.max(0, Math.min(result.maxDeviceQuantity, row.qty + Number(delta)))
    if (qty === row.qty) return
    return this.saveQuantity(Object.assign({}, this._deviceEdits, { [type]: qty }))
  },

  retryQuantity() {
    if (this._pendingEdits && !this.data.savingQuantity) return this.saveQuantity(this._pendingEdits)
  },

  async saveQuantity(deviceEdits) {
    if (!this.hasConfirmedAnswers()) return this.showStaleAnswers()
    const { token, revision } = this.data
    this._pendingEdits = deviceEdits
    this.setData({ savingQuantity: true, quantityError: '' })
    try {
      const saved = await request('/need-leads', {
        method: 'POST', auth: false, silent: true,
        data: { token, revision, includeEstimate: true, syncProject: this.data.converted, answers: { deviceEdits } },
      })
      if (!saved.revision || !saved.structured || !saved.pricing) throw new Error('未收到估算结果')
      const draft = wx.getStorageSync(SYNC_KEY)
      if (draft?.token === token && draft.revision === revision && !draft.pending && draft.confirmed === draft.change) {
        wx.setStorageSync(SYNC_KEY, { ...draft, revision: saved.revision, answers: { ...draft.answers, deviceEdits } })
      }
      this._deviceEdits = deviceEdits
      this._pendingEdits = null
      this._draftChanged = true
      this._submittedRevision = saved.revision
      this.setData({ revision: saved.revision, result: saved.structured, pricing: saved.pricing, fee: feeView(saved.pricing),
        install: installRows(saved.pricing),
      })
    } catch (error) {
      if (error.code === 'DRAFT_CHANGED') return this.showStaleAnswers()
      if (error.status === 404) return this.showExpired()
      this.setData({ quantityError: '数量更新未确认，请重试。' })
    } finally {
      this.setData({ savingQuantity: false })
    }
  },

  onCommunityInput(e) {
    this.setData({ community: e.detail.value })
  },

  onPhoneInput(e) {
    this.setData({ phone: e.detail.value })
  },

  async editSubmission() {
    const { projectId, token, loadingContact } = this.data
    if (loadingContact) return
    if (!projectId) {
      this.setData({ editingSubmission: true })
      return
    }
    this.setData({ loadingContact: true })
    try {
      const { contact } = await request('/owner/project/' + encodeURIComponent(projectId) + '?contact=1', {
        auth: false, silent: true, headers: { Authorization: 'Bearer ' + token },
      })
      this.setData({ phone: contact?.phone || '', community: contact?.community || '', editingSubmission: true })
    } catch (error) {
      toast(error.message || '未能读取联系方式，请重试')
    } finally {
      this.setData({ loadingContact: false })
    }
  },

  async submit() {
    const { submitting, submitted, editingSubmission, result, token, revision, community } = this.data
    if (submitting || this.data.savingQuantity || this.data.quantityError || (submitted && !editingSubmission) || !result) return
    if (!this.hasConfirmedAnswers()) return this.showStaleAnswers()
    const phone = this.data.phone.trim()
    if (!/^1[3-9]\d{9}$/.test(phone)) return toast('请输入有效的 11 位手机号')
    this.setData({ submitting: true })
    try {
      const res = await request('/need-leads/' + encodeURIComponent(this.data.token) + '/submit', {
        method: 'POST',
        auth: false,
        silent: true,
        data: { revision, phone, community },
      })
      this._draftChanged = true
      this._submittedRevision = res.revision
      const draft = wx.getStorageSync(SYNC_KEY)
      if (draft?.token === token && draft.revision === revision && !draft.pending && res.revision) {
        wx.setStorageSync(SYNC_KEY, { ...draft, revision: res.revision })
      }
      this.setData({ submitted: true, converted: true, editingSubmission: false, projectId: res.projectId, revision: res.revision || revision })
      toast('已提交给顾问')
    } catch (error) {
      if (error.code === 'DRAFT_CHANGED') this.showStaleAnswers()
      else if (error.status === 404) this.showExpired()
      else toast(error.message || '提交失败，请稍后再试')
    } finally {
      this.setData({ submitting: false })
    }
  },

  modifyNeed() {
    if (this.data.loading || this.data.submitting || this.data.savingQuantity || this.data.quantityError) return
    const token = this.data.token
    if (!token) return this.goBack()
    wx.navigateTo({
      url: '/pages/need/index?detail=1&from=result&token=' + encodeURIComponent(token),
      events: { needDetailsSaved: (revision) => {
        this._draftChanged = true
        this._submittedRevision = revision
        this.setData({ revision })
        this.load()
      } },
    })
  },

  async copyTaobaoTpwd(e) {
    const productId = String(e?.currentTarget?.dataset?.productId || '').trim()
    if (!productId || this.data.copyingTpwdId) return
    this.setData({ copyingTpwdId: productId })
    try {
      const data = await request('/products/' + encodeURIComponent(productId) + '/tb-tpwd', {
        auth: false,
        silent: true,
      })
      const tpwd = data && typeof data.tpwd === 'string' ? data.tpwd.trim() : ''
      if (!tpwd) {
        toast('暂未获取到有效淘口令，请稍后再试')
        return
      }
      await new Promise((resolve, reject) => {
        wx.setClipboardData({
          data: tpwd,
          success: () => {
            wx.showToast({
              title: '已复制淘口令，打开手机淘宝即可查看同款',
              icon: 'none',
              duration: 2800,
            })
            resolve()
          },
          fail: reject,
        })
      })
    } catch (error) {
      toast(error?.message || '获取淘口令失败，请稍后再试')
    } finally {
      this.setData({ copyingTpwdId: '' })
    }
  },

  goBack() {
    const pages = getCurrentPages()
    const token = this.data.expired ? '' : this.data.token
    const url = '/pages/need/index' + (token ? '?detail=1&token=' + encodeURIComponent(token) : '')
    if (this.data.ownerTab) return wx.navigateTo({ url })
    const openNeed = () => wx.redirectTo({ url })
    if (pages[pages.length - 2]?.route === 'pages/need/index') wx.navigateBack({ fail: openNeed })
    else openNeed()
  },
})
