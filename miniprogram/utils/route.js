/** 把网页地址（AI 工具结果里的链接、文档链接）映射成小程序页面。 */
function mapHref(href) {
  if (!href) return null
  let m
  if ((m = href.match(/^\/projects\/([^/?#]+)\/point-map/))) return '/pages/pointmap/index?id=' + m[1]
  if ((m = href.match(/^\/projects\/([^/?#]+)\/quotes\/([^/?#]+)/))) return '/pages/quote/index?id=' + m[2]
  if ((m = href.match(/^\/projects\/([^/?#]+)\/contract/))) return '/pages/contract/index?projectId=' + m[1]
  if ((m = href.match(/^\/projects\/([^/?#]+)\/(quotes|archive)/))) return '/pages/project/index?id=' + m[1]
  if ((m = href.match(/^\/projects\/([^/?#]+)$/)) && m[1] !== 'new') return '/pages/project/index?id=' + m[1]
  if (href.indexOf('/products') === 0) return '/pages/products/index'
  if (href.indexOf('/projects') === 0) return 'tab:/pages/projects/index'
  if (href.indexOf('/print/') === 0 || href.indexOf('/share/') === 0) return 'web:' + href
  return null
}

function openDocument(path, title) {
  const url = '/pages/webview/index?title=' + encodeURIComponent(title || '文档') + '&path=' + encodeURIComponent(path)
  wx.navigateTo({ url })
}

function openHref(href, title) {
  const target = mapHref(href)
  if (!target) return false
  if (target.indexOf('tab:') === 0) wx.switchTab({ url: target.slice(4) })
  else if (target.indexOf('web:') === 0) openDocument(target.slice(4), title)
  else wx.navigateTo({ url: target })
  return true
}

module.exports = { mapHref, openHref, openDocument }
