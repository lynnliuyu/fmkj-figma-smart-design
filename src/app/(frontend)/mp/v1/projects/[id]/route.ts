import { fail, mpRoute, ok, readJson } from '@/lib/mp/http'
import { presentContract, presentProject } from '@/lib/mp/present'
import { presentProjectTemplates } from '@/lib/mp/templates'
import { loadProjectDocs } from '@/lib/project-docs'
import { getProjectRole, isShareExpired, type CollaboratorItem } from '@/lib/project-access'
import {
  formatQuoteTotalDisplay,
  isAllPendingQuote,
  isEmptyDraftQuote,
  isPositiveQuotePrice,
  quoteStatusLabel,
  yuan,
  type EmptyDraftQuoteLike,
} from '@/lib/quotes'
import { getPayloadClient } from '@/lib/payload'
import { readNeedProjectPool } from '@/lib/services/need-project-pool'
import { saveProjectInput, setProjectStatus } from '@/lib/services/project-service'
import { listTwin3dShells } from '@/lib/twin3d-payload'
import { getPluginFlags } from '@/plugins/state'

type MpShareInfo = {
  enabled: boolean
  token: string | null
  path: string | null
  hasPassword: boolean
  expiresAt: string | null
  expired: boolean
  canManage: boolean
}

function presentMpShare(raw: unknown, canManage: boolean): MpShareInfo {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      enabled: false,
      token: null,
      path: null,
      hasPassword: false,
      expiresAt: null,
      expired: false,
      canManage,
    }
  }
  const r = raw as Record<string, unknown>
  const token = typeof r.token === 'string' && r.token.trim().length >= 12 ? r.token.trim() : null
  const enabled = Boolean(token) && r.enabled !== false
  const expiresAt =
    typeof r.expiresAt === 'string' && r.expiresAt.trim() ? r.expiresAt.trim() : null
  const expired = isShareExpired({ expiresAt })
  const hasPassword = Boolean(typeof r.passwordHash === 'string' && r.passwordHash.trim())
  return {
    enabled,
    token: enabled ? token : null,
    path: enabled && token ? `/share/${encodeURIComponent(token)}` : null,
    hasPassword,
    expiresAt,
    expired,
    canManage,
  }
}

function countPendingQuoteItems(items: readonly unknown[] | null | undefined): number {
  if (!Array.isArray(items)) return 0
  let count = 0
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue
    const row = raw as { price?: unknown; pricePending?: unknown; pendingPrice?: unknown }
    if (isPositiveQuotePrice(row.price)) continue
    if (row.pricePending === true || row.pendingPrice === true) count++
  }
  return count
}

/** 项目详情：资料、只读 2D/3D 预览、安全业主分享状态、点位与预算概况、报价、合同与只读文档。 */
export const GET = mpRoute<{ id: string }>(async ({ request, user, params }) => {
  if (new URL(request.url).searchParams.get('view') === 'unassigned') {
    const unassigned = await readNeedProjectPool(await getPayloadClient(), params.id, user.id)
    return unassigned
      ? ok({ unassigned }, { headers: { 'Cache-Control': 'private, no-store' } })
      : fail(404, '项目不存在或已被删除')
  }
  const d = await loadProjectDocs(params.id, user, 'all')
  if (!d) return fail(404, '项目不存在或已被删除')
  const payload = await getPayloadClient()
  const quoteIds = d.quotes.map((q) => q.id)
  const flagsP = getPluginFlags(d.owner?.id ?? user.id)
  const [flags, templates, metaDoc, rawQuotesRes] = await Promise.all([
    flagsP,
    flagsP.then((f) => (f.proposal ? presentProjectTemplates(user, d.proposalTemplate) : null)),
    // shareConfig 字段仅限 CMS 管理员读权限；在 loadProjectDocs 鉴权通过后仅按当前项目 ID 读取脱敏元数据与 3D 壳体状态
    payload
      .findByID({
        collection: 'projects',
        id: d.project.id,
        depth: 0,
        overrideAccess: true,
        select: { owner: true, collaborators: true, shareConfig: true, twin3d: true } as never,
      })
      .catch(() => null),
    quoteIds.length
      ? payload
          .find({
            collection: 'quotes',
            where: { id: { in: quoteIds } },
            limit: quoteIds.length,
            depth: 0,
            user,
            overrideAccess: false,
            select: {
              items: true,
              fees: true,
              discount: true,
              total: true,
              status: true,
            },
          })
          .catch(() => null)
      : Promise.resolve(null),
  ])
  const id = String(d.project.id)
  const latestQuote = d.quotes[0] ?? null
  const tpl = templates?.current ?? null

  const meta = metaDoc as {
    owner?: unknown
    collaborators?: CollaboratorItem[] | null
    shareConfig?: unknown
    twin3d?: unknown
  } | null
  const canManageShare =
    getProjectRole(
      {
        owner: (meta?.owner ?? d.project.owner) as never,
        collaborators:
          meta?.collaborators ??
          (d.project as { collaborators?: CollaboratorItem[] | null }).collaborators ??
          null,
      },
      user.id,
    ) === 'owner'
  const share = presentMpShare(meta?.shareConfig, canManageShare)

  const shells = listTwin3dShells(meta?.twin3d ?? (d.project as { twin3d?: unknown }).twin3d, {
    redactForShare: true,
  })
  const twin3dSheetIds = new Set(
    shells.map((s) => s.sheetId).filter((sid): sid is string => Boolean(sid)),
  )
  const hasLegacySingleTwin3d = shells.some((s) => s.sheetId === null)
  const primarySheetId = d.sheets.find((s) => s.url)?.id ?? d.sheets[0]?.id ?? null
  const preview = {
    hasTwin3d: shells.length > 0,
    twin3dFloorCount: shells.length,
    sheets: d.sheets.map((s) => ({
      id: s.id,
      name: s.name,
      url: s.url,
      index: s.index,
      pointCount: d.points.filter((p) => p.sheetId === s.id).length,
      hasTwin3d: twin3dSheetIds.has(s.id) || (hasLegacySingleTwin3d && primarySheetId === s.id),
    })),
  }

  const rawQuoteById = new Map<string, EmptyDraftQuoteLike>()
  for (const rq of rawQuotesRes?.docs ?? []) {
    rawQuoteById.set(String(rq.id), rq as unknown as EmptyDraftQuoteLike)
  }
  if (d.quote) {
    const activeId = String(d.quote.id)
    if (!rawQuoteById.has(activeId)) {
      rawQuoteById.set(activeId, d.quote as unknown as EmptyDraftQuoteLike)
    }
  }

  return ok(
    {
      project: presentProject(d.project, {
        quoteCount: d.quotes.length,
        contractStatus: d.contract?.status ?? null,
        pointCount: d.points.length,
      }),
      owner: d.owner
        ? { id: String(d.owner.id), name: d.owner.name, phone: d.owner.phone ?? null }
        : null,
      preview,
      share,
      summary: {
        points: d.points.length,
        rooms: d.rooms.length,
        sheets: d.sheets.length,
        total: d.total,
        pending: d.pending,
        categories: d.categories.map((c) => ({
          slug: c.slug,
          name: c.name,
          color: c.color,
          count: c.count,
          amount: c.amount,
        })),
        floors: d.floors.map((f) => ({
          name: f.floorName,
          sheetName: f.sheetName,
          points: f.pointCount,
          rooms: f.roomCount,
          subtotal: f.subtotal,
        })),
      },
      quotes: d.quotes.map((q) => {
        const rawQuote = rawQuoteById.get(q.id)
        return {
          id: q.id,
          title: q.title,
          total: q.total,
          totalDisplay: rawQuote ? formatQuoteTotalDisplay(q.total, rawQuote) : yuan(q.total),
          allPending: rawQuote ? isAllPendingQuote(rawQuote) : false,
          emptyDraft: rawQuote ? isEmptyDraftQuote(rawQuote) : false,
          pendingItems: rawQuote ? countPendingQuoteItems(rawQuote.items) : 0,
          status: q.status,
          statusLabel: quoteStatusLabel(q.status),
          scope: q.scope,
        }
      }),
      contract: d.contract ? presentContract(d.contract) : null,
      proposal: tpl
        ? {
            slug: tpl.slug,
            label: tpl.label,
            thumb: tpl.thumb,
            audience: tpl.audience,
            chosen: templates!.chosen,
            count: templates!.options.length,
          }
        : null,
      documents: [
        {
          key: 'plans',
          title: '点位图',
          note: '每张图纸一页，附设备图例和统计',
          path: `/print/projects/${id}/plans`,
        },
        {
          key: 'checklist',
          title: '点位交底清单',
          note: '给安装团队逐点核对',
          path: `/print/projects/${id}/checklist`,
        },
        ...(tpl
          ? [
              {
                key: 'proposal',
                title: '方案演示',
                note: `${tpl.label} · 横版多页方案`,
                path: `/print/projects/${id}/proposal?template=${encodeURIComponent(tpl.slug)}`,
              },
            ]
          : []),
        ...(latestQuote
          ? [
              {
                key: 'quote',
                title: '报价单',
                note: latestQuote.title,
                path: `/print/quotes/${latestQuote.id}`,
              },
            ]
          : []),
        ...(d.contract
          ? [
              {
                key: 'contract',
                title: '合同',
                note: d.contract.number,
                path: `/print/contracts/${d.contract.id}`,
              },
            ]
          : []),
        ...(flags['after-sales']
          ? [
              {
                key: 'after-sales',
                title: '售后维保卡',
                note: '质保权益、设备台账与维保记录',
                path: `/print/projects/${id}/after-sales`,
              },
            ]
          : []),
      ],
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  )
})

/** 修改项目资料；body.status = archived / active 时为归档 / 恢复。 */
export const PUT = mpRoute<{ id: string }>(async ({ request, user, params }) => {
  const body = await readJson(request)
  if (body.status === 'archived' || body.status === 'active') {
    const r = await setProjectStatus(user, params.id, body.status)
    return r.ok ? ok({ id: r.id }) : fail(400, r.error)
  }
  delete body.owner
  const result = await saveProjectInput(user, params.id, body)
  if (!result.ok)
    return Response.json(
      { ok: false, error: result.error, fieldErrors: result.fieldErrors },
      { status: 400 },
    )
  return ok({ id: result.id })
})
