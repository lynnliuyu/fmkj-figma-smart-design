import { appAuth } from '@/lib/app-auth'
import {
  handleCreateChannel,
  handleListChannels,
  readJsonBody,
  rejectCrossOrigin,
} from '@/lib/ai-channels-http'
import { getPayloadClient } from '@/lib/payload'

export const dynamic = 'force-dynamic'

/** 当前登录成员自己的 AI 渠道（列表 / 新建） */
export async function GET(request: Request) {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin
  const user = await appAuth.getCurrentUser()
  if (!user) return Response.json({ ok: false, error: '请先登录' }, { status: 401 })
  return handleListChannels({ userId: String(user.id), payload: await getPayloadClient() })
}

export async function POST(request: Request) {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin
  const user = await appAuth.getCurrentUser()
  if (!user) return Response.json({ ok: false, error: '请先登录' }, { status: 401 })
  return handleCreateChannel(
    { userId: String(user.id), payload: await getPayloadClient() },
    await readJsonBody(request),
  )
}
