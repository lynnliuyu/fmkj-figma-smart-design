/**
 * `window.fanmengDesktop` 桥的运行时守卫（#296 / LYN-57）。
 *
 * 网页里任何脚本都能伪造 `window.fanmengDesktop`，所以不做 `as` 盲转：
 * 只有 `isDesktop === true`、平台可识别、且本版本约定的方法全是函数时才认这座桥。
 * 认不出来就当作普通浏览器，桌面壳融合样式与本菜单一律不启用。
 */

export type DesktopTheme = 'light' | 'dark'

/** 需要做顶栏安全边距的平台；其它平台按普通浏览器处理。 */
export type DesktopPlatform = 'win32' | 'darwin' | 'linux'

export type DesktopPrintToPdfOptions = {
  fileName?: string
  landscape?: boolean
  pageSize?: 'A3' | 'A4' | 'A5' | 'Legal' | 'Letter' | 'Tabloid'
  printBackground?: boolean
}

export type DesktopPrintToPdfResult = {
  ok?: boolean
  canceled?: boolean
  filePath?: string
  size?: number
  error?: string
}

export type DesktopBatchFileInput = {
  name: string
  dataUrl?: string
  base64?: string
  bytes?: Uint8Array
}

export type DesktopSaveBatchResult = {
  ok?: boolean
  canceled?: boolean
  directory?: string
  count?: number
  files?: string[]
  error?: string
}

export type DesktopBridge = {
  isDesktop: true
  version: string
  platform: string
  checkForUpdates: () => Promise<unknown>
  openSettings: () => Promise<unknown>
  openExternal: (url: string) => Promise<unknown>
  retry: () => Promise<unknown>
  setTheme: (theme: DesktopTheme, source?: DesktopTheme | 'system') => Promise<unknown>
  newWindow: () => Promise<unknown>
  clearCache: () => Promise<unknown>
  showAbout: () => Promise<unknown>
  openInBrowser: () => Promise<unknown>
  copyLink: () => Promise<unknown>
  copyDeepLink?: () => Promise<unknown>
  navigate?: (pathname: string) => Promise<unknown>
  onNavigate?: (handler: (pathname: string) => void) => () => void
  onGoBack?: (handler: () => void) => () => void
  printToPdf?: (options?: DesktopPrintToPdfOptions) => Promise<DesktopPrintToPdfResult>
  saveBatchDirectory?: (payload: {
    title?: string
    files: DesktopBatchFileInput[]
  }) => Promise<DesktopSaveBatchResult>
}

const REQUIRED_METHODS = [
  'checkForUpdates',
  'openSettings',
  'setTheme',
  'newWindow',
  'clearCache',
  'showAbout',
  'openInBrowser',
  'copyLink',
] as const

/** 把 preload 报告的 `process.platform` 归一成需要特殊安全边距的三种之一。 */
export function desktopPlatformOf(value: unknown): DesktopPlatform | null {
  if (value === 'win32' || value === 'darwin' || value === 'linux') return value
  return null
}

/**
 * 校验并返回桌面桥；不满足本版本的完整面就返回 null。
 * 严格是有意的：旧版客户端没有这些方法时，网页按普通浏览器渲染，不会点出空动作。
 * #528 新增的可选原生能力按函数存在性透出，保证旧版桌面端平滑兼容。
 */
export function readDesktopBridge(value: unknown): DesktopBridge | null {
  if (!value || typeof value !== 'object') return null
  const bridge = value as Record<string, unknown>
  if (bridge.isDesktop !== true) return null
  if (desktopPlatformOf(bridge.platform) === null) return null
  for (const method of REQUIRED_METHODS) {
    if (typeof bridge[method] !== 'function') return null
  }
  return {
    isDesktop: true,
    version: typeof bridge.version === 'string' ? bridge.version : '',
    platform: bridge.platform as string,
    checkForUpdates: bridge.checkForUpdates as DesktopBridge['checkForUpdates'],
    openSettings: bridge.openSettings as DesktopBridge['openSettings'],
    openExternal: bridge.openExternal as DesktopBridge['openExternal'],
    retry: bridge.retry as DesktopBridge['retry'],
    setTheme: bridge.setTheme as DesktopBridge['setTheme'],
    newWindow: bridge.newWindow as DesktopBridge['newWindow'],
    clearCache: bridge.clearCache as DesktopBridge['clearCache'],
    showAbout: bridge.showAbout as DesktopBridge['showAbout'],
    openInBrowser: bridge.openInBrowser as DesktopBridge['openInBrowser'],
    copyLink: bridge.copyLink as DesktopBridge['copyLink'],
    ...(typeof bridge.copyDeepLink === 'function'
      ? { copyDeepLink: bridge.copyDeepLink as DesktopBridge['copyDeepLink'] }
      : {}),
    ...(typeof bridge.navigate === 'function'
      ? { navigate: bridge.navigate as DesktopBridge['navigate'] }
      : {}),
    ...(typeof bridge.onNavigate === 'function'
      ? { onNavigate: bridge.onNavigate as DesktopBridge['onNavigate'] }
      : {}),
    ...(typeof bridge.onGoBack === 'function'
      ? { onGoBack: bridge.onGoBack as DesktopBridge['onGoBack'] }
      : {}),
    ...(typeof bridge.printToPdf === 'function'
      ? { printToPdf: bridge.printToPdf as DesktopBridge['printToPdf'] }
      : {}),
    ...(typeof bridge.saveBatchDirectory === 'function'
      ? { saveBatchDirectory: bridge.saveBatchDirectory as DesktopBridge['saveBatchDirectory'] }
      : {}),
  }
}
