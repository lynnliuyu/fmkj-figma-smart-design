import { relId } from '@/lib/access'
import { fail, mpPublicRoute, ok } from '@/lib/mp/http'
import { getOwnerLead, ownerProjectId } from '@/lib/mp/owner-auth'
import { getPayloadClient } from '@/lib/payload'

/** 使用需求单已有的项目访问范围，草稿和内部备注不进入业主报价。 */
export const GET = mpPublicRoute(async (request) => {
  const lead = await getOwnerLead(request)
  if (!lead) return fail(401, '需求单凭证无效，请重新打开方案', 'UNAUTHORIZED')
  const id = new URL(request.url).pathname.split('/').filter(Boolean).at(-2)
  const projectId = ownerProjectId(lead)
  if (!projectId || projectId !== id) return fail(404, '项目不存在或无权查看')

  const payload = await getPayloadClient()
  const project = await payload
    .findByID({
      collection: 'projects',
      id: projectId,
      overrideAccess: true,
      depth: 0,
      select: { finalQuote: true },
    })
    .catch(() => null)
  if (!project) return fail(404, '项目不存在或无权查看')

  const finalQuoteId = relId(project.finalQuote)
  const findQuote = (quoteId?: string) =>
    payload
      .find({
        collection: 'quotes',
        overrideAccess: true,
        depth: 0,
        limit: 1,
        sort: ['status', '-updatedAt'],
        where: {
          project: { equals: projectId },
          status: { in: ['sent', 'accepted'] },
          ...(quoteId ? { id: { equals: quoteId } } : {}),
        },
        select: {
          title: true,
          status: true,
          items: true,
          fees: true,
          discount: true,
          total: true,
          updatedAt: true,
        },
      })
      .then((result) => result.docs[0])
  const final = finalQuoteId ? await findQuote(finalQuoteId) : null
  const quote = final ?? (await findQuote())
  return ok(
    {
      quote: quote
        ? {
            title: quote.title,
            status: quote.status,
            updatedAt: quote.updatedAt,
            total: quote.total ?? 0,
            discount: quote.discount ?? 0,
            items: (quote.items ?? []).map(({ name, sku, unit, quantity, price }) => ({
              name,
              sku,
              unit,
              quantity,
              price,
            })),
            fees: (quote.fees ?? []).map(({ name, amount }) => ({ name, amount })),
          }
        : null,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
})
