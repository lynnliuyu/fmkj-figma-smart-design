const { getIdentity, tabsFor } = require('../utils/identity')

const ICONS = {
  'pages/home/index': 'grid-2x2',
  'pages/projects/index': 'folder-kanban',
  'pages/ai/index': 'sparkles',
  'pages/products/index': 'package',
  'pages/mine/index': 'user',
  'pages/plans/index': 'house',
  'pages/lists/index': 'list-checks',
  'pages/advisor/index': 'headset',
}
const iconOf = (path, active) => `/assets/icons/${ICONS[path] || 'grid-2x2'}${active ? '-white' : '-muted'}.svg`

Component({
  data: { list: [], selected: 0, hidden: true, native: true, covered: false },
  lifetimes: {
    attached() {
      this.render()
    },
  },
  pageLifetimes: {
    show() {
      this.render()
    },
  },
  methods: {
    render() {
      const identity = getIdentity()
      const pages = getCurrentPages()
      const current = pages[pages.length - 1]
      const path = current ? current.route : ''
      const native = identity !== 'owner'
      const list = tabsFor(identity).map((tab) => ({
        ...tab,
        iconPath: iconOf(tab.pagePath, false),
        selectedIconPath: iconOf(tab.pagePath, true),
      }))
      this.setData({
        list,
        native,
        selected: Math.max(0, list.findIndex((t) => t.pagePath === path)),
        hidden: !identity,
      })
    },
    /** 页面里的弹层打开时把 Dock 藏起来，避免盖住弹层底部的按钮 */
    setCovered(covered) {
      if (this.data.covered !== covered) this.setData({ covered })
    },
    switchTab(e) {
      const url = e.currentTarget.dataset.path
      if (!url || this.data.list[this.data.selected]?.pagePath === url) return
      // 业主版页面不在原生 tabBar list 里（微信上限 5 项），只能用 reLaunch。
      if (this.data.native) wx.switchTab({ url: `/${url}` })
      else wx.reLaunch({ url: `/${url}` })
    },
  },
})
