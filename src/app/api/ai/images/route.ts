import { NextResponse } from 'next/server'

import { appAuth } from '@/lib/app-auth'
import { isBusinessRejection, withPrepaidAi } from '@/lib/credit-charge'
import { getPayloadClient } from '@/lib/payload'
import { getPluginFlags } from '@/plugins/state'

import {
  IMAGE_MODELS,
  generateImage,
  imageGenerationConfigured,
  isImageModelId,
} from '@/plugins/ai-copilot/image-generation'

export const maxDuration = 300

export async function GET() {
  const user = await appAuth.getCurrentUser()
  if (!user) return NextResponse.json({ ok: false, error: '请先登录' }, { status: 401 })
  return NextResponse.json({
    ok: true,
    configured: imageGenerationConfigured(),
    models: IMAGE_MODELS.map((m) => ({
      id: m.id,
      name: m.name,
      description: m.description,
      sizes: m.sizes,
      cost: m.cost,
    })),
  })
}

export async function POST(request: Request) {
  const user = await appAuth.getCurrentUser()
  if (!user) return NextResponse.json({ ok: false, error: '请先登录' }, { status: 401 })
  const flags = await getPluginFlags(user.id)
  if (!flags['ai-copilot'])
    return NextResponse.json({ ok: false, error: 'AI 能力已关闭' }, { status: 404 })
  if (!imageGenerationConfigured()) {
    return NextResponse.json(
      { ok: false, error: '服务器尚未配置 AI_BAILIAN_TOKEN_PLAN_KEY' },
      { status: 503 },
    )
  }

  const body = (await request.json().catch(() => null)) as {
    prompt?: unknown
    model?: unknown
    size?: unknown
  } | null
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : ''
  if (!prompt) return NextResponse.json({ ok: false, error: '请输入图片描述' }, { status: 400 })
  if (prompt.length > 2000)
    return NextResponse.json({ ok: false, error: '描述最多 2000 字' }, { status: 400 })
  if (!isImageModelId(body?.model))
    return NextResponse.json({ ok: false, error: '不支持的图像模型' }, { status: 400 })

  const model = IMAGE_MODELS.find((m) => m.id === body.model)!
  const size =
    typeof body?.size === 'string' && (model.sizes as readonly string[]).includes(body.size)
      ? body.size
      : model.sizes[0]
  const payload = await getPayloadClient()
  try {
    const { result: image, balance } = await withPrepaidAi(
      payload,
      {
        user: user.id,
        delta: -model.cost,
        reason: `AI 生图 · ${model.name} · ${prompt.slice(0, 40)}`,
      },
      () => generateImage({ prompt, model: model.id as never, size, userId: user.id }),
    )
    return NextResponse.json({ ok: true, ...image, size, cost: model.cost, balance })
  } catch (error) {
    // 积分不足等业务拒绝必须原样返回 4xx，不能伪装成服务端故障。
    if (isBusinessRejection(error)) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status })
    }
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : '生图失败' },
      { status: 500 },
    )
  }
}
