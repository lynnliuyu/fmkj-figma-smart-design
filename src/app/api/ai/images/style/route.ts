import { NextResponse } from 'next/server'

import { appAuth } from '@/lib/app-auth'
import { isBusinessRejection, withPrepaidAi } from '@/lib/credit-charge'
import { getPayloadClient } from '@/lib/payload'
import { STYLE_TEMPLATES } from '@/lib/style-templates'
import { getPluginFlags } from '@/plugins/state'
import {
  STYLE_TRANSFER_COST,
  StyleTransferError,
  generateStyledFloorPlan,
  styleTransferConfigured,
} from '@/plugins/ai-copilot/style-transfer'

export const maxDuration = 300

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

export async function POST(request: Request) {
  const user = await appAuth.getCurrentUser()
  if (!user) return NextResponse.json({ ok: false, error: '请先登录' }, { status: 401 })
  const flags = await getPluginFlags(user.id)
  if (!flags['ai-copilot'])
    return NextResponse.json({ ok: false, error: 'AI 能力已关闭' }, { status: 404 })
  if (!styleTransferConfigured()) {
    return NextResponse.json(
      { ok: false, error: '服务器尚未配置 AI_APIKEY_FAN_KEY' },
      { status: 503 },
    )
  }

  const body = (await request.json().catch(() => null)) as {
    sourceImage?: unknown
    styleId?: unknown
    note?: unknown
  } | null
  const sourceImage = typeof body?.sourceImage === 'string' ? body.sourceImage : ''
  const styleId = typeof body?.styleId === 'string' ? body.styleId : ''
  const note = typeof body?.note === 'string' ? body.note : ''
  if (!sourceImage) return NextResponse.json({ ok: false, error: '请上传户型图' }, { status: 400 })
  if (!styleId) return NextResponse.json({ ok: false, error: '请选择风格模板' }, { status: 400 })

  const payload = await getPayloadClient()
  try {
    const { result: image, balance } = await withPrepaidAi(
      payload,
      {
        user: user.id,
        delta: -STYLE_TRANSFER_COST,
        reason: 'AI 户型图风格化 · 风格模板',
      },
      () => generateStyledFloorPlan({ sourceImage, styleId, note, userId: user.id }),
    )
    return NextResponse.json({ ok: true, ...image, cost: STYLE_TRANSFER_COST, balance })
  } catch (error) {
    const status = isBusinessRejection(error)
      ? error.status
      : error instanceof StyleTransferError
        ? 400
        : 500
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : '风格化失败' },
      { status },
    )
  }
}
