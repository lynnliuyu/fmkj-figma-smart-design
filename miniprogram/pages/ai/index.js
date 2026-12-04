const { api, upload, absUrl, toast } = require('../../utils/request')
const { syncTabBar, setTabBarHidden } = require('../../utils/tabbar-sync')
const { guardVendorPage } = require('../../utils/auth')
const { getMeta } = require('../../utils/meta')
const { relTime } = require('../../utils/format')
const { toHtml } = require('../../utils/markdown')
const { streamNdjson } = require('../../utils/stream')
const { buildMessage, parseStored } = require('../../utils/attachments')
const { openHref } = require('../../utils/route')
const { pickImage } = require('../../utils/pick')
const decorate = require('../../utils/decorate')

/**
 * AI 助手：与网页侧栏共用同一个后端（/ai/chat 流式接口、会话记录、积分）。
 * AI 可以直接新建项目、添加户型图、识别导入点位、智能选型、生成报价和合同；工具结果点一下就能跳到对应页面。
 */
const QUICK_TASKS = [
  {
    title: '新建项目并配置户型',
    desc: '自动创建项目档案，或上传户型图识别房间与点位',
    prompt: '帮我新建一个项目：万科城 3-1201，米家，客户张先生',
  },
  {
    title: '检查全屋点位完整性',
    desc: '逐房间核查开关、灯光、传感器与网关覆盖是否遗漏',
    prompt: '检查当前项目每个房间的点位配置是否完整，列出缺失项和优化建议',
  },
  {
    title: '智能选型并生成报价单',
    desc: '按客户预算档位匹配在售产品型号，直接生成报价',
    prompt: '按标准档为当前项目智能选型，然后生成报价单',
  },
]

const KIND_TEXT = { 'floor-plan': '户型/点位图纸', 'quote-document': '报价单/清单截图', photo: '实景照片', rendering: '效果图', other: '图片' }

/** 附件摘要：图纸显示识别数量与视觉识别进度，其他图片显示视觉判断的类型 */
function uploadSummary(r) {
  const kind = r.imageKind || 'floor-plan'
  if (kind !== 'floor-plan') return '已识别为' + (KIND_TEXT[kind] || '图片') + ' · 发送后视觉看图'
  const sw = r.detectedSwitchCount || 0
  const lt = r.detectedLightCount || 0
  const ar = r.detectedAreaCount || 0
  const counts = sw || lt ? '开关 ' + sw + (lt ? ' · 灯具 ' + lt : '') + (ar ? ' · ' + ar + ' 个房间' : '') : '图纸已就绪（无默认点位）'
  if (r.visionStatus === 'pending') return '正在识别图纸…'
  if (r.visionStatus === 'done') return counts + ' · 已视觉识别'
  if (r.visionStatus === 'failed') return '图纸视觉识别失败'
  if (r.visionStatus === 'unavailable') return '图纸视觉识别暂不可用'
  return counts
}

const pageDef = {
  data: {
    messages: [],
    input: '',
    attachments: [],
    streaming: false,
    credits: 0,
    project: null,
    projects: [],
    conversationId: '',
    conversations: [],
    historyLoading: false,
    historyError: '',
    historyRetryId: '',
    keyboardHeight: 0,
    showHistory: false,
    showProjectSheet: false,
    showTemplateSheet: false,
    templates: [],
    pluginCount: 0,
    quickTasks: QUICK_TASKS,
    aiReady: true,
  },
  pluginIds: [],
  acc: '',
  reasonAcc: '',

  /** 任一抽屉打开时隐藏悬浮 Dock，避免盖住抽屉里的内容 */
  updateTabBar() {
    const d = this.data
    setTabBarHidden(this, d.keyboardHeight > 0 || d.showProjectSheet || d.showTemplateSheet || d.showHistory)
  },


  refreshMeta(force) {
    return getMeta(force)
      .then((m) => {
        this.pluginIds = (m.plugins || []).map((p) => p.id)
        const templates = m.aiTemplates || []
        this.setData({
          aiReady: m.ai,
          templates,
          pluginCount: this.pluginIds.length,
        })
        this.templates = templates
      })
      .catch(() => null)
  },

  onShow() {
    if (!guardVendorPage()) return
    syncTabBar(this)
    this._visible = true
    if (!this.templates) this.refreshMeta(false)
    for (const attachment of this.data.attachments) {
      if (attachment.visionStatus === 'pending' && attachment.mediaId) {
        this.pollRecognition(attachment.id, attachment.mediaId)
      }
    }
    const me = getApp().globalData.me
    if (me) this.setData({ credits: me.aiCredits })
    api
      .get('/me', null, { silent: true })
      .then((u) => {
        getApp().globalData.me = u
        this.setData({ credits: u.aiCredits })
      })
      .catch(() => null)
    const pending = getApp().globalData.pending
    if (pending) {
      getApp().globalData.pending = null
      if (pending.action === 'pick-image') {
        if (pending.project) this.setData({ project: pending.project })
        this.addImage()
      } else if (pending.action === 'bind-project' && pending.project) {
        this.setData({ project: pending.project })
      }
    }
  },

  onHide() {
    this._visible = false
    this.stopRecognition()
    this.setData({ keyboardHeight: 0 })
    this.updateTabBar()
  },

  onUnload() {
    this._visible = false
    this.stopRecognition()
  },

  onKeyboardHeight(e) {
    this.setData({ keyboardHeight: Math.max(0, Number(e.detail.height) || 0) })
    this.updateTabBar()
  },

  onInput(e) {
    this.setData({ input: e.detail.value })
  },
  useQuickTask(e) {
    const prompt = e.currentTarget.dataset.prompt
    if (prompt) this.setData({ input: prompt })
  },
  scrollBottom() {
    wx.pageScrollTo({ scrollTop: 1e6, duration: 120 })
  },

  openTemplateSheet() {
    if (this.data.streaming) return
    this.setData({ showTemplateSheet: true })
  },
  closeTemplateSheet() {
    this.setData({ showTemplateSheet: false })
  },
  selectTemplate(e) {
    const id = e.currentTarget.dataset.id
    const tpl = (this.data.templates || []).find((t) => t.id === id)
    if (!tpl) return
    this.setData({ input: tpl.prompt, showTemplateSheet: false })
    toast('已填入「' + tpl.name + '」模板')
  },

  toggleReasoning(e) {
    const idx = Number(e.currentTarget.dataset.index)
    const msg = this.data.messages[idx]
    if (!msg) return
    this.setData({ ['messages[' + idx + '].reasoningCollapsed']: !msg.reasoningCollapsed })
  },

  /* ---------- 附件 ---------- */

  async addImage() {
    const img = await pickImage()
    if (!img) return
    const id = 'a' + Date.now()
    this.setData({ attachments: this.data.attachments.concat({ id, name: img.name, status: 'uploading', preview: img.path, summary: '上传中…' }) })
    try {
      const r = await upload('/ai/upload', img.path, { name: img.name })
      const sw = r.detectedSwitchCount || 0
      const lt = r.detectedLightCount || 0
      const ar = r.detectedAreaCount || 0
      const summaryText = uploadSummary(r)
      this.setData({
        attachments: this.data.attachments.map((a) =>
          a.id === id
            ? Object.assign({}, a, {
                status: 'ready',
                url: r.url,
                mediaId: r.mediaId,
                detectedPoints: r.detectedPoints || [],
                detectedPointCount: r.detectedPointCount || 0,
                detectedSwitchCount: sw,
                detectedLightCount: lt,
                detectedAreaCount: ar,
                imageKind: r.imageKind || 'floor-plan',
                visionStatus: r.visionStatus || '',
                summary: summaryText,
              })
            : a,
        ),
      })
      if (r.visionStatus === 'pending' && r.mediaId) this.pollRecognition(id, r.mediaId)
    } catch (e) {
      this.setData({ attachments: this.data.attachments.filter((a) => a.id !== id) })
    }
  },
  /** 页面隐藏时暂停，重新进入后继续等待仍保留的附件。 */
  pollRecognition(attId, mediaId) {
    if (!this._visible || !this.data.attachments.some((a) => a.id === attId)) return
    this._recognition ||= new Map()
    if (this._recognition.has(attId)) return
    const poll = { timer: null, rounds: 0 }
    this._recognition.set(attId, poll)
    const schedule = () => {
      poll.timer = setTimeout(async () => {
        let result
        try {
          result = await api.get('/ai/upload', { mediaId }, { silent: true })
        } catch {
          // 短暂网络故障仍在轮询次数内重试。
        }
        if (this._recognition.get(attId) !== poll) return
        if ((!result || result.status === 'pending') && ++poll.rounds < 25) return schedule()
        this.stopRecognition(attId)
        const status = !result || result.status === 'pending' ? 'failed' : result.status
        this.setData({
          attachments: this.data.attachments.map((a) => a.id === attId ? {
            ...a,
            visionStatus: status,
            detectedSwitchCount: result?.detectedSwitchCount || 0,
            detectedLightCount: result?.detectedLightCount || 0,
            summary: uploadSummary({ ...result, visionStatus: status, imageKind: result?.imageKind || a.imageKind }),
          } : a),
        })
      }, 3000)
    }
    schedule()
  },
  stopRecognition(attId) {
    if (!this._recognition) return
    if (attId) {
      clearTimeout(this._recognition.get(attId)?.timer)
      this._recognition.delete(attId)
    } else {
      for (const poll of this._recognition.values()) clearTimeout(poll.timer)
      this._recognition.clear()
    }
  },
  removeAttachment(e) {
    const id = e.currentTarget.dataset.id
    this.stopRecognition(id)
    this.setData({ attachments: this.data.attachments.filter((a) => a.id !== id) })
  },
  preview(e) {
    wx.previewImage({ urls: [e.currentTarget.dataset.url] })
  },

  /* ---------- 发送与流式接收 ---------- */

  onSendTap() {
    if (this.data.streaming) this.stop()
    else this.send()
  },

  send() {
    const ready = this.data.attachments.filter((a) => a.status === 'ready')
    const text = this.data.input.trim()
    if (!text && !ready.length) return
    if (this.data.attachments.some((a) => a.status === 'uploading')) return toast('图片还在上传')
    if (!this.data.aiReady) return toast('服务器还没有配置 AI 密钥')
    const names = ready.map((a) => a.name).join('、')
    const allPlans = ready.every((a) => (a.imageKind || 'floor-plan') === 'floor-plan')
    const prompt =
      text ||
      (allPlans
        ? '请将上传的户型图（' + names + '）添加到' + (this.data.project ? '当前项目' : '新项目') + '的点位图中。'
        : '请帮我看看上传的图片（' + names + '），说明图片内容并给出建议。')
    const now = Date.now()
    this.stopRecognition()
    const userMsg = { id: 'u' + now, role: 'user', text: prompt, images: ready.map((a) => ({ url: a.preview || absUrl(a.url) })) }
    const reply = {
      id: 'r' + now,
      role: 'assistant',
      modelName: '智能自动',
      reasoning: '',
      reasoningCollapsed: false,
      text: '',
      html: '',
      tools: [],
      pending: true,
      error: false,
      cost: 0,
    }
    this.acc = ''
    this.reasonAcc = ''
    this.setData({ messages: this.data.messages.concat(userMsg, reply), input: '', attachments: [], streaming: true })
    this.scrollBottom()
    this.task = streamNdjson(
      '/ai/chat',
      {
        conversationId: this.data.conversationId || null,
        message: buildMessage(prompt, ready),
        modelId: 'auto',
        projectId: this.data.project ? this.data.project.id : null,
        pluginIds: this.pluginIds,
      },
      (ev) => this.onEvent(ev),
    )
  },

  stop() {
    if (this.task) this.task.abort()
  },

  onEvent(ev) {
    const idx = this.data.messages.length - 1
    const path = 'messages[' + idx + ']'
    const msg = this.data.messages[idx]
    if (!msg) return
    if (ev.type === 'status') {
      this.setData({ [path + '.status']: ev.text || '' })
    } else if (ev.type === 'meta') {
      const metaPatch = { conversationId: ev.conversationId }
      if (ev.modelName) metaPatch[path + '.modelName'] = ev.modelName
      this.setData(metaPatch)
    } else if (ev.type === 'tool') {
      this.setData({ [path + '.tools']: msg.tools.concat({ name: ev.pluginName, summary: ev.summary, href: ev.href || '', label: ev.hrefLabel || '' }) })
      this.scrollBottom()
    } else if (ev.type === 'project' && ev.project) {
      const clean = String(ev.project.name || '').replace(/^\[示例\]\s*/, '')
      this.setData({ project: { id: ev.project.id, name: clean || ev.project.name } })
    } else if (ev.type === 'reasoning') {
      this.reasonAcc += ev.text || ''
      this.flushSoon(path)
    } else if (ev.type === 'delta') {
      this.acc += ev.text || ''
      if (msg.status) this.setData({ [path + '.status']: '' })
      this.flushSoon(path)
    } else if (ev.type === 'done') {
      this.flush(path)
      const credits = typeof ev.balance === 'number' ? ev.balance : this.data.credits
      const donePatch = { [path + '.pending']: false, [path + '.cost']: ev.cost || 0, [path + '.reasoningCollapsed']: Boolean(this.reasonAcc), credits }
      if (ev.modelName) donePatch[path + '.modelName'] = ev.modelName
      this.setData(donePatch)
      if (getApp().globalData.me) getApp().globalData.me.aiCredits = credits
      if (ev.mutated) getApp().touchData()
    } else if (ev.type === 'error') {
      this.acc = this.acc || '发送失败：' + (ev.error || '请稍后重试')
      this.flush(path)
      this.setData({ [path + '.pending']: false, [path + '.error']: true })
    } else if (ev.type === 'closed' || ev.type === 'aborted') {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
      if (ev.type === 'aborted' && !this.acc && !this.reasonAcc) this.acc = '已停止'
      this.flush(path)
      this.setData({ streaming: false, [path + '.pending']: false })
      this.task = null
    }
  },
  flushSoon(path) {
    if (this.flushTimer) return
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      this.flush(path)
    }, 80)
  },
  flush(path) {
    if (!this.acc && !this.reasonAcc) return
    const patch = {}
    if (this.reasonAcc) patch[path + '.reasoning'] = this.reasonAcc
    if (this.acc) {
      patch[path + '.html'] = toHtml(this.acc)
      patch[path + '.text'] = this.acc
    }
    this.setData(patch)
    this.scrollBottom()
  },

  openTool(e) {
    const href = e.currentTarget.dataset.href
    if (href && !openHref(href)) toast('请在网页版打开')
  },
  copy(e) {
    wx.setClipboardData({ data: this.data.messages[Number(e.currentTarget.dataset.index)].text })
  },

  /* ---------- 项目、会话 ---------- */

  async pickProject() {
    this.setData({ showProjectSheet: true })
    try {
      const d = await api.get('/projects', { status: 'active', limit: 20 }, { silent: true })
      this.setData({ projects: (d.items || []).map(decorate.project) })
    } catch (e) {
      // ignore
    }
  },
  closeProjectSheet() {
    this.setData({ showProjectSheet: false })
  },
  selectProject(e) {
    const id = e.currentTarget.dataset.id
    if (!id) {
      this.setData({ project: null, showProjectSheet: false })
      return
    }
    const found = this.data.projects.find((p) => p.id === id)
    if (found) {
      this.setData({ project: { id: found.id, name: found.displayName || found.name }, showProjectSheet: false })
    }
  },
  clearProject() {
    this.setData({ project: null })
  },
  newChat() {
    if (this.data.streaming) return
    this.stopRecognition()
    this.setData({ messages: [], conversationId: '', attachments: [] })
  },
  async openHistory() {
    if (this.data.historyLoading) return
    this.setData({ showHistory: true, historyLoading: true, historyError: '', historyRetryId: '' })
    this.updateTabBar()
    try {
      const d = await api.get('/ai/conversations', null, { silent: true })
      this.setData({ conversations: d.items.map((c) => ({ ...c, time: relTime(c.updatedAt) })) })
    } catch (error) {
      this.setData({ historyError: error.message || '对话列表加载失败' })
    } finally {
      this.setData({ historyLoading: false })
    }
  },
  closeHistory() {
    this.setData({ showHistory: false })
  },
  retryHistory() {
    const id = this.data.historyRetryId
    return id ? this.loadConversation(id) : this.openHistory()
  },
  openConversation(e) {
    return this.loadConversation(e.currentTarget.dataset.id)
  },
  async loadConversation(id) {
    if (this.data.streaming || this.data.historyLoading) return
    this.setData({ historyLoading: true, historyError: '', historyRetryId: id })
    try {
      const d = await api.get('/ai/conversations/' + id, null, { silent: true })
      if (!this.data.showHistory) return
      const messages = d.messages.map((m) => {
        if (m.role === 'user') {
          const parsed = parseStored(m.content)
          return { id: m.id, role: 'user', text: parsed.text, images: parsed.images.map((i) => ({ url: absUrl(i.url) })) }
        }
        const rawModelId = m.model ? String(m.model) : ''
        const isAutoRouted = rawModelId.indexOf('auto:') === 0
        const actualId = isAutoRouted ? rawModelId.slice(5) : rawModelId
        const displayModelName = isAutoRouted ? 'Auto · ' + actualId : actualId
        return {
          id: m.id,
          role: 'assistant',
          modelName: displayModelName,
          text: m.content,
          html: toHtml(m.content),
          tools: (m.toolCalls || []).map((t) => ({ name: t.pluginName, summary: t.summary, href: t.href || '', label: t.hrefLabel || '' })),
          pending: false,
          cost: m.cost || 0,
        }
      })
      const next = { messages, conversationId: id, showHistory: false }
      if (d.project && d.project.id) {
        next.project = { id: d.project.id, name: String(d.project.name || '').replace(/^\[示例\]\s*/, '') }
      }
      this.setData(next)
      this.updateTabBar()
      setTimeout(() => this.scrollBottom(), 100)
    } catch (error) {
      this.setData({ historyError: error.message || '对话加载失败' })
    } finally {
      this.setData({ historyLoading: false })
    }
  },
  deleteConversation(e) {
    const id = e.currentTarget.dataset.id
    wx.showModal({
      title: '删除对话',
      content: '删除后无法恢复，积分记录保留。',
      confirmColor: '#a51d24',
      success: async (r) => {
        if (!r.confirm) return
        await api.del('/ai/conversations/' + id)
        this.setData({ conversations: this.data.conversations.filter((c) => c.id !== id) })
        if (id === this.data.conversationId) this.newChat()
      },
    })
  },
}

// 这些方法会打开或关闭抽屉：执行后同步悬浮 Dock 的显隐
;[
  'onShow',
  'openTemplateSheet',
  'closeTemplateSheet',
  'selectTemplate',
  'pickProject',
  'closeProjectSheet',
  'selectProject',
  'closeHistory',
].forEach((name) => {
  const fn = pageDef[name]
  pageDef[name] = function (...args) {
    const result = fn.apply(this, args)
    this.updateTabBar()
    return result
  }
})

Page(pageDef)
