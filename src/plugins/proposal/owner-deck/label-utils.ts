/**
 * 业主方案书纯文本清洗、锚点与徽标辅助工具（Issue #885 / #890）。
 */

const SWITCH_GANG_MAP: Readonly<Record<string, '1' | '2' | '3' | '4'>> = {
  'switch-1': '1',
  'switch-2': '2',
  'switch-3': '3',
  'switch-4': '4',
}

/** 开关 1/2/3/4 键数微角标；非墙壁开关类型返回 null。 */
export function switchGangBadge(deviceType: string): '1' | '2' | '3' | '4' | null {
  return SWITCH_GANG_MAP[deviceType] ?? null
}

/** 去掉重复分隔符、多余空白与首尾悬挂符号。 */
function tidyPunctuation(input: string): string {
  return input
    .replace(/\s+/g, ' ')
    .replace(/^[·•\-–—|/,、\s]+|[·•\-–—|/,、\s]+$/g, '')
    .trim()
}

const INTERNAL_SKU_TOKEN_RE =
  /\b(?:XLSX-CLEAN|YEELIGHT-SCRAPED|SCRAPED|MI-SWITCH|IMPORT-TMP|AUTO-SKU|REF)-[A-Z0-9_-]*\b/gi

/** 剥离内部导入/爬虫占位 SKU 编码（如 YEELIGHT-SCRAPED-007 / XLSX-CLEAN-108 / REF-01）。 */
export function stripInternalSkuTokens(raw: string): string {
  return tidyPunctuation(raw.replace(INTERNAL_SKU_TOKEN_RE, ' '))
}

/** 去掉常见爬虫/电商营销【...】括号标签与内部 SKU 编码；若剥离后为空则返回空串，绝不还原内部 SKU。 */
function stripScraperBrackets(raw: string): string {
  const withoutSku = stripInternalSkuTokens(raw)
  if (!withoutSku) return ''
  const withoutFullwidth = tidyPunctuation(withoutSku.replace(/【[^】]*】/g, ' '))
  if (withoutFullwidth.length >= 2) return withoutFullwidth
  const unwrapped = tidyPunctuation(withoutSku.replace(/[【】]/g, ' '))
  return unwrapped || withoutSku
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function dedupeLeadingBrandText(text: string, brand?: string | null): string {
  let out = tidyPunctuation(text)
  const joinedDup = /^([^\s·\-–—/|]{1,18})\s*[·•\-–—/|]\s*\1(?=[\s\u4e00-\u9fa5A-Za-z0-9])/i.exec(
    out,
  )
  if (joinedDup) {
    out = tidyPunctuation(out.slice(joinedDup[0].length - joinedDup[1].length))
  }
  const b = brand?.trim()
  if (!b) return out
  const escaped = escapeRegExp(b)
  const repeatedRe = new RegExp(`^(?:${escaped}\\s*[·•\\-–—/|]?\\s*){2,}`, 'i')
  if (repeatedRe.test(out)) {
    out = tidyPunctuation(out.replace(repeatedRe, `${b} `))
  }
  const startsWithBrandRe = new RegExp(
    `^${escaped}(?=$|[\\s\\u4e00-\\u9fa5A-Za-z0-9·•\\-–—/|])`,
    'i',
  )
  if (startsWithBrandRe.test(out)) return out
  return tidyPunctuation(`${b} ${out}`)
}

export function cleanOwnerProductName({
  name,
  shortName,
  brand,
  pending = false,
}: {
  name: string
  shortName?: string | null
  brand?: string | null
  pending?: boolean
}): { displayName: string; rawTitle: string } {
  const rawTitle = name?.trim() || '待选型'
  if (pending || rawTitle === '待选型' || rawTitle.endsWith('（待选型）')) {
    return { displayName: '待选型', rawTitle }
  }
  const preferred = shortName?.trim() || ''
  const cleanedRaw = stripInternalSkuTokens(rawTitle)
  const base = preferred ? stripScraperBrackets(preferred) : stripScraperBrackets(rawTitle)
  const displayName = base ? dedupeLeadingBrandText(base, brand) : ''
  if (!displayName && !cleanedRaw) {
    return { displayName: '待选型', rawTitle: '待选型' }
  }
  return { displayName: displayName || cleanedRaw, rawTitle: cleanedRaw || rawTitle }
}

export const OWNER_ROOMS_PER_PAGE = 4

/** 业主图文并茂方案书精装章节锚点 id（封面目录与吸顶胶囊 1:1 唯一绑定）。 */
export const OWNER_ANCHORS = {
  cover: 'owner-page-cover',
  overview: 'owner-page-overview',
  subPrefix: 'owner-page-sub',
  rooms: 'owner-page-rooms',
  summary: 'owner-page-summary',
} as const

export const ownerSubsystemAnchor = (key: string, sheetIdx = 0): string =>
  sheetIdx === 0
    ? `${OWNER_ANCHORS.subPrefix}-${key}`
    : `${OWNER_ANCHORS.subPrefix}-${key}-${sheetIdx + 1}`
