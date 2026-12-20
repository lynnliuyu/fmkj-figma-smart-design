const { tabsFor } = require('../utils/identity')

const NATIVE_TABS = new Set(['pages/ai/index', 'pages/projects/index', 'pages/mine/index'])
const ICONS = {
  'pages/plans/index': 'house',
  'pages/projects/index': 'folder-kanban',
  'pages/advisor/index': 'headset',
  'pages/mine/index': 'user',
}
const iconOf = (path, active) => `/assets/icons/${ICONS[path] || 'house'}${active ? '-white' : '-muted'}.svg`

Component({
  data: { list: [], selected: 0, hidden: false, native: false, covered: false },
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
    render(route) {
      const pages = getCurrentPages()
      const path = route || pages[pages.length - 1]?.route || ''
      const list = tabsFor().map((tab) => ({
        ...tab,
        iconPath: iconOf(tab.pagePath, false),
        selectedIconPath: iconOf(tab.pagePath, true),
      }))
      this.setData({
        list,
        selected: Math.max(0, list.findIndex((t) => t.pagePath === path)),
        hidden: false,
      })
    },
    sync(route) {
      this.render(route)
    },
    setCovered(covered) {
      if (this.data.covered !== covered) this.setData({ covered })
    },
    switchTab(e) {
      const url = e.currentTarget.dataset.path
      if (!url || this.data.list[this.data.selected]?.pagePath === url) return
      if (NATIVE_TABS.has(url)) {
        wx.switchTab({ url: `/${url}` })
      } else {
        wx.reLaunch({ url: `/${url}` })
      }
    },
  },
})
