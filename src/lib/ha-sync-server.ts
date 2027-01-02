/**
 * Home Assistant 同步令牌与绑定持久化服务端工具（仅服务端使用）。
 *
 * - 只存储可撤销只读同步 Token 的 SHA-256 摘要（`tokenHash`）与短前缀（`tokenPrefix`），
 *   绝不存储明文同步令牌或任何用户 HA 长期访问令牌；
 * - 校验仅接受请求头 `Authorization: Bearer <token>` 或 `x-eevee-sync-token`，
 *   禁止 URL query `?token=` 以免泄露进访问日志与 Referer。
 */
import { createHash, randomBytes } from 'node:crypto'

import {
  sanitizeHaBindings,
  type ProjectHaBindingItem,
  type ProjectHaSyncConfig,
} from '@/lib/ha-dashboard'
import { constantTimeEqual } from '@/lib/project-access'
import { isPlainRecord, isTwin3dMultiFloorStore, normalizeTwin3dShell } from '@/lib/twin3d-store'
import type { Twin3dStoredValue } from '@/lib/twin3d-types'

const SYNC_TOKEN_PREFIX = 'ees_'
const SHA256_HEX_RE = /^[a-f0-9]{64}$/

export function hashHaSyncToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex')
}

export function generateHaSyncToken(): {
  rawToken: string
  tokenPrefix: string
  tokenHash: string
} {
  const rawToken = `${SYNC_TOKEN_PREFIX}${randomBytes(24).toString('base64url')}`
  return {
    rawToken,
    tokenPrefix: rawToken.slice(0, 12),
    tokenHash: hashHaSyncToken(rawToken),
  }
}

export function parseHaSyncConfig(raw: unknown): ProjectHaSyncConfig {
  if (!isPlainRecord(raw)) {
    return {
      enabled: false,
      tokenPrefix: null,
      tokenHash: null,
      rotatedAt: null,
      updatedAt: null,
      bindings: [],
    }
  }
  const parsedBindings = sanitizeHaBindings(Array.isArray(raw.bindings) ? raw.bindings : [])
  const tokenHash =
    typeof raw.tokenHash === 'string' && SHA256_HEX_RE.test(raw.tokenHash.trim())
      ? raw.tokenHash.trim()
      : null
  const tokenPrefix =
    typeof raw.tokenPrefix === 'string' && raw.tokenPrefix.trim()
      ? raw.tokenPrefix.trim().slice(0, 16)
      : null
  return {
    enabled: raw.enabled === true && Boolean(tokenHash),
    tokenPrefix: tokenHash ? tokenPrefix : null,
    tokenHash,
    rotatedAt:
      typeof raw.rotatedAt === 'string' && raw.rotatedAt.trim() ? raw.rotatedAt.trim() : null,
    updatedAt:
      typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt.trim() : null,
    bindings: parsedBindings.ok ? parsedBindings.bindings : [],
  }
}

export function verifyHaSyncToken(
  cfg: ProjectHaSyncConfig,
  rawToken: string | null | undefined,
): boolean {
  if (!cfg.enabled || !cfg.tokenHash || !SHA256_HEX_RE.test(cfg.tokenHash)) return false
  if (typeof rawToken !== 'string') return false
  const trimmed = rawToken.trim()
  if (trimmed.length < 16 || !trimmed.startsWith(SYNC_TOKEN_PREFIX)) return false
  return constantTimeEqual(hashHaSyncToken(trimmed), cfg.tokenHash)
}

/** 从请求头提取同步 Token；拒绝 URL `?token=` 传参。 */
export function readHaSyncTokenFromHeaders(request: Request): string | null {
  const auth = request.headers.get('authorization')?.trim() ?? ''
  if (/^bearer\s+/i.test(auth)) {
    const token = auth.replace(/^bearer\s+/i, '').trim()
    if (token) return token
  }
  const headerToken = request.headers.get('x-eevee-sync-token')?.trim() ?? ''
  return headerToken || null
}

/**
 * 将已校验的 `bindings` 镜像同步至 `projects.twin3d` 中各楼层壳体的 `entityBindings`；
 * 若项目尚未生成 3D 空间壳，返回 `undefined` 表示无需写回 `twin3d`。
 */
export function mirrorBindingsIntoTwin3d(
  existingTwin3d: unknown,
  bindings: readonly ProjectHaBindingItem[],
): Twin3dStoredValue | undefined {
  const bindingMap: Record<string, string> = {}
  for (const item of bindings) {
    bindingMap[item.pointId] = item.entityId
  }
  const hasAny = Object.keys(bindingMap).length > 0

  if (isTwin3dMultiFloorStore(existingTwin3d)) {
    const nextSheets: Record<string, NonNullable<ReturnType<typeof normalizeTwin3dShell>>> = {}
    let changed = false
    for (const [sheetId, rawShell] of Object.entries(existingTwin3d.sheets)) {
      const normalized = normalizeTwin3dShell(rawShell, { redactForShare: false })
      if (!normalized) continue
      const nextShell = { ...normalized }
      if (hasAny) nextShell.entityBindings = { ...bindingMap }
      else delete nextShell.entityBindings
      nextSheets[sheetId] = nextShell
      changed = true
    }
    if (!changed) return undefined
    return {
      version: 2,
      defaultSheetId: existingTwin3d.defaultSheetId,
      sheets: nextSheets,
    }
  }

  const single = normalizeTwin3dShell(existingTwin3d, { redactForShare: false })
  if (!single) return undefined
  const nextShell = { ...single }
  if (hasAny) nextShell.entityBindings = { ...bindingMap }
  else delete nextShell.entityBindings
  return nextShell
}
