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

/** 常见双语品牌别名组：canonical 为画廊版首选唯一品牌展示词。 */
const BRAND_ALIAS_GROUPS: ReadonlyArray<{
  canonical: string
  aliases: readonly string[]
}> = [
  { canonical: 'Yeelight', aliases: ['易来', 'yeelight', 'yeelight易来'] },
  { canonical: '苏米', aliases: ['苏米', 'sumi'] },
  { canonical: '小米', aliases: ['小米', '米家', 'xiaomi', 'mijia'] },
  { canonical: 'Aqara', aliases: ['aqara', '绿米', '绿米联创'] },
  { canonical: '领普', aliases: ['领普', 'linp', 'linptech'] },
  { canonical: '华为', aliases: ['华为', 'huawei'] },
  { canonical: 'Apple', aliases: ['apple', '苹果'] },
  { canonical: '欧瑞博', aliases: ['欧瑞博', 'orvibo'] },
  { canonical: '罗格朗', aliases: ['罗格朗', 'legrand'] },
  { canonical: '平头熊', aliases: ['平头熊', 'ptx'] },
]

function findBrandGroup(token: string) {
  const norm = token.trim().toLowerCase().replace(/\s+/g, '')
  if (!norm) return undefined
  return BRAND_ALIAS_GROUPS.find((g) => g.aliases.some((a) => a.toLowerCase() === norm))
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 将 `易来/yeelight`、`苏米/SUMI` 等斜杠双语品牌前缀收敛为单一规范品牌词。 */
function collapseBilingualBrand(rawBrand: string): {
  canonical: string
  aliases: readonly string[]
} {
  const trimmed = tidyPunctuation(rawBrand)
  const slashParts = trimmed
    .split(/\s*\/\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
  for (const part of slashParts) {
    const group = findBrandGroup(part)
    if (group) return group
  }
  const direct = findBrandGroup(trimmed)
  if (direct) return direct
  const fallback = slashParts[0] ?? trimmed
  return { canonical: fallback, aliases: slashParts.length > 0 ? slashParts : [fallback] }
}

function stripLeadingBrandAliases(text: string, aliases: readonly string[]): string {
  let out = tidyPunctuation(text)
  const sorted = [...new Set(aliases.map((a) => a.trim()).filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  )
  if (sorted.length === 0) return out
  const union = sorted.map(escapeRegExp).join('|')
  const re = new RegExp(`^(?:${union})(?=\\s|[·•\\-–—/|A-Za-z0-9\\u4e00-\\u9fa5]|$)`, 'i')
  for (let i = 0; i < 4; i += 1) {
    const next = tidyPunctuation(out.replace(re, ''))
    if (next === out) break
    out = next
  }
  return out
}

function addLatinModelSpace(text: string): string {
  return text
    .replace(/([A-Za-z0-9])([\u4e00-\u9fa5])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
}

function dedupeLeadingBrandText(text: string, brand?: string | null): string {
  let out = tidyPunctuation(text)

  // 1) 识别并收敛文本开头自带的双语斜杠品牌（如 `易来/yeelight 易来T2智能开关` / `苏米/SUMI 苏米人存平板灯`）
  const slashLead = /^([^\s·•\-–—|/,、]{1,18})\s*\/\s*([^\s·•\-–—|/,、]{1,18})\s+(.+)$/i.exec(out)
  let detectedGroup: { canonical: string; aliases: readonly string[] } | null = null
  if (slashLead) {
    const g1 = findBrandGroup(slashLead[1]!)
    const g2 = findBrandGroup(slashLead[2]!)
    if (g1 || g2 || slashLead[1]!.toLowerCase() === slashLead[2]!.toLowerCase()) {
      detectedGroup = g1 ??
        g2 ?? { canonical: slashLead[1]!, aliases: [slashLead[1]!, slashLead[2]!] }
      out = tidyPunctuation(slashLead[3]!)
    }
  }

  // 2) 去掉通用重复词头（如 `小米 · 小米门窗传感器 2`）
  const joinedDup = /^([^\s·\-–—/|]{1,18})\s*[·•\-–—/|]\s*\1(?=[\s\u4e00-\u9fa5A-Za-z0-9])/i.exec(
    out,
  )
  if (joinedDup) {
    out = tidyPunctuation(out.slice(joinedDup[0].length - joinedDup[1].length))
  }

  const brandInfo = brand?.trim() ? collapseBilingualBrand(brand) : detectedGroup
  if (!brandInfo || !brandInfo.canonical) return out

  const allAliases = new Set<string>(brandInfo.aliases)
  if (detectedGroup) {
    for (const a of detectedGroup.aliases) allAliases.add(a)
  }
  const rest = stripLeadingBrandAliases(out, [...allAliases])
  if (!rest) return brandInfo.canonical
  // 规范品牌词 + 空格 + 去重后型号主体（英数与汉字间自动留轻空格，如 `Yeelight T2 智能开关`）
  const canonical = brandInfo.canonical
  const isLatinBrand = /^[A-Za-z0-9]/.test(canonical)
  const prettyRest = isLatinBrand ? addLatinModelSpace(rest) : rest
  // 双语斜杠品牌收敛（如 `苏米/SUMI 苏米人存...`）或英文品牌保留轻空格；纯中文同品牌（如 `小米门窗传感器 2`）保持紧贴
  const sep = isLatinBrand || detectedGroup !== null ? ' ' : ''
  return tidyPunctuation(`${canonical}${sep}${prettyRest}`)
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
