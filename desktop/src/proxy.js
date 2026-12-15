'use strict'

/**
 * 桌面端国内主站直连代理绕过策略（#681）：
 * - 当用户本机开启全局代理（如 127.0.0.1:1075 / Clash / Surge）时，大文件上传到国内主站 fmkj.top
 *   容易被代理链路挂起甚至超时卡死；
 * - 启动时探测当前主站是否被系统代理接管：若已直连则不做干预；若命中系统代理，则保留该代理服务于海外/外部资源
 *   （并附带 direct:// 兜底），同时把 fmkj.top / *.fmkj.top / 当前自托管主站与本地回环加入 proxyBypassRules 直连；
 * - 严格尊重用户显式 CLI 参数（--no-proxy-server / --proxy-server / --proxy-bypass-list / --proxy-pac-url）
 *   及环境变量 FMKJ_DISABLE_DIRECT_BYPASS=1。
 */

const DEFAULT_DOMESTIC_BYPASS_RULES = Object.freeze([
  'fmkj.top',
  '*.fmkj.top',
  'localhost',
  '127.0.0.1',
  '[::1]',
  '<local>',
])

const EXPLICIT_PROXY_FLAGS = [
  '--no-proxy-server',
  '--proxy-server',
  '--proxy-bypass-list',
  '--proxy-pac-url',
]

function hasExplicitProxyCliOverride(argv = process.argv, env = process.env) {
  if (env && (env.FMKJ_DISABLE_DIRECT_BYPASS === '1' || env.FMKJ_DISABLE_DIRECT_BYPASS === 'true')) {
    return true
  }
  if (!Array.isArray(argv)) return false
  return argv.some((arg) => {
    if (typeof arg !== 'string') return false
    return EXPLICIT_PROXY_FLAGS.some((flag) => arg === flag || arg.startsWith(`${flag}=`))
  })
}

/** 构造国内主站与本地地址的 proxyBypassRules（以分号分隔，符合 Chromium 规范）。 */
function buildDomesticProxyBypassRules(serverUrl) {
  const rules = [...DEFAULT_DOMESTIC_BYPASS_RULES]
  if (typeof serverUrl === 'string' && serverUrl.trim()) {
    try {
      const hostname = new URL(serverUrl).hostname.trim().toLowerCase()
      if (hostname && !rules.includes(hostname)) {
        rules.unshift(hostname)
      }
    } catch {
      // 忽略无效 URL，保留默认规则
    }
  }
  return Array.from(new Set(rules)).join(';')
}

/**
 * 将 `session.resolveProxy(url)` 返回的 PAC 格式串（如 `PROXY 127.0.0.1:1075; DIRECT`）
 * 转换为 Electron `setProxy({ mode: 'fixed_servers', proxyRules })` 可识别的代理列表。
 * 若解析结果为 DIRECT 或无法识别则返回 null。
 */
function resolveStringToProxyRules(resolved) {
  if (typeof resolved !== 'string') return null
  const parts = resolved
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
  if (!parts.length) return null

  const converted = []
  for (const part of parts) {
    if (/^DIRECT$/i.test(part)) continue
    const match = /^(PROXY|HTTP|HTTPS|SOCKS5|SOCKS4|SOCKS)\s+([^\s;]+)$/i.exec(part)
    if (!match) continue
    const kind = match[1].toUpperCase()
    const authority = match[2]
    if (!authority || /[\r\n\0]/.test(authority)) continue
    let scheme = 'http'
    if (kind === 'HTTPS') scheme = 'https'
    else if (kind === 'SOCKS5') scheme = 'socks5'
    else if (kind === 'SOCKS4' || kind === 'SOCKS') scheme = 'socks4'
    const entry = `${scheme}://${authority}`
    if (!converted.includes(entry)) converted.push(entry)
  }

  if (!converted.length) return null
  // 追加 direct:// 兜底：若用户运行期间关闭本机代理软件，外部资源可自动回落直连而不永久断网
  converted.push('direct://')
  return converted.join(',')
}

/**
 * 为 Electron session 配置国内主站直连绕过规则，同时保留系统代理服务海外资源。
 */
async function configureDomesticDirectProxy(
  ses,
  { serverUrl = 'https://fmkj.top', argv = process.argv, env = process.env, resetFirst = false } = {},
) {
  if (!ses || typeof ses.setProxy !== 'function' || typeof ses.resolveProxy !== 'function') {
    return { applied: false, reason: 'unsupported-session' }
  }
  if (hasExplicitProxyCliOverride(argv, env)) {
    return { applied: false, reason: 'explicit-override' }
  }

  const probeUrl =
    typeof serverUrl === 'string' && /^https?:\/\//i.test(serverUrl.trim())
      ? serverUrl.trim()
      : 'https://fmkj.top'

  try {
    if (resetFirst) {
      await ses.setProxy({ mode: 'system' })
    }
    const resolved = await ses.resolveProxy(probeUrl)
    const proxyRules = resolveStringToProxyRules(resolved)
    if (!proxyRules) {
      return { applied: false, reason: 'already-direct', resolved: String(resolved || '') }
    }
    const proxyBypassRules = buildDomesticProxyBypassRules(probeUrl)
    await ses.setProxy({
      mode: 'fixed_servers',
      proxyRules,
      proxyBypassRules,
    })
    return { applied: true, proxyRules, proxyBypassRules }
  } catch (error) {
    console.warn('[proxy] 配置国内主站直连代理绕过失败，继续沿用系统默认代理', error)
    return { applied: false, reason: 'error' }
  }
}

module.exports = {
  DEFAULT_DOMESTIC_BYPASS_RULES,
  buildDomesticProxyBypassRules,
  configureDomesticDirectProxy,
  hasExplicitProxyCliOverride,
  resolveStringToProxyRules,
}
