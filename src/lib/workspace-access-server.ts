import { headers } from 'next/headers'

import { canAccessWorkspace } from '@/lib/workspace-access'

/**
 * 在服务端组件中读取当前请求的 User-Agent 与环境变量，
 * 判定当前请求是否允许进入工作台页面（桌面客户端 UA 或显式 `EEVEE_ALLOW_WEB_WORKSPACE=1`）。
 */
export async function canRequestAccessWorkspace(): Promise<boolean> {
  const requestHeaders = await headers()
  return canAccessWorkspace({
    userAgent: requestHeaders.get('user-agent'),
    allowWebWorkspace: process.env.EEVEE_ALLOW_WEB_WORKSPACE,
  })
}
