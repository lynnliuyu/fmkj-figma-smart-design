import { appAuth } from '@/lib/app-auth'
import {
  channelNotFoundResponse,
  decodeChannelKeyParam,
  handleTestChannel,
  rejectCrossOrigin,
} from '@/lib/ai-channels-http'
import { getPayloadClient } from '@/lib/payload'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

/** 测试当前登录成员自己的一个 AI 渠道连通性 */
export async function POST(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin
  const user = await appAuth.getCurrentUser()
  if (!user) return Response.json({ ok: false, error: '请先登录' }, { status: 401 })
  const channelKey = decodeChannelKeyParam((await params).key)
  if (channelKey === null) return channelNotFoundResponse()
  return handleTestChannel(
    { userId: String(user.id), payload: await getPayloadClient() },
    channelKey,
  )
}
