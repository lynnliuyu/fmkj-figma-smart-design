import { getPayloadClient } from '@/lib/payload'
import {
  handleMpProductTaobaoTpwd,
  TB_CATALOG_SELECT_FIELDS,
  type TbTpwdLookup,
} from '@/lib/product-tb'

export const dynamic = 'force-dynamic'

const tbLookupSelect = {
  name: true,
  status: true,
  ...TB_CATALOG_SELECT_FIELDS,
} as const

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params
  const lookup: TbTpwdLookup = async (cleanId) => {
    const payload = await getPayloadClient()
    const doc = await payload
      .findByID({
        collection: 'products',
        id: cleanId,
        depth: 0,
        overrideAccess: true,
        select: tbLookupSelect,
      })
      .catch(() => null)
    return doc as Awaited<ReturnType<TbTpwdLookup>>
  }
  return handleMpProductTaobaoTpwd(id, lookup)
}
