const { api, toast } = require('../../utils/request')
const { requireLogin } = require('../../utils/auth')
const {
  PROCUREMENT_OPTIONS,
  INSTALL_CATEGORY_OPTIONS,
  WARRANTY_OPTIONS,
} = require('../../utils/planner-options')

Page({
  data: {
    projectId: '',
    loading: true,
    submitting: false,
    draft: null,
    procurementOptions: PROCUREMENT_OPTIONS,
    categoryOptions: INSTALL_CATEGORY_OPTIONS,
    warrantyOptions: WARRANTY_OPTIONS,
    selectedMap: {},
    form: {
      procurementMode: 'self_buy',
      includeFirstCommissioning: true,
      warrantyPeriod: '1y',
      city: '',
      district: '',
      areaSqm: '',
      budgetYuan: '',
      expectedSchedule: '',
      notes: '',
      contactName: '',
      contactPhone: '',
      contactWechat: '',
    },
  },

  onLoad(query) {
    const projectId = (query && query.projectId) || ''
    this.setData({ projectId })
  },

  onShow() {
    if (!requireLogin()) return
    this.loadDraft()
  },

  async loadDraft() {
    if (!this.data.projectId) {
      this.setData({ loading: false })
      return
    }
    try {
      const res = await api.get('/install-orders', { draftProjectId: this.data.projectId }, { silent: true })
      const draft = res && res.draft
      if (draft) {
        const selectedMap = {}
        ;(draft.suggestedCategories || []).forEach((k) => {
          selectedMap[k] = true
        })
        if (!Object.keys(selectedMap).length) {
          selectedMap.switches = true
          selectedMap.lighting = true
        }
        this.setData({
          loading: false,
          draft,
          selectedMap,
          'form.contactName': this.data.form.contactName || draft.defaultContactName || '',
        })
      } else {
        this.setData({ loading: false })
      }
    } catch (err) {
      this.setData({ loading: false })
      toast((err && err.message) || '未能读取方案概况')
    }
  },

  selectProcurement(e) {
    const key = e.currentTarget.dataset.key
    if (key === 'self_buy' || key === 'full_managed') {
      this.setData({ 'form.procurementMode': key })
    }
  },

  toggleCategory(e) {
    const key = e.currentTarget.dataset.key
    if (!key) return
    this.setData({ ['selectedMap.' + key]: !this.data.selectedMap[key] })
  },

  toggleCommissioning(e) {
    this.setData({ 'form.includeFirstCommissioning': Boolean(e.detail.value) })
  },

  selectWarranty(e) {
    const key = e.currentTarget.dataset.key
    if (key) this.setData({ 'form.warrantyPeriod': key })
  },

  onInput(e) {
    const key = e.currentTarget.dataset.key
    if (!key) return
    this.setData({ ['form.' + key]: e.detail.value })
  },

  async submit() {
    if (this.data.submitting) return
    const f = this.data.form
    const categories = Object.keys(this.data.selectedMap).filter((k) => this.data.selectedMap[k])
    if (!this.data.projectId) return toast('缺少关联方案')
    if (!categories.length) return toast('请至少选择一项安装品类')
    if (!f.city.trim() || !f.district.trim()) return toast('请填写城市与区域')
    if (!f.contactName.trim()) return toast('请填写称呼')
    if (!f.contactPhone.trim() && !f.contactWechat.trim()) return toast('请至少填写手机号或微信号')

    const areaNum = Number(f.areaSqm)
    const budgetNum = Number(f.budgetYuan)
    if (!Number.isFinite(budgetNum) || budgetNum < 50 || budgetNum > 500000) {
      return toast('请填写自主心理出价（50–500,000 元）')
    }

    this.setData({ submitting: true })
    try {
      await api.post('/install-orders', {
        projectId: this.data.projectId,
        procurementMode: f.procurementMode,
        installCategories: categories,
        includeFirstCommissioning: f.includeFirstCommissioning,
        warrantyPeriod: f.warrantyPeriod,
        city: f.city.trim(),
        district: f.district.trim(),
        areaSqm: Number.isFinite(areaNum) && areaNum > 0 ? Math.round(areaNum) : null,
        budgetYuan: Math.round(budgetNum),
        expectedSchedule: f.expectedSchedule.trim() || null,
        notes: f.notes.trim() || null,
        contactName: f.contactName.trim(),
        contactPhone: f.contactPhone.trim() || null,
        contactWechat: f.contactWechat.trim() || null,
      })
      getApp().touchData()
      wx.showToast({ title: '需求单已发布', icon: 'success' })
      setTimeout(() => {
        wx.redirectTo({ url: '/pages/install-orders/index' })
      }, 600)
    } catch {
      // 错误已提示
    } finally {
      this.setData({ submitting: false })
    }
  },
})
