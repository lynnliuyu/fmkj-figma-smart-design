/**
 * 判断请求是否来自「繁梦空间」桌面客户端。
 *
 * 自 `desktop-v1.0.0` 起客户端在 `desktop/src/main.js` 末尾固定追加标准三段式 UA 标记：
 *   app.userAgentFallback = `${app.userAgentFallback} FanmengSpaceDesktop/${app.getVersion()}`
 *
 * 严格要求：区分大小写、三段数字版本号（X.Y.Z）、位于 UA 末尾、前无前导孤立空格或词内粘连。
 * 用于工作台桌面客户端门禁拦截与桌面专属功能入口判断；账号数据隔离仍严格依赖 `req.user`。
 */
const DESKTOP_UA_RE = /^(?:.*\S )?FanmengSpaceDesktop\/(\d+\.\d+\.\d+)$/

/** 从 User-Agent 提取客户端版本号；不是桌面客户端返回 null。 */
export function desktopClientVersion(userAgent: string | null | undefined): string | null {
  if (typeof userAgent !== 'string' || userAgent.length === 0) return null
  const m = DESKTOP_UA_RE.exec(userAgent)
  return m ? m[1] : null
}

/** 是否合法的繁梦空间桌面客户端。 */
export function isDesktopClient(userAgent: string | null | undefined): boolean {
  return desktopClientVersion(userAgent) !== null
}
