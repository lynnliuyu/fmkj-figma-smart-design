const { api, upload, getToken, toast } = require('../../utils/request')
const { ownerNeedToken, ownerShare } = require('../../utils/identity')
const { syncTabBar } = require('../../utils/tabbar-sync')
const {
  DEFAULT_MODULES,
  LIGHTING_OPTIONS,
  MODULE_TOGGLES,
  ECOSYSTEM_OPTIONS,
  TWIN3D_HINT,
} = require('../../utils/planner-options')
const decorate = require('../../utils/decorate')

Page({
  data: {
    loggedIn: false,
    loadingProjects: false,
    uploading: false,
    projectName: '',
    tempImagePath: '',
    modules: { ...DEFAULT_MODULES },
    lightingOptions: LIGHTING_OPTIONS,
    moduleToggles: MODULE_TOGGLES,
    ecosystemOptions: ECOSYSTEM_OPTIONS,
    twin3dHint: TWIN3D_HINT,
    recentProjects: [],
    legacyNeedToken: '',
  },

  onShow() {
    syncTabBar(this)
    const loggedIn = Boolean(getToken())
    const legacyNeedToken = ownerNeedToken()
    const pendingModules = getApp().globalData.pendingModules
    if (pendingModules) {
      getApp().globalData.pendingModules = null
      this.setData({ loggedIn, legacyNeedToken, modules: pendingModules })
    } else {
      this.setData({ loggedIn, legacyNeedToken })
    }
    if (loggedIn) this.loadRecentProjects()
  },

  onShareAppMessage: ownerShare,

  async loadRecentProjects() {
    this.setData({ loadingProjects: true })
    try {
      const d = await api.get('/projects', { status: 'active', page: 1, limit: 4 }, { silent: true })
      const recentProjects = (d.items || []).map(decorate.project)
      this.setData({ recentProjects })
    } catch {
      this.setData({ recentProjects: [] })
    } finally {
      this.setData({ loadingProjects: false })
    }
  },

  onNameInput(e) {
    this.setData({ projectName: e.detail.value || '' })
  },

  selectLighting(e) {
    const key = e.currentTarget.dataset.key
    if (key !== 'no_main_light' && key !== 'main_light') return
    this.setData({ 'modules.lightingMode': key })
  },

  toggleModule(e) {
    const key = e.currentTarget.dataset.key
    if (!key || !(key in this.data.modules)) return
    this.setData({ ['modules.' + key]: !this.data.modules[key] })
  },

  selectEcosystem(e) {
    const key = e.currentTarget.dataset.key
    if (!key) return
    this.setData({ 'modules.ecosystem': key })
  },

  chooseFloorplan() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const file = res.tempFiles && res.tempFiles[0]
        if (!file || !file.tempFilePath) return
        this.setData({ tempImagePath: file.tempFilePath })
      },
      fail: () => {},
    })
  },

  clearFloorplan() {
    this.setData({ tempImagePath: '' })
  },

  async createAndGenerate() {
    if (this.data.uploading) return
    if (!getToken()) {
      getApp().globalData.pendingModules = { ...this.data.modules }
      wx.navigateTo({ url: '/pages/login/index?redirect=' + encodeURIComponent('/pages/plans/index') })
      return
    }
    if (!this.data.tempImagePath) {
      toast('请先拍照或从相册上传户型图')
      return
    }

    this.setData({ uploading: true })
    wx.showLoading({ title: '正在生成 2D 点位…', mask: true })
    try {
      const cleanName = (this.data.projectName || '').trim() || '我的全屋智能方案'
      const created = await api.post('/projects', { name: cleanName })
      const projectId = created && created.id
      if (!projectId) throw new Error('未能创建项目')

      await upload('/projects/' + encodeURIComponent(projectId) + '/sheets?mode=all', this.data.tempImagePath, {
        name: '1F 户型图',
      })

      try {
        await api.put(
          '/planner/' + encodeURIComponent(projectId),
          {
            modules: {
              ...DEFAULT_MODULES,
              securityCamera: true,
              wholeHomeWifi: true,
              electricCurtain: true,
              smartLock: true,
              sensors: true,
              enabledCategories: [
                'lighting',
                'switch',
                'camera',
                'wifi',
                'curtain',
                'lock',
                'sensor',
                'gateway',
              ],
            },
          },
          { silent: true },
        )
      } catch (err) {
        if (err && err.status === 409 && err.code === 'CONFIRM_OVERWRITE_POINTS') {
          const confirmed = await new Promise((resolve) => {
            wx.hideLoading()
            wx.showModal({
              title: '确认覆盖已识别点位',
              content: err.message || '识图已导入点位，是否按全屋智能方案重新布设？',
              confirmText: '确认覆盖',
              cancelText: '保留原图点位',
              success: (r) => resolve(Boolean(r.confirm)),
              fail: () => resolve(false),
            })
          })
          if (confirmed) {
            wx.showLoading({ title: '正在生成 2D 点位…', mask: true })
            await api.put('/planner/' + encodeURIComponent(projectId), {
              modules: { ...DEFAULT_MODULES },
              confirmOverwrite: true,
            })
          }
        } else {
          wx.hideLoading()
          toast((err && err.message) || '生成方案失败，请稍后重试')
          return
        }
      }

      getApp().touchData()
      wx.hideLoading()
      this.setData({ tempImagePath: '', projectName: '' })
      wx.navigateTo({ url: '/pages/planner/index?projectId=' + encodeURIComponent(projectId) })
    } catch {
      wx.hideLoading()
    } finally {
      this.setData({ uploading: false })
    }
  },

  openProject(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({ url: '/pages/planner/index?projectId=' + encodeURIComponent(id) })
  },

  openAllProjects() {
    wx.switchTab({ url: '/pages/projects/index' })
  },

  openNeedWizard() {
    wx.navigateTo({ url: '/pages/need/index' })
  },

  openLegacyList() {
    const token = ownerNeedToken()
    if (!token) return
    wx.navigateTo({ url: '/pages/need-result/index?token=' + encodeURIComponent(token) })
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/index' })
  },
})
