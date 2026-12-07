import { handleGoProductRedirect } from '@/lib/jd-redirect'

export const dynamic = 'force-dynamic'

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params
  return handleGoProductRedirect(id)
}

export async function HEAD(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params
  return handleGoProductRedirect(id)
}
