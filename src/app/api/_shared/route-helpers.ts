import { appAuth } from '@/lib/app-auth'
import { getPayloadClient } from '@/lib/payload'
import { loadEditableProject, readableError } from '@/lib/project-guards'
import { rejectCrossOrigin } from '@/lib/same-origin'

export type AuthUser = NonNullable<Awaited<ReturnType<typeof appAuth.getCurrentUser>>>

export const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' } as const

export const jsonNoStore = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: NO_STORE_HEADERS })

export const failJson = (status: number, error: string, extra?: Record<string, unknown>) =>
  Response.json({ ok: false, error, ...extra }, { status })

export const failNoStore = (status: number, error: string, extra?: Record<string, unknown>) =>
  Response.json({ ok: false, error, ...extra }, { status, headers: NO_STORE_HEADERS })

export async function requireApiUser(
  request?: Request,
  options?: { checkOrigin?: boolean; unauthorizedMessage?: string; noStore?: boolean },
): Promise<AuthUser | Response> {
  if (options?.checkOrigin && request) {
    const crossOrigin = rejectCrossOrigin(request)
    if (crossOrigin) return crossOrigin
  }
  const user = await appAuth.getCurrentUser()
  if (!user) {
    const msg = options?.unauthorizedMessage ?? '登录已过期，请重新登录'
    return options?.noStore ? failNoStore(401, msg) : failJson(401, msg)
  }
  return user
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  const body = (await request.json().catch(() => null)) as unknown
  return body && typeof body === 'object' ? (body as Record<string, unknown>) : null
}

export const optionalTrimmedString = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null

export async function resolveEditableProject(id: string, user: AuthUser, fallbackError: string) {
  const payload = await getPayloadClient()
  try {
    const editable = await loadEditableProject(payload, id, user)
    return { payload, editable }
  } catch (error: unknown) {
    const status = (error as { status?: number })?.status ?? 500
    return failJson(status, readableError(error, fallbackError))
  }
}

export function pickTwinProjectFields(project: {
  id: string | number
  name: string
  community?: string | null
  platform?: string | null
  pointMap?: unknown
  defaultProducts?: unknown
  finalQuote?: unknown
  twin3d?: unknown
}) {
  return {
    id: String(project.id),
    name: project.name,
    community: project.community,
    platform: project.platform,
    pointMap: project.pointMap,
    defaultProducts: project.defaultProducts,
    finalQuote: project.finalQuote,
    twin3d: project.twin3d ?? null,
  }
}
