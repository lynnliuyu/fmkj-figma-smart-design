import { NextResponse } from 'next/server'

import { appAuth } from '@/lib/app-auth'
import { isBusinessRejection, withPrepaidAi } from '@/lib/credit-charge'
import { getPayloadClient } from '@/lib/payload'
import { STYLE_TEMPLATES } from '@/lib/style-templates'
import {
  STYLE_TRANSFER_COST,
  StyleTransferError,
  extractSanitizedErrno,
  generateStyledFloorPlan,
  styleTransferConfigured,
} from '@/plugins/ai-copilot/style-transfer'
import { getPluginFlags } from '@/plugins/state'

export const maxDuration = 300

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status })

export async function GET() {
  const user = await appAuth.getCurrentUser()
  if (!user) return NextResponse.json({ ok: false, error: '请先登录' }, { status: 401 })
  return NextResponse.json({
    ok: true,
    configured: styleTransferConfigured(),
    cost: STYLE_TRANSFER_COST,
    templates: STYLE_TEMPLATES.map(({ id, name, description, file }) => ({
      id,
      name,
      description,
      file,
    })),
  })
}

function resolveStyleTransferHttpStatus(error: StyleTransferError): 400 | 502 | 503 {
  if (error.kind === 'client') return 400
  if (error.status === 503 || error.status === 429) return 503
  return 502
}

export async function POST(request: Request) {
  const user = await appAuth.getCurrentUser()
  if (!user) return NextResponse.json({ ok: false, error: '请先登录' }, { status: 401 })
  if (!(await getPluginFlags(user.id))['ai-copilot']) return fail('AI 能力已关闭', 404)
  if (!styleTransferConfigured()) return fail('服务器尚未配置 AI_APIKEY_FAN_KEY', 503)

  const body = (await request.json().catch(() => null)) as {
    sourceImage?: unknown
    styleId?: unknown
    note?: unknown
  } | null
  const sourceImage = typeof body?.sourceImage === 'string' ? body.sourceImage : ''
  const styleId = typeof body?.styleId === 'string' ? body.styleId : ''
  const note = typeof body?.note === 'string' ? body.note : ''
  if (!sourceImage) return fail('请上传户型图', 400)
  if (!styleId) return fail('请选择风格模板', 400)

  try {
    const { result: image, balance } = await withPrepaidAi(
      await getPayloadClient(),
      { user: user.id, delta: -STYLE_TRANSFER_COST, reason: 'AI 户型图风格化 · 风格模板' },
      () => generateStyledFloorPlan({ sourceImage, styleId, note, userId: user.id }),
    )
    return NextResponse.json({ ok: true, ...image, cost: STYLE_TRANSFER_COST, balance })
  } catch (error) {
    if (error instanceof StyleTransferError) {
      const httpStatus = resolveStyleTransferHttpStatus(error)
      if (error.kind === 'upstream') {
        console.warn('[ai/images/style]', {
          stage: 'route_upstream',
          status: httpStatus,
          ...(typeof error.status === 'number' ? { upstreamStatus: error.status } : {}),
        })
      }
      return fail(error.message, httpStatus)
    }
    if (isBusinessRejection(error)) {
      return fail(error.message, error.status)
    }
    console.warn('[ai/images/style]', {
      stage: 'route_unexpected',
      errno: extractSanitizedErrno(error),
    })
    return fail('风格化失败，请稍后重试', 500)
  }
}
