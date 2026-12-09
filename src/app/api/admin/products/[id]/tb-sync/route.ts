import { handleAdminProductTbGet, handleAdminProductTbSync } from '@/lib/admin-tb-sync'

export const dynamic = 'force-dynamic'

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params
  return handleAdminProductTbGet(request, id)
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params
  return handleAdminProductTbSync(request, id)
}
