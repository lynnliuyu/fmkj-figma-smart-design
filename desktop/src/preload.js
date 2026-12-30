'use strict'

// 预加载脚本（沙箱模式）：只向网页暴露少量、无害的桌面能力。
const { contextBridge, ipcRenderer } = require('electron')

function argValue(name) {
  const prefix = `--${name}=`
  const hit = process.argv.find((item) => item.startsWith(prefix))
  return hit ? hit.slice(prefix.length) : ''
}

const api = {
  isDesktop: true,
  version: argValue('fmkj-version'),
  platform: process.platform,
  checkForUpdates: () => ipcRenderer.invoke('desktop:check-updates'),
  openSettings: () => ipcRenderer.invoke('desktop:open-settings'),
  openExternal: (url) => ipcRenderer.invoke('desktop:open-external', String(url)),
  retry: () => ipcRenderer.invoke('desktop:retry'),
  // 网页切换浅色/深色时同步 Windows 覆盖层配色（主进程会再校验取值）。
  // 第二个参数是网页的「偏好」：system 时主进程恢复 nativeTheme.themeSource = 'system'，
  // 不会把「跟随系统」锁死在当前颜色上。
  setTheme: (theme, source) =>
    ipcRenderer.invoke(
      'desktop:set-theme',
      theme === 'dark' ? 'dark' : 'light',
      source === 'light' || source === 'dark' ? source : 'system',
    ),
  // 「桌面客户端菜单」收纳的旧菜单栏动作（#296 / #528）。
  newWindow: () => ipcRenderer.invoke('desktop:new-window'),
  clearCache: () => ipcRenderer.invoke('desktop:clear-cache'),
  showAbout: () => ipcRenderer.invoke('desktop:show-about'),
  openInBrowser: () => ipcRenderer.invoke('desktop:open-in-browser'),
  copyLink: () => ipcRenderer.invoke('desktop:copy-link'),
  copyDeepLink: () => ipcRenderer.invoke('desktop:copy-deep-link'),
  // 原生导航与原生导出能力（#528 D6）。
  navigate: (pathname) => ipcRenderer.invoke('desktop:navigate', String(pathname)),
  onNavigate: (handler) => {
    if (typeof handler !== 'function' || typeof ipcRenderer.on !== 'function') return () => {}
    const listener = (_event, pathname) => {
      if (typeof pathname === 'string' && pathname.startsWith('/') && !pathname.startsWith('//')) {
        handler(pathname)
      }
    }
    ipcRenderer.on('desktop:navigate', listener)
    return () => {
      if (typeof ipcRenderer.removeListener === 'function') {
        ipcRenderer.removeListener('desktop:navigate', listener)
      }
    }
  },
  // 鼠标侧键 / Alt+← / Cmd+[ 后退走前端未保存离开守卫（#849）：收到后先立即 ACK 取消主进程降级定时器。
  onGoBack: (handler) => {
    if (typeof handler !== 'function' || typeof ipcRenderer.on !== 'function') return () => {}
    const listener = (_event, requestId) => {
      if (typeof requestId === 'string' && requestId && typeof ipcRenderer.send === 'function') {
        ipcRenderer.send('desktop:go-back-ack', requestId)
      }
      handler()
    }
    ipcRenderer.on('desktop:go-back', listener)
    return () => {
      if (typeof ipcRenderer.removeListener === 'function') {
        ipcRenderer.removeListener('desktop:go-back', listener)
      }
    }
  },
  printToPdf: (options) =>
    ipcRenderer.invoke(
      'desktop:print-to-pdf',
      options && typeof options === 'object'
        ? {
            fileName: options.fileName,
            landscape: options.landscape,
            pageSize: options.pageSize,
            printBackground: options.printBackground,
          }
        : undefined,
    ),
  saveBatchDirectory: (payload) =>
    ipcRenderer.invoke(
      'desktop:save-batch-directory',
      payload && typeof payload === 'object'
        ? {
            title: payload.title,
            files: Array.isArray(payload.files)
              ? payload.files.map((item) =>
                  item && typeof item === 'object'
                    ? { name: item.name, dataUrl: item.dataUrl, base64: item.base64, bytes: item.bytes }
                    : null,
                )
              : [],
          }
        : undefined,
    ),
}

// 智能家居桥（提案 §3）。渲染进程只能看到聚合结果，令牌始终留在主进程。
// 设置类 IPC 由主进程只放行本地页面，数据类只放行受信任工作台来源。
const ha = {
  available: () => Promise.resolve(true),
  status: () => ipcRenderer.invoke('ha:status'),
  discover: (options) => ipcRenderer.invoke('ha:discover', options && typeof options === 'object' ? { timeoutMs: options.timeoutMs } : undefined),
  configure: (input) => ipcRenderer.invoke('ha:configure', input && typeof input === 'object' ? { baseUrl: input.baseUrl, token: input.token } : undefined),
  clear: () => ipcRenderer.invoke('ha:clear'),
  getStates: () => ipcRenderer.invoke('ha:get-states'),
  callService: (input) =>
    ipcRenderer.invoke(
      'ha:call-service',
      input && typeof input === 'object'
        ? { domain: input.domain, service: input.service, entityId: input.entityId, data: input.data }
        : undefined,
    ),
}
// 仅在本地设置页暴露 ha.test（不覆写已保存配置的只读连通性测试），工作台来源保持提案 §3 精确字段集合。
if (location.protocol === 'file:') {
  ha.test = (input) =>
    ipcRenderer.invoke(
      'ha:test',
      input && typeof input === 'object' ? { baseUrl: input.baseUrl, token: input.token } : undefined,
    )
}
api.ha = Object.freeze(ha)

// 修改服务器地址只开放给客户端自带的本地页面；主进程也会再次校验来源。
if (location.protocol === 'file:') {
  api.settings = Object.freeze({
    get: () => ipcRenderer.invoke('settings:get'),
    test: (url) => ipcRenderer.invoke('settings:test', String(url)),
    save: (url) => ipcRenderer.invoke('settings:save', String(url)),
    reset: () => ipcRenderer.invoke('settings:reset'),
    close: () => ipcRenderer.invoke('settings:close'),
  })
}

contextBridge.exposeInMainWorld('fanmengDesktop', Object.freeze(api))
