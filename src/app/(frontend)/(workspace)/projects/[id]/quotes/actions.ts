'use server'

import { redirect } from 'next/navigation'

import { appAuth } from '@/lib/app-auth'
import { getCatalog } from '@/lib/cached-data'
import { getPayloadClient } from '@/lib/payload'
import { inferScopeFromTitle, isPointScope, type PointScope } from '@/lib/point-scopes'
import { setProjectDefault } from '@/lib/project-defaults'
import {
  createQuoteForProject,
  deleteQuoteById,
  quoteFailure,
  saveQuoteInput,
  summarizePointMapForQuote,
  type QuoteInput,
  type SaveQuoteResult,
} from '@/lib/services/quote-service'
import { assertWorkspaceAccess, checkWorkspaceAccess } from '@/lib/workspace-access-server'

import {
  buildMergedSyncQuoteItems,
  formatScopedQuoteTitle,
  type PreservedQuoteRow,
} from './sync-merge'

export type { PreservedQuoteRow, QuoteInput, SaveQuoteResult }

/** 报价的业务规则在 src/lib/services/quote-service.ts，网页和微信小程序共用。 */

const quoteHref = (projectId: string, quoteId: string, pending?: number) =>
  `/projects/${projectId}/quotes/${quoteId}${pending ? `?pending=${pending}` : ''}`

/** 从项目点位图生成草稿报价，生成后打开报价单。 */
export async function createQuoteFromProject(form: FormData) {
  await assertWorkspaceAccess()
  const user = await appAuth.getCurrentUser()
  if (!user) redirect('/login')
  const projectId = String(form.get('projectId') ?? '')
  const result = await createQuoteForProject(user, projectId, form.get('scope'))
  if (!result.ok) {
    if (result.status === 404) redirect('/projects')
    redirect(`/projects/${projectId}/quotes?error=${encodeURIComponent(result.error)}`)
  }
  redirect(quoteHref(projectId, result.quoteId, result.pending))
}

/**
 * 把点位图的最新点位同步到已有报价单：
 * - 保留临时改价、换过的型号、待报价（pricePending）、0 元赠品、附加费用与手工加入的同范围目录增项；
 * - 切换同步范围（如 不含灯具 → 全部点位）时，从受校验的 preservedRows 还原先前隐藏行的人工单价与换型；
 * - 服务端执行二次差量检查：标题与明细完全一致时跳过写库，保证并发与重试幂等。
 */
export async function syncQuoteFromPointMap(
  quoteId: string,
  explicitScope?: PointScope,
  preservedRows?: PreservedQuoteRow[],
): Promise<
  | { ok: true; quoteId: string; pending: number; total: number; scope: PointScope }
  | { ok: false; error: string }
> {
  const gate = await checkWorkspaceAccess()
  if (!gate.ok) return gate
  const user = await appAuth.getCurrentUser()
  if (!user) return { ok: false, error: '登录已过期，请重新登录' }

  const payload = await getPayloadClient()
  const quote = await payload
    .findByID({ collection: 'quotes', id: quoteId, depth: 0, user, overrideAccess: false })
    .catch(() => null)
  if (!quote) return { ok: false, error: '报价不存在或已被删除' }
  const projectId =
    typeof quote.project === 'object' ? String(quote.project.id) : String(quote.project ?? '')
  if (!projectId) return { ok: false, error: '该报价未关联项目' }
  const project = await payload
    .findByID({ collection: 'projects', id: projectId, depth: 0, user, overrideAccess: false })
    .catch(() => null)
  if (!project) return { ok: false, error: '关联的项目不存在' }

  const scope: PointScope = isPointScope(explicitScope)
    ? explicitScope
    : inferScopeFromTitle(quote.title)
  const { byId, summary, entries } = summarizePointMapForQuote(
    project.pointMap,
    project.defaultProducts,
    project.platform,
    await getCatalog(),
    scope,
  )

  const { items: nextItems, changed } = buildMergedSyncQuoteItems({
    storedItems: quote.items ?? [],
    entries,
    summaryProducts: summary.products,
    byId,
    scope,
    preservedRows,
  })
  const nextTitle = formatScopedQuoteTitle(quote.title, scope)

  if (!changed && nextTitle === (quote.title ?? '')) {
    return { ok: true, quoteId, pending: summary.pendingTotal, total: quote.total ?? 0, scope }
  }

  try {
    const updated = await payload.update({
      collection: 'quotes',
      id: quoteId,
      data: { title: nextTitle, items: nextItems as never },
      user,
      overrideAccess: false,
      depth: 0,
      select: { total: true },
    })
    return { ok: true, quoteId, pending: summary.pendingTotal, total: updated.total ?? 0, scope }
  } catch (error) {
    return { ok: false, error: quoteFailure(error, '同步失败，请稍后重试') }
  }
}

/** 在报价里换型号时，可同时把新型号设为项目默认型号。 */
export async function setQuoteProjectDefault(
  projectId: string,
  deviceType: string,
  productId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const gate = await checkWorkspaceAccess()
  if (!gate.ok) return gate
  const user = await appAuth.getCurrentUser()
  if (!user) return { ok: false, error: '登录已过期，请重新登录' }
  const result = await setProjectDefault(user, projectId, deviceType, productId)
  return result.ok ? { ok: true } : { ok: false, error: result.error }
}

export async function saveQuote(id: string, input: QuoteInput): Promise<SaveQuoteResult> {
  const gate = await checkWorkspaceAccess()
  if (!gate.ok) return gate
  const user = await appAuth.getCurrentUser()
  if (!user) return { ok: false, error: '登录已过期，请重新登录' }
  return saveQuoteInput(user, id, input)
}

export async function deleteQuote(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const gate = await checkWorkspaceAccess()
  if (!gate.ok) return gate
  const user = await appAuth.getCurrentUser()
  if (!user) return { ok: false, error: '登录已过期，请重新登录' }
  return deleteQuoteById(user, id)
}
