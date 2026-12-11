import { NextResponse } from 'next/server'

import { appAuth } from '@/lib/app-auth'
import { isBusinessRejection, withPrepaidAi } from '@/lib/credit-charge'
import { getPayloadClient } from '@/lib/payload'
import {
  IMAGE_MODELS,
  generateImage,
  imageGenerationConfigured,
  isImageModelId,
} from '@/plugins/ai-copilot/image-generation'
import { getPluginFlags } from '@/plugins/state'

export const maxDuration = 300

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status })

export async function GET() {
  const user = await appAuth.getCurrentUser()
  if (!user) return NextResponse.json({ ok: false, error: '请先登录' }, { status: 401 })
  return NextResponse.json({
    ok: true,
    configured: imageGenerationConfigured(),
    models: IMAGE_MODELS.map(({ id, name, description, sizes, cost }) => ({
      id,
      name,
      description,
      sizes,
      cost,
    })),
  })
}

export async function POST(request: Request) {
  const user = await appAuth.getCurrentUser()
  if (!user) return NextResponse.json({ ok: false, error: '请先登录' }, { status: 401 })
  if (!(await getPluginFlags(user.id))['ai-copilot']) return fail('AI 能力已关闭', 404)
  if (!imageGenerationConfigured()) return fail('服务器尚未配置 AI_BAILIAN_TOKEN_PLAN_KEY', 503)

  const body = (await request.json().catch(() => null)) as {
    prompt?: unknown
    model?: unknown
    size?: unknown
  } | null
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : ''
  if (!prompt) return fail('请输入图片描述', 400)
  if (prompt.length > 2000) return fail('描述最多 2000 字', 400)
  if (!isImageModelId(body?.model)) return fail('不支持的图像模型', 400)

  const model = IMAGE_MODELS.find((m) => m.id === body.model)!
  const size =
    typeof body?.size === 'string' && (model.sizes as readonly string[]).includes(body.size)
      ? body.size
      : model.sizes[0]
  try {
    const { result: image, balance } = await withPrepaidAi(
      await getPayloadClient(),
      {
        user: user.id,
        delta: -model.cost,
        reason: `AI 生图 · ${model.name} · ${prompt.slice(0, 40)}`,
      },
      () => generateImage({ prompt, model: model.id as never, size, userId: user.id }),
    )
    return NextResponse.json({ ok: true, ...image, size, cost: model.cost, balance })
  } catch (error) {
    if (isBusinessRejection(error)) return fail(error.message, error.status)
    return fail(error instanceof Error ? error.message : '生图失败', 500)
  }
}
