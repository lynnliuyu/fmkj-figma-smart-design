/**
 * 业主方案书纯文本清洗与徽标辅助工具（Issue #885）：
 * - 优先使用产品 shortName；
 * - 清洗淘宝/京东抓取残留的多余【标签】营销后缀，同时保留核心规格；
 * - 自动去除品牌名前缀重复（例如 `小米 · 小米门窗传感器 2` → `小米门窗传感器 2`）；
 * - 完整原始商品名始终保留作 title tooltip。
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

/** 去掉常见爬虫/电商营销【...】括号标签，但绝不把名称洗空。 */
function stripScraperBrackets(raw: string): string {
  const withoutFullwidth = tidyPunctuation(raw.replace(/【[^】]*】/g, ' '))
  if (withoutFullwidth.length >= 2) {
    return withoutFullwidth
  }
  const unwrapped = tidyPunctuation(raw.replace(/[【】]/g, ' '))
  return unwrapped || tidyPunctuation(raw)
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 若字符串头部形如 `品牌 · 品牌xxx` 或 `品牌 品牌xxx`，折叠为单次品牌名。 */
function dedupeLeadingBrandText(text: string, brand?: string | null): string {
  let out = tidyPunctuation(text)
  // 先处理本身已经带分隔符拼接的重复品牌，如 `小米 · 小米门窗传感器 2` / `Aqara - Aqara 水浸`
  const joinedDup = /^([^\s·\-–—/|]{1,18})\s*[·•\-–—/|]\s*\1(?=[\s\u4e00-\u9fa5A-Za-z0-9])/i.exec(
    out,
  )
  if (joinedDup) {
    out = tidyPunctuation(out.slice(joinedDup[0].length - joinedDup[1].length))
  }

  const b = brand?.trim()
  if (!b) return out

  const escaped = escapeRegExp(b)
  // 去掉所有连续重复的品牌前缀（例如 `Aqara · Aqara 水浸` 或 `小米 小米无线开关`）
  const repeatedRe = new RegExp(`^(?:${escaped}\\s*[·•\\-–—/|]?\\s*){2,}`, 'i')
  if (repeatedRe.test(out)) {
    out = tidyPunctuation(out.replace(repeatedRe, `${b} `))
  }

  // 如果清洗后的正文已经以该品牌开头（如 `小米门窗传感器 2` / `Aqara 水浸传感器 T1`），直接返回避免重复拼接
  const startsWithBrandRe = new RegExp(
    `^${escaped}(?=$|[\\s\\u4e00-\\u9fa5A-Za-z0-9·•\\-–—/|])`,
    'i',
  )
  if (startsWithBrandRe.test(out)) {
    return out
  }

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
  const base = preferred ? stripScraperBrackets(preferred) : stripScraperBrackets(rawTitle)
  const displayName = dedupeLeadingBrandText(base, brand)
  return {
    displayName: displayName || rawTitle,
    rawTitle,
  }
}

/** 方案书章节锚点 id 生成（供封面目录与顶栏一键平滑滚动）。 */
export const OWNER_ANCHORS = {
  cover: 'owner-page-cover',
  overview: 'owner-page-overview',
  subsystems: 'owner-page-subsystems',
  scenes: 'owner-page-scenes',
  budget: 'owner-page-budget',
  wiring: 'owner-page-wiring',
} as const
