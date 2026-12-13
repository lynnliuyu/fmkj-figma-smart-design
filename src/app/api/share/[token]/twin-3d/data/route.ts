import { failJson, jsonNoStore, pickTwinProjectFields } from '@/app/api/_shared/route-helpers'
import { resolveShareProjectAccess, toShareBackdropUrl } from '@/lib/share-link'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'

/** 业主免登录分享 3D 载荷接口（索引直查 + 白名单校验 + 私有底图代理改写 + 敏感字段脱敏） */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const trimmed = (await params).token.trim()
  const access = await resolveShareProjectAccess(trimmed, {
    allowDemo: true,
    checkUnlockCookie: true,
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

  if (access.status === 'invalid') return failJson(404, '分享链接无效或已关闭')
  if (access.status === 'expired') return failJson(403, '分享链接已过期')
  if (access.status === 'password-required') return failJson(401, '需要输入访问密码')

  const safePayload = await assembleProjectTwinPayload({
    project: pickTwinProjectFields(access.project as Parameters<typeof pickTwinProjectFields>[0]),
    redactForShare: true,
  })
  if (!safePayload) return failJson(404, '该方案未配置 3D 空间')

  // 将私有 mcp-floor-* 底图改写为带 share token 校验的只读代理路由，不放宽 Media 全局读权限
  const proxiedSheet = safePayload.sheet
    ? {
        ...safePayload.sheet,
        imageUrl: toShareBackdropUrl(trimmed, safePayload.sheet.imageUrl),
      }
    : null
  const proxiedBackdrop2d = safePayload.shell.backdrop2d
    ? {
        ...safePayload.shell.backdrop2d,
        imageUrl:
          toShareBackdropUrl(trimmed, safePayload.shell.backdrop2d.imageUrl) ??
          safePayload.shell.backdrop2d.imageUrl,
      }
    : undefined

  return jsonNoStore({
    ok: true,
    project: {
      ...safePayload,
      sheet: proxiedSheet,
      shell: {
        ...safePayload.shell,
        ...(proxiedBackdrop2d ? { backdrop2d: proxiedBackdrop2d } : {}),
      },
    },
  })
}
