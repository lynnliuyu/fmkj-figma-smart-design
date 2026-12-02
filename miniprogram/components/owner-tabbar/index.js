const { tabsFor } = require('../../utils/identity')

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

/**
 * 业主版页面内导航。
 *
 * 微信只在 `app.json` 的 tabBar.list 里注入原生 tabBar，而 list 上限 5 项、
 * 已被员工五项占满，业主三个页面拿不到 getTabBar()。所以业主页面各自挂这个组件，
 * 保证 我的方案 / 看清单 / 找顾问 / 我的 四项在任何业主页都能互相到达。
 */
Component({
  data: { list: [], selected: 0 },
  lifetimes: {
    attached() {
      this.render()
    },
  },
  methods: {
    /** 页面 onShow 主动调用：切页后重算高亮。 */
    sync() {
      this.render()
    },
    render() {
      const pages = getCurrentPages()
      const current = pages[pages.length - 1]
      const path = current ? current.route : ''
      const list = tabsFor('owner').map((tab) => ({
        ...tab,
        iconPath: iconOf(tab.pagePath, false),
        selectedIconPath: iconOf(tab.pagePath, true),
      }))
      this.setData({ list, selected: list.findIndex((t) => t.pagePath === path) })
    },
    switchTo(e) {
      const url = e.currentTarget.dataset.path
      if (!url || this.data.list[this.data.selected]?.pagePath === url) return
      // 目标页可能是也可能不是原生 tabBar 页，用 reLaunch 统一处理。
      wx.reLaunch({ url: `/${url}` })
    },
  },
})
