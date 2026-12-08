import type { Metadata } from 'next'

import { DemoStudioClient } from '@/components/demo/demo-studio-client'
import { APP_NAME } from '@/lib/brand'
import { getPayloadClient } from '@/lib/payload'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'

export const metadata: Metadata = {
  title: `示例 3D 智能空间 · ${APP_NAME}`,
  description:
    '免登录直接体验繁梦空间 10.7m×10.6m 改善三居实时 3D 全屋智能空间：360° 自由漫游、昼夜天气与水地暖透视、2D 点位平面与分系统报价清单联动。',
  alternates: { canonical: '/demo' },
}

export const dynamic = 'force-dynamic'

/**
 * 服务端优先读取示范库项目的 3D 载荷；
 * 若当前环境无示范项目或未配置 3D 壳，返回 `null`，由 `twin-3d` 引擎直接原生运行
 * 老板 55 轮调优的 `REFERENCE_RESIDENCE_PLAN`（10.7m×10.6m 改善三居），严禁用小户型兜底覆盖。
 */
async function loadLiveDemoTwinPayload(): Promise<EeveeProjectTwinPayload | null> {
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
        return assembled
      }
    }
  } catch {
    // 离线或无演示数据库时交由 twin-3d 原生运行内置 REFERENCE_RESIDENCE_PLAN
  }
  return null
}

export default async function DemoPage() {
  const livePayload = await loadLiveDemoTwinPayload()
  return <DemoStudioClient livePayload={livePayload} />
}
