import type { Metadata } from 'next'

import { createStaticDemoTwinPayload } from '@/components/demo/demo-fallback-payload'
import { DemoStudioClient } from '@/components/demo/demo-studio-client'
import { APP_NAME } from '@/lib/brand'
import { getPayloadClient } from '@/lib/payload'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'

export const metadata: Metadata = {
  title: `示例 3D 智能空间 · ${APP_NAME}`,
  description:
    '免登录直接体验繁梦空间实时 3D 全屋智能空间：360° 自由漫游、白天/夜间灯光切换、2D 点位平面与分系统实时报价清单联动。',
  alternates: { canonical: '/demo' },
}

export const dynamic = 'force-dynamic'

/**
 * 服务端优先读取与 `/api/share/demo/twin-3d/data` 同源的示范项目 3D 载荷；
 * 若当前环境无示范库或数据库离线，毫秒级无报错兜底至内置真实示范户型静态载荷，保证 100% 秒进真实 3D 空间。
 */
async function loadDemoTwinPayload(): Promise<{
  payload: EeveeProjectTwinPayload
  source: 'live' | 'fallback'
}> {
  try {
    const payloadClient = await getPayloadClient()
    const demoRes = await payloadClient.find({
      collection: 'projects',
      where: { isDemoTemplate: { equals: true } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
      select: {
        name: true,
        community: true,
        platform: true,
        pointMap: true,
        defaultProducts: true,
        finalQuote: true,
        twin3d: true,
      },
    })
    const doc = demoRes.docs[0]
    if (doc) {
      const assembled = await assembleProjectTwinPayload({
        project: {
          id: String(doc.id),
          name: doc.name,
          community: doc.community,
          platform: doc.platform,
          pointMap: doc.pointMap,
          defaultProducts: doc.defaultProducts,
          finalQuote: doc.finalQuote,
          twin3d: (doc as unknown as { twin3d?: unknown }).twin3d ?? null,
        },
        redactForShare: true,
      })
      if (assembled && assembled.shell?.walls?.length) {
        return { payload: assembled, source: 'live' }
      }
    }
  } catch {
    // 离线或无演示数据库时静默降级至内置示范载荷
  }
  return { payload: createStaticDemoTwinPayload(), source: 'fallback' }
}

export default async function DemoPage() {
  const { payload, source } = await loadDemoTwinPayload()
  return <DemoStudioClient initialPayload={payload} initialSource={source} />
}
