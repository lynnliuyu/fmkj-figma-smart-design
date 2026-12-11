import { appAuth } from '@/lib/app-auth'
import {
  channelNotFoundResponse,
  decodeChannelKeyParam,
  handleDeleteChannel,
  handleUpdateChannel,
  readJsonBody,
  rejectCrossOrigin,
} from '@/lib/ai-channels-http'
import { getPayloadClient } from '@/lib/payload'

export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ key: string }> }

/** 修改 / 删除当前登录成员自己的一个 AI 渠道 */
export async function PATCH(request: Request, { params }: RouteContext) {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin
  const user = await appAuth.getCurrentUser()
  if (!user) return Response.json({ ok: false, error: '请先登录' }, { status: 401 })
  const channelKey = decodeChannelKeyParam((await params).key)
  if (channelKey === null) return channelNotFoundResponse()
  return handleUpdateChannel(
    { userId: String(user.id), payload: await getPayloadClient() },
    channelKey,
    await readJsonBody(request),
  )
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin
  const user = await appAuth.getCurrentUser()
  if (!user) return Response.json({ ok: false, error: '请先登录' }, { status: 401 })
  const channelKey = decodeChannelKeyParam((await params).key)
  if (channelKey === null) return channelNotFoundResponse()
  return handleDeleteChannel(
    { userId: String(user.id), payload: await getPayloadClient() },
    channelKey,
  )
}
