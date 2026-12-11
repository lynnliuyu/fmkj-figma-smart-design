import { APIError, ValidationError, type CollectionSlug } from 'payload'

import { getPayloadClient } from '@/lib/payload'
import type { User } from '@/payload-types'

/** 服务端业务模块共用的轻校验、日期解析与简单写操作封装（不泄漏 500 内部错误）。 */
export const trimText = (v: unknown, max: number) =>
  typeof v === 'string' ? v.trim().slice(0, max) : ''

export const finiteNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN)

export const round2 = (n: number) => Math.round(n * 100) / 100

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

/** 校验 YYYY-MM-DD 日期并转为上海中午 ISO 字符串（避免跨时区显示成前一天）。 */
export function parseShanghaiDay(v: unknown, strictCalendar = false): string | null {
  if (typeof v !== 'string' || !DAY_RE.test(v)) return null
  const d = new Date(`${v}T12:00:00+08:00`)
  if (!Number.isFinite(d.getTime())) return null
  if (strictCalendar && d.toISOString().slice(0, 10) !== v) return null
  return d.toISOString()
}

export function serviceFailure(
  tag: string,
  error: unknown,
  fallback: string,
  opts: {
    forbidden: string
    notFound: string
    validationMessage?: string
    firstValidationError?: boolean
  },
): string {
  if (error instanceof ValidationError) {
    if (opts.firstValidationError) {
      const msg = error.data?.errors?.find((e) => e.message)?.message
      if (msg) return msg
    }
    return opts.validationMessage ?? '有字段未通过校验，请检查后重试'
  }
  if (error instanceof APIError && error.status < 500) return error.message
  const status = (error as { status?: number })?.status
  if (status === 403) return opts.forbidden
  if (status === 404) return opts.notFound
  console.error(`[${tag}]`, fallback, error)
  return fallback
}

export async function updateDocStatus(
  collection: CollectionSlug,
  user: User,
  id: string,
  status: string,
  onErr: (error: unknown) => string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const payload = await getPayloadClient()
    await payload.update({
      collection,
      id,
      data: { status } as never,
      user,
      overrideAccess: false,
      depth: 0,
      select: { status: true } as never,
    })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: onErr(error) }
  }
}

export async function deleteDocById(
  collection: CollectionSlug,
  user: User,
  id: string,
  onErr: (error: unknown) => string,
  select?: Record<string, true>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const payload = await getPayloadClient()
    await payload.delete({
      collection,
      id,
      user,
      overrideAccess: false,
      ...(select ? { depth: 0, select: select as never } : {}),
    })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: onErr(error) }
  }
}
