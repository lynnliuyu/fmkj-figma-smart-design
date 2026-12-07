import { handleAdminProductJdSync } from '@/lib/admin-jd-sync'

export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params
  return handleAdminProductJdSync(request, id)
}
