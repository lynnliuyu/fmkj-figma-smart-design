import type { AnalyticsPlatform } from '@/collections/SiteAnalyticsEvents'
import { relId } from '@/lib/access'
import {
  analyticsPathLabel,
  computeErrorFingerprint,
  extractClientErrorDetail,
  normalizeAnalyticsPath,
  redactAnalyticsText,
  type AiActionKey,
  type AnalyticsEventMeta,
} from '@/lib/analytics-schema'
import type {
  AiErrorDiagnosticEvent,
  ModelUsageStat,
  UploadDiagnosticEvent,
} from '@/lib/usage-diagnostics'

export type ErrorFingerprintRow = {
  fingerprint: string
  source: 'client' | 'ai' | 'mixed'
  errorName: string
  summary: string
  primaryRoute: string
  primaryRouteLabel: string
  routes: string[]
  count: number
  affectedSessions: number
  affectedUsers: number
  platforms: AnalyticsPlatform[]
  sampleSource: string
  reasonCode: string | null
  firstAt: string
  latestAt: string
  triageMarkdown: string
}

export type LaunchFunnelStageKey =
  | 'visit'
  | 'download_or_wechat'
  | 'register'
  | 'create_project'
  | 'design_2d'
  | 'quote'
  | 'twin3d'
  | 'share'

export type LaunchFunnelStageItem = {
  key: LaunchFunnelStageKey
  label: string
  count: number
  rateFromStartPct: number
  stepConversionPct: number
  dropPct: number
  detail?: string
}

export type LaunchFunnelSummary = {
  stages: LaunchFunnelStageItem[]
  overallConversionPct: number
  biggestDrop: { fromLabel: string; toLabel: string; dropPct: number } | null
  wechatQrOpenCount: number
  downloadsCount: number
}

export type AiActionHealthRow = {
  action: AiActionKey
  label: string
  total: number
  successCount: number
  failureCount: number
  successRatePct: number | null
  medianMs: number | null
  p95Ms: number | null
  topReasonCode: string | null
}

export type CreditsGuardSummary = {
  insufficientCount: number
  affectedUsers: number
  affectedSessions: number
  byRoute: Array<{ path: string; label: string; count: number }>
  byAction: Array<{ action: string; label: string; count: number }>
  latestAt: string | null
}

export type TriageEventInput = {
  id: string
  eventType: string
  path: string
  platform: AnalyticsPlatform
  appVersion?: string | null
  visitorHash: string
  user?: string | { id: string } | null
  meta?: AnalyticsEventMeta | null
  createdAt: string
}

const AI_ACTION_LABELS: Record<AiActionKey, string> = {
  upload_detect: '图纸 CAD / 视觉识别',
  standardize: '2D 规范复刻',
  smart_points: 'AI 智能布点',
  quote: '自动生成报价',
  twin3d: '3D 智控空间加载',
  ai_chat: 'AI 助手对话',
  floorplan_import: '户型图导入',
  other: '其他 AI 动作',
}

export function aiActionLabel(action: string): string {
  return AI_ACTION_LABELS[action as AiActionKey] ?? action
}

/** 计算指定百分位（50 为中位数，95 为 P95），使用 nearest-rank 法，空数组返回 null */
export function computePercentile(values: number[], percentile: number): number | null {
  const clean = values.filter((v) => Number.isFinite(v) && v >= 0)
  if (clean.length === 0) return null
  const sorted = [...clean].sort((a, b) => a - b)
  if (percentile === 50) {
    const mid = Math.floor(sorted.length / 2)
    if (sorted.length % 2 === 1) return Math.round(sorted[mid]!)
    return Math.round((sorted[mid - 1]! + sorted[mid]!) / 2)
  }
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1),
  )
  return Math.round(sorted[idx]!)
}

function buildTriageMarkdown(row: Omit<ErrorFingerprintRow, 'triageMarkdown'>): string {
  const sourceText =
    row.source === 'mixed'
      ? '前端 + AI 混合异常'
      : row.source === 'ai'
        ? 'AI 服务异常'
        : '前端 / 3D 运行时异常'
  const platformText = row.platforms.length > 0 ? row.platforms.join(', ') : '服务端 / 未知'
  const routeList =
    row.routes.length > 0 ? row.routes.map((r) => `\`${r}\``).join('、') : `\`${row.primaryRoute}\``
  return [
    `### 排查单 · \`${row.fingerprint}\``,
    `- **异常分类**：${row.errorName}（${sourceText} / ${row.sampleSource}）`,
    `- **脱敏摘要**：${row.summary}`,
    `- **频次与影响**：共 ${row.count} 次 · 影响 ${row.affectedSessions} 个会话 / ${row.affectedUsers} 位注册用户`,
    `- **主要路由**：\`${row.primaryRoute}\`（${row.primaryRouteLabel}） · 涉及路由：${routeList}`,
    `- **终端分布**：${platformText}`,
    ...(row.reasonCode ? [`- **原因码**：\`${row.reasonCode}\``] : []),
    `- **时间范围**：最近 ${row.latestAt} · 首次 ${row.firstAt}`,
    `- **自愈排查建议**：定位 \`${row.primaryRoute}\` 对应调用链与边界空值/异常捕获，复现该指纹错误并补齐回归单测。`,
  ].join('\n')
}

export function buildErrorFingerprints(input: {
  clientErrorEvents: TriageEventInput[]
  aiErrors: AiErrorDiagnosticEvent[]
  topLimit?: number
}): { topFingerprints: ErrorFingerprintRow[]; uniqueCount: number } {
  const groups = new Map<
    string,
    {
      fingerprint: string
      sources: Set<'client' | 'ai'>
      errorName: string
      summary: string
      routeCounts: Map<string, number>
      count: number
      sessions: Set<string>
      users: Set<string>
      platforms: Set<AnalyticsPlatform>
      sampleSource: string
      reasonCode: string | null
      firstAt: string
      latestAt: string
    }
  >()

  const upsert = (entry: {
    fingerprint: string
    source: 'client' | 'ai'
    errorName: string
    summary: string
    route: string
    sessionKey: string
    userId?: string | null
    platform?: AnalyticsPlatform | null
    sampleSource: string
    reasonCode?: string | null
    createdAt: string
  }) => {
    const existing = groups.get(entry.fingerprint)
    if (!existing) {
      const routeCounts = new Map<string, number>([[entry.route, 1]])
      const platforms = new Set<AnalyticsPlatform>()
      if (entry.platform) platforms.add(entry.platform)
      const users = new Set<string>()
      if (entry.userId) users.add(entry.userId)
      groups.set(entry.fingerprint, {
        fingerprint: entry.fingerprint,
        sources: new Set([entry.source]),
        errorName: entry.errorName,
        summary: entry.summary,
        routeCounts,
        count: 1,
        sessions: new Set([entry.sessionKey]),
        users,
        platforms,
        sampleSource: entry.sampleSource,
        reasonCode: entry.reasonCode ?? null,
        firstAt: entry.createdAt,
        latestAt: entry.createdAt,
      })
      return
    }

    existing.count++
    existing.sources.add(entry.source)
    existing.routeCounts.set(entry.route, (existing.routeCounts.get(entry.route) ?? 0) + 1)
    existing.sessions.add(entry.sessionKey)
    if (entry.userId) existing.users.add(entry.userId)
    if (entry.platform) existing.platforms.add(entry.platform)
    if (!existing.reasonCode && entry.reasonCode) existing.reasonCode = entry.reasonCode
    if (entry.createdAt < existing.firstAt) existing.firstAt = entry.createdAt
    if (entry.createdAt > existing.latestAt) {
      existing.latestAt = entry.createdAt
      existing.summary = entry.summary
    }
  }

  for (const ev of input.clientErrorEvents) {
    const route = normalizeAnalyticsPath(ev.path) ?? '/'
    const rawSummary = ev.meta?.errorSummary || '未捕获前端异常'
    const detail = extractClientErrorDetail(rawSummary, ev.meta?.errorName || 'ClientError')
    const errorName = ev.meta?.errorName || detail.errorName
    const summary = redactAnalyticsText(rawSummary)
    const fingerprint =
      ev.meta?.fingerprint ||
      computeErrorFingerprint({
        errorName,
        message: summary,
        path: route,
      })
    const uid = relId(ev.user)
    upsert({
      fingerprint,
      source: ev.meta?.action === 'ai_step_failed' ? 'ai' : 'client',
      errorName,
      summary,
      route,
      sessionKey: ev.visitorHash || (uid ? `user:${uid}` : `ev:${ev.id}`),
      userId: uid,
      platform: ev.platform,
      sampleSource:
        ev.meta?.source || (ev.meta?.action === 'ai_step_failed' ? 'ai-step' : 'runtime'),
      reasonCode: ev.meta?.reasonCode ?? null,
      createdAt: ev.createdAt,
    })
  }

  for (const err of input.aiErrors) {
    const route = err.projectId ? '/projects/[id]' : '/ai'
    const summary = redactAnalyticsText(err.errorMessage || 'AI 调用异常')
    const errorName = 'AiServiceError'
    const fingerprint = computeErrorFingerprint({
      errorName,
      message: summary,
      path: route,
    })
    upsert({
      fingerprint,
      source: 'ai',
      errorName,
      summary,
      route,
      sessionKey: err.userId ? `user:${err.userId}` : `ai:${err.id}`,
      userId: err.userId || null,
      platform: null,
      sampleSource: err.modelName || err.modelId || 'ai-service',
      reasonCode: /\b(401|402|403|429|500|502|503|504)\b/.exec(summary)?.[1] ?? null,
      createdAt: err.createdAt,
    })
  }

  const sorted = Array.from(groups.values()).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count
    if (b.users.size !== a.users.size) return b.users.size - a.users.size
    return b.latestAt.localeCompare(a.latestAt)
  })

  const limit = input.topLimit ?? 10
  const topFingerprints: ErrorFingerprintRow[] = sorted.slice(0, limit).map((g) => {
    const orderedRoutes = Array.from(g.routeCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([r]) => r)
    const primaryRoute = orderedRoutes[0] ?? '/'
    const source: ErrorFingerprintRow['source'] =
      g.sources.size > 1 ? 'mixed' : g.sources.has('ai') ? 'ai' : 'client'
    const base: Omit<ErrorFingerprintRow, 'triageMarkdown'> = {
      fingerprint: g.fingerprint,
      source,
      errorName: g.errorName,
      summary: g.summary,
      primaryRoute,
      primaryRouteLabel: analyticsPathLabel(primaryRoute),
      routes: orderedRoutes.slice(0, 5),
      count: g.count,
      affectedSessions: g.sessions.size,
      affectedUsers: g.users.size,
      platforms: Array.from(g.platforms),
      sampleSource: g.sampleSource,
      reasonCode: g.reasonCode,
      firstAt: g.firstAt,
      latestAt: g.latestAt,
    }
    return {
      ...base,
      triageMarkdown: buildTriageMarkdown(base),
    }
  })

  return {
    topFingerprints,
    uniqueCount: groups.size,
  }
}

export function buildLaunchFunnel(input: {
  visitCount: number
  downloadOrWechatCount: number
  downloadsCount: number
  wechatQrOpenCount: number
  registerCount: number
  createProjectCount: number
  design2dCount: number
  quoteCount: number
  twin3dCount: number
  shareCount: number
}): LaunchFunnelSummary {
  const defs: Array<{ key: LaunchFunnelStageKey; label: string; count: number; detail?: string }> =
    [
      { key: 'visit', label: '访问', count: input.visitCount },
      {
        key: 'download_or_wechat',
        label: '下载 / 微信',
        count: input.downloadOrWechatCount,
        detail: `下载 ${input.downloadsCount} · 微信 ${input.wechatQrOpenCount}`,
      },
      { key: 'register', label: '注册', count: input.registerCount },
      { key: 'create_project', label: '建项', count: input.createProjectCount },
      { key: 'design_2d', label: '2D 复刻 / 布点', count: input.design2dCount },
      { key: 'quote', label: '报价', count: input.quoteCount },
      { key: 'twin3d', label: '3D 空间', count: input.twin3dCount },
      { key: 'share', label: '分享', count: input.shareCount },
    ]

  const base = Math.max(defs[0]!.count, ...defs.map((d) => d.count))
  const stages: LaunchFunnelStageItem[] = []
  let biggestDrop: LaunchFunnelSummary['biggestDrop'] = null

  for (let i = 0; i < defs.length; i++) {
    const def = defs[i]!
    const prevCount = i === 0 ? def.count : defs[i - 1]!.count
    const rateFromStartPct = base > 0 ? Math.min(100, Math.round((def.count / base) * 100)) : 0
    const stepConversionPct =
      i === 0
        ? def.count > 0
          ? 100
          : 0
        : prevCount > 0
          ? Math.min(100, Math.round((def.count / prevCount) * 100))
          : 0
    const dropPct = i === 0 || prevCount <= 0 ? 0 : Math.max(0, 100 - stepConversionPct)

    stages.push({
      key: def.key,
      label: def.label,
      count: def.count,
      rateFromStartPct,
      stepConversionPct,
      dropPct,
      ...(def.detail ? { detail: def.detail } : {}),
    })

    if (i > 0 && prevCount > 0 && dropPct > 0) {
      if (!biggestDrop || dropPct > biggestDrop.dropPct) {
        biggestDrop = {
          fromLabel: defs[i - 1]!.label,
          toLabel: def.label,
          dropPct,
        }
      }
    }
  }

  const startCount = defs[0]!.count
  const endCount = defs[defs.length - 1]!.count
  const overallConversionPct =
    startCount > 0 ? Math.min(100, Math.round((endCount / startCount) * 100)) : 0

  return {
    stages,
    overallConversionPct,
    biggestDrop,
    wechatQrOpenCount: input.wechatQrOpenCount,
    downloadsCount: input.downloadsCount,
  }
}

export function buildAiActionHealth(input: {
  scopedEvents: TriageEventInput[]
  uploadLogs: UploadDiagnosticEvent[]
  modelStats: ModelUsageStat[]
  aiErrors: AiErrorDiagnosticEvent[]
}): AiActionHealthRow[] {
  const buckets = new Map<
    AiActionKey,
    {
      success: number
      failure: number
      durations: number[]
      reasons: Map<string, number>
    }
  >()

  const ensure = (action: AiActionKey) => {
    let b = buckets.get(action)
    if (!b) {
      b = { success: 0, failure: 0, durations: [], reasons: new Map() }
      buckets.set(action, b)
    }
    return b
  }

  // 1. 从实时埋点事件聚合各核心 AI/体验动作成功、失败与耗时
  for (const ev of input.scopedEvents) {
    const meta = ev.meta
    if (!meta) continue

    if (ev.eventType === 'funnel') {
      if (meta.step === 'credits_insufficient' || meta.action === 'credits_insufficient') {
        continue
      }
      const action: AiActionKey | null =
        meta.aiAction ??
        (meta.step === 'standardize'
          ? 'standardize'
          : meta.step === 'smart_points'
            ? 'smart_points'
            : meta.step === 'twin3d'
              ? 'twin3d'
              : meta.step === 'quote'
                ? 'quote'
                : meta.step === 'upload'
                  ? 'upload_detect'
                  : null)
      if (!action) continue
      const b = ensure(action)
      b.success++
      if (
        typeof meta.durationMs === 'number' &&
        Number.isFinite(meta.durationMs) &&
        meta.durationMs >= 0
      ) {
        b.durations.push(meta.durationMs)
      }
    } else if (ev.eventType === 'client_error') {
      const isAiFailed = meta.action === 'ai_step_failed' || Boolean(meta.aiAction)
      const isWebgl3d =
        !isAiFailed &&
        (meta.errorName === 'WebGLContextLost' ||
          meta.errorName === 'WebGLError' ||
          meta.errorName === 'WebGLContextCreationError' ||
          meta.source === 'twin3d-webgl')
      const action: AiActionKey | null = meta.aiAction ?? (isWebgl3d ? 'twin3d' : null)
      if (!action) continue
      const b = ensure(action)
      b.failure++
      if (
        typeof meta.durationMs === 'number' &&
        Number.isFinite(meta.durationMs) &&
        meta.durationMs >= 0
      ) {
        b.durations.push(meta.durationMs)
      }
      const reason = meta.reasonCode || meta.errorName || 'runtime_error'
      b.reasons.set(reason, (b.reasons.get(reason) ?? 0) + 1)
    }
  }

  // 2. 融合图纸上传识别耗时流水
  for (const up of input.uploadLogs) {
    const b = ensure('upload_detect')
    if (up.method === 'empty') {
      b.failure++
      b.reasons.set('zero_points', (b.reasons.get('zero_points') ?? 0) + 1)
    } else {
      b.success++
    }
    if (Number.isFinite(up.durationMs) && up.durationMs >= 0) {
      b.durations.push(up.durationMs)
    }
  }

  // 3. 融合 AI 助手模型调用与服务端报错日志
  const modelCalls = input.modelStats.reduce((sum, m) => sum + m.calls, 0)
  if (modelCalls > 0 || input.aiErrors.length > 0) {
    const b = ensure('ai_chat')
    b.success += modelCalls
    b.failure += input.aiErrors.length
    for (const err of input.aiErrors) {
      const code = /\b(401|402|403|429|500|502|503|504)\b/.exec(err.errorMessage)?.[1] ?? 'ai_error'
      b.reasons.set(code, (b.reasons.get(code) ?? 0) + 1)
    }
  }

  const order: AiActionKey[] = [
    'upload_detect',
    'standardize',
    'smart_points',
    'quote',
    'twin3d',
    'ai_chat',
    'floorplan_import',
    'other',
  ]

  const rows: AiActionHealthRow[] = []
  for (const action of order) {
    const b = buckets.get(action)
    if (!b) continue
    const total = b.success + b.failure
    if (total === 0) continue
    const topReason = Array.from(b.reasons.entries()).sort((a, b2) => b2[1] - a[1])[0]?.[0] ?? null
    rows.push({
      action,
      label: aiActionLabel(action),
      total,
      successCount: b.success,
      failureCount: b.failure,
      successRatePct: Math.round((b.success / total) * 1000) / 10,
      medianMs: computePercentile(b.durations, 50),
      p95Ms: computePercentile(b.durations, 95),
      topReasonCode: topReason,
    })
  }
  return rows
}

const INSUFFICIENT_CREDITS_RE = /402|积分不足|余额不足|insufficient[_\s-]?credits/i

export function buildCreditsGuardSummary(input: {
  scopedEvents: TriageEventInput[]
  aiErrors: AiErrorDiagnosticEvent[]
}): CreditsGuardSummary {
  let insufficientCount = 0
  const users = new Set<string>()
  const sessions = new Set<string>()
  const routeCounts = new Map<string, number>()
  const actionCounts = new Map<string, number>()
  let latestAt: string | null = null

  for (const ev of input.scopedEvents) {
    const isCreditsBlocked =
      (ev.eventType === 'funnel' &&
        (ev.meta?.step === 'credits_insufficient' || ev.meta?.action === 'credits_insufficient')) ||
      (ev.eventType === 'client_error' &&
        (ev.meta?.reasonCode === 'credits_insufficient' ||
          ev.meta?.reasonCode === '402' ||
          INSUFFICIENT_CREDITS_RE.test(ev.meta?.errorSummary ?? '')))

    if (!isCreditsBlocked) continue
    insufficientCount++
    sessions.add(ev.visitorHash || `ev:${ev.id}`)
    const uid = relId(ev.user)
    if (uid) users.add(uid)
    const route = normalizeAnalyticsPath(ev.path) ?? '/'
    routeCounts.set(route, (routeCounts.get(route) ?? 0) + 1)
    if (ev.meta?.aiAction) {
      actionCounts.set(ev.meta.aiAction, (actionCounts.get(ev.meta.aiAction) ?? 0) + 1)
    }
    if (!latestAt || ev.createdAt > latestAt) latestAt = ev.createdAt
  }

  for (const err of input.aiErrors) {
    if (!INSUFFICIENT_CREDITS_RE.test(err.errorMessage)) continue
    insufficientCount++
    if (err.userId) {
      users.add(err.userId)
      sessions.add(`user:${err.userId}`)
    } else {
      sessions.add(`ai:${err.id}`)
    }
    const route = err.projectId ? '/projects/[id]' : '/ai'
    routeCounts.set(route, (routeCounts.get(route) ?? 0) + 1)
    actionCounts.set('ai_chat', (actionCounts.get('ai_chat') ?? 0) + 1)
    if (!latestAt || err.createdAt > latestAt) latestAt = err.createdAt
  }

  return {
    insufficientCount,
    affectedUsers: users.size,
    affectedSessions: sessions.size,
    byRoute: Array.from(routeCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([path, count]) => ({ path, label: analyticsPathLabel(path), count })),
    byAction: Array.from(actionCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([action, count]) => ({ action, label: aiActionLabel(action), count })),
    latestAt,
  }
}
