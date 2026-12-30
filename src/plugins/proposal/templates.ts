/**
 * 方案模板（#861 收口为唯一默认极简模板 `mono` 素白极简，与 `/home` 白底苹果编辑风统一）。
 * 历史项目/分享链接/URL 中的旧模板编号（qixu / noir / grove / quick / azure / dawn / jade /
 * terra / linen / slate / modern / premium / construction）静默映射回 `mono`，零报错零 404。
 */
import type { DeckThemeId } from './deck/themes'
import {
  frameworkSections,
  kindOfFramework,
  type DeckSection,
  type ProposalFrameworkId,
  type ProposalKind,
} from './framework'

/** 方案点位的显示方式：number = 设计稿的编号圆点；symbol / product = 设备图标 / 产品图 */
export type ProposalMarkers = 'number' | 'symbol' | 'product'
export const isProposalMarkers = (v: unknown): v is ProposalMarkers =>
  v === 'number' || v === 'symbol' || v === 'product'

export type ProposalTemplateDef = {
  /** 模板标识（网址参数、项目里保存的模板） */
  value: string
  label: string
  description: string
  /** 业主方案 / 施工交底（由版式框架决定） */
  kind: ProposalKind
  /** 适合什么客户 */
  audience: string
  /** 什么时候用 */
  occasion: string
  /** 外观特点（2–3 个短标签） */
  highlights: string[]
  framework: ProposalFrameworkId
  theme: DeckThemeId
  /** 实际使用的章节（按顺序） */
  sections: DeckSection[]
  markers: 'number' | 'symbol'
  headline?: string | null
  tagline?: string | null
  coverPhoto?: string | null
  /** 强调色（#RRGGBB），留空沿用主题 */
  accent?: string | null
}

/** 格式：value|label|framework|theme|description|audience|occasion|highlights(顿号分隔) */
const BUILTIN_TEMPLATE_SPEC = `
  mono|素白极简|full|mono|纯白纸面与黑色粗体，纯文字大字封面，克制高级，与工作台视觉统一|所有全屋智能住宅业主|方案沟通、打印装订与分享给家人或电工|纯文字封面、黑白克制、打印友好
`

export const BUILTIN_PROPOSAL_TEMPLATES: ProposalTemplateDef[] = BUILTIN_TEMPLATE_SPEC.trim()
  .split('\n')
  .map((line) => {
    const [value, label, fw, theme, description, audience, occasion, hl] = line.trim().split('|')
    const framework = fw as ProposalFrameworkId
    return {
      value,
      label,
      description,
      audience,
      occasion,
      highlights: hl.split('、'),
      kind: kindOfFramework(framework),
      framework,
      theme: theme as DeckThemeId,
      sections: frameworkSections(framework),
      markers: 'symbol',
    }
  })

export const DEFAULT_PROPOSAL_TEMPLATE = 'mono'

/** 历史模板编号兼容集合：所有旧链接和已保存默认值统一静默映射回唯一默认模板 mono */
export const LEGACY_PROPOSAL_TEMPLATES: ReadonlySet<string> = new Set([
  'qixu',
  'noir',
  'grove',
  'quick',
  'azure',
  'dawn',
  'jade',
  'terra',
  'linen',
  'slate',
  'modern',
  'premium',
  'construction',
])

/** 在模板清单里找模板（旧编号静默映射到唯一默认模板），非法值返回 null */
export function resolveProposalTemplate(
  v: unknown,
  list: ProposalTemplateDef[] = BUILTIN_PROPOSAL_TEMPLATES,
): ProposalTemplateDef | null {
  if (typeof v !== 'string') return null
  const trimmed = v.trim()
  if (!trimmed) return null
  const exact = list.find((t) => t.value === trimmed)
  if (exact) return exact
  if (LEGACY_PROPOSAL_TEMPLATES.has(trimmed)) {
    return (
      list.find((t) => t.value === DEFAULT_PROPOSAL_TEMPLATE) ??
      list[0] ??
      BUILTIN_PROPOSAL_TEMPLATES[0] ??
      null
    )
  }
  return null
}

/** 分享页「方案演示」的开场预设：项目选定的模板对应的视觉主题与结构 */
export type ShowcasePreset = {
  theme: DeckThemeId
  framework: 'full' | 'story' | 'budget'
}

/**
 * 把项目里保存的模板标识（Projects.proposalTemplate）解析成「方案演示」的开场预设。
 * 模板不存在、已停用、是施工交底版（不对业主展示）时返回 null，由调用方回退到默认的 mono + full。
 * 返回的只有主题与结构，不包含模板标识——分享页是业主可见页面，不能把 slug 渲染出去。
 */
export function showcasePreset(
  v: unknown,
  list: ProposalTemplateDef[] = BUILTIN_PROPOSAL_TEMPLATES,
): ShowcasePreset | null {
  if (typeof v === 'string' && v.trim() === 'construction') return null
  const tpl = resolveProposalTemplate(v, list)
  if (!tpl || tpl.kind !== 'owner') return null
  if (tpl.framework !== 'full' && tpl.framework !== 'story' && tpl.framework !== 'budget')
    return null
  return { theme: tpl.theme, framework: tpl.framework }
}

/** 业主方案在前、施工交底在后（选择器、模板库、知识库都按这个顺序） */
export const ownerTemplates = (list: ProposalTemplateDef[]) =>
  list.filter((t) => t.kind === 'owner')

export type TemplateQuery = {
  audience?: string | null
  occasion?: string | null
  style?: string | null
  budgetSensitive?: boolean | null
}

/** 几乎每个模板都会出现的词，不参与打分 */
const STOP_WORDS = new Set([
  '业主',
  '客户',
  '方案',
  '适合',
  '项目',
  '家庭',
  '住宅',
  '模板',
  '一起',
  '需要',
])

const tokens = (s: string) =>
  s
    .toLowerCase()
    .split(/[\s,，、/·;；。()（）]+/)
    .flatMap((w) =>
      w.length > 2 && /[\u4e00-\u9fff]/.test(w)
        ? Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2))
        : [w],
    )
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w))

/**
 * 按客户画像推荐业主方案模板（AI 工具、模板库搜索共用）：
 * 把描述拆成词，与模板的适合客户、使用时机、外观特点和说明做匹配；预算敏感优先预算速览。
 */
export function recommendTemplates(list: ProposalTemplateDef[], q: TemplateQuery, limit = 3) {
  const owner = ownerTemplates(list)
  const queryWords = [
    ...new Set(tokens([q.audience, q.occasion, q.style].filter(Boolean).join(' '))),
  ]
  const scored = owner.map((t, index) => {
    const fields = [
      { text: t.audience, weight: 3, reason: `适合：${t.audience}` },
      { text: t.occasion, weight: 2, reason: `时机：${t.occasion}` },
      { text: t.highlights.join(' '), weight: 2, reason: `特点：${t.highlights.join('、')}` },
      { text: `${t.label} ${t.description}`, weight: 1, reason: t.description },
    ]
    let score = 0
    const reasons = new Set<string>()
    for (const w of queryWords) {
      for (const f of fields) {
        if (f.text.toLowerCase().includes(w)) {
          score += f.weight
          reasons.add(f.reason)
        }
      }
    }
    if (q.budgetSensitive && t.framework === 'budget') {
      score += 6
      reasons.add('预算敏感：先讲预算的精简版式')
    }
    return { template: t, score, reasons: [...reasons].slice(0, 3), index }
  })
  return scored.sort((a, b) => b.score - a.score || a.index - b.index).slice(0, limit)
}
