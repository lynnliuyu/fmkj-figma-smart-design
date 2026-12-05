function getTabBar(page) {
  return page?.getTabBar?.() || page?.selectComponent?.('#owner-tabbar')
}

// 微信自定义底栏的 pageLifetimes.show 在切页时不可靠，由页面主动同步。
function syncTabBar(page) {
  getTabBar(page)?.sync?.(page.route)
}

function setTabBarHidden(page, hidden) {
  getTabBar(page)?.setCovered?.(Boolean(hidden))
}

module.exports = { syncTabBar, setTabBarHidden }
