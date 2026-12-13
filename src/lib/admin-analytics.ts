import type { AnalyticsEventType, AnalyticsPlatform } from '@/collections/SiteAnalyticsEvents'
import { relId } from '@/lib/access'
import {
  analyticsPathLabel,
  redactAnalyticsText,
  type AnalyticsEventMeta,
  type DownloadTarget,
  type FunnelStep,
} from '@/lib/analytics-schema'
import {
  buildAiActionHealth,
  buildCreditsGuardSummary,
  buildErrorFingerprints,
  buildLaunchFunnel,
  computePercentile,
  type AiActionHealthRow,
  type CreditsGuardSummary,
  type ErrorFingerprintRow,
  type LaunchFunnelStageItem,
  type LaunchFunnelStageKey,
  type LaunchFunnelSummary,
} from '@/lib/admin-analytics-triage'
import { getPayloadClient } from '@/lib/payload'
import { normalizeScene, scenePoints, sceneSheets, type StoredScene } from '@/lib/point-scene'
import {
  loadCustomerUsageReport,
  type CustomerUsageReport,
  type ModelUsageStat,
  type SheetInspectionItem,
  type ToolUsageStat,
  type UploadDiagnosticEvent,
} from '@/lib/usage-diagnostics'

export type {
  AiActionHealthRow,
  CreditsGuardSummary,
  ErrorFingerprintRow,
  LaunchFunnelStageItem,
  LaunchFunnelStageKey,
  LaunchFunnelSummary,
}

export type OverviewRange = '24h' | 'today' | '7d' | '30d' | 'all'

export type AnalyticsEventDoc = {
  id: string
  eventType: AnalyticsEventType
  path: string
  platform: AnalyticsPlatform
  appVersion?: string | null
  visitorHash: string
  user?: string | { id: string } | null
  meta?: AnalyticsEventMeta | null
  createdAt: string
}

type CoreFunnelStep = 'upload' | 'standardize' | 'smart_points' | 'twin3d' | 'quote' | 'share'

export type FunnelStageItem = {
  key: FunnelStep
  label: string
  count: number
  rateFromStartPct: number
  stepConversionPct: number
  dropPct: number
}

export type DailyTrendPoint = {
  date: string
  label: string
  pv: number
  uv: number
  downloads: number
  downloadsWin: number
  downloadsMac: number
}

export type TopPageRow = {
  path: string
  label: string
  pv: number
  uv: number
  sharePct: number
}

export type DownloadChannelRow = {
  target: DownloadTarget
  label: string
  count: number
  sharePct: number
}

export type AdminCustomerDetailRow = {
  userId: string
  name: string
  emailMasked: string
  loginMethod: '微信' | '邮箱' | '微信 + 邮箱'
  platform: AnalyticsPlatform | null
  appVersion: string | null
  aiCredits: number
  creditsConsumed: number
  projectCount: number
  sheetCount: number
  zeroPointSheetCount: number
  pointCount: number
  quoteCount: number
  contractCount: number
  messageCount: number
  errorCount: number
  healthStatus: 'stuck_zero' | 'has_error' | 'low_credits' | 'healthy'
  lastActiveAt: string
}

export type AdminSheetInspectionRow = SheetInspectionItem & {
  ownerId: string
}

export type AdminErrorStreamItem = {
  id: string
  createdAt: string
  source: 'ai' | 'client'
  severity: 'error' | 'warn'
  title: string
  summary: string
  path: string | null
  platform: AnalyticsPlatform | null
  appVersion: string | null
  actorLabel: string
  modelName: string | null
  copyText: string
}

export type AdminAnalyticsOverview = {
  generatedAt: string
  range: OverviewRange
  rangeLabel: string
  online: {
    total: number
    web: number
    mobile: number
    desktop: number
    desktopWin: number
    desktopMac: number
    webPct: number
    desktopPct: number
  }
  traffic: {
    pv: number
    uv: number
    topPages: TopPageRow[]
  }
  downloads: {
    total: number
    windows: number
    mac: number
    macArm64: number
    macX64: number
    other: number
    channels: DownloadChannelRow[]
  }
  users: {
    total: number
    newInRange: number
    activeInRange: number
    wechatUsers: number
    emailUsers: number
  }
  funnel: {
    stages: FunnelStageItem[]
    overallConversionPct: number
    biggestDrop: { fromLabel: string; toLabel: string; dropPct: number } | null
  }
  health: {
    aiSuccessRatePct: number | null
    aiCalls: number
    median3dLoadMs: number | null
    p953dLoadMs: number | null
    errors24h: number
    clientErrorsInRange: number
    aiErrorsTotal: number
    uniqueErrorFingerprints: number
    creditsInsufficientCount: number
    wechatQrOpensInRange: number
    zeroPointProjects: number
    zeroPointSheets: number
  }
  launchFunnel: LaunchFunnelSummary
  errorFingerprints: ErrorFingerprintRow[]
  aiActionHealth: AiActionHealthRow[]
  creditsGuard: CreditsGuardSummary
  dailyTrend: DailyTrendPoint[]
  customers: AdminCustomerDetailRow[]
  sheetInspections: AdminSheetInspectionRow[]
  errorStream: AdminErrorStreamItem[]
  modelStats: ModelUsageStat[]
  toolStats: ToolUsageStat[]
  uploadLogs: UploadDiagnosticEvent[]
}

const CHINA_OFFSET_MS = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const ONLINE_WINDOW_MS = 5 * 60 * 1000

const RANGE_LABELS: Record<OverviewRange, string> = {
  '24h': '今日（24h）',
  today: '今日',
  '7d': '近 7 天',
  '30d': '近 30 天',
  all: '累计',
}

export function parseOverviewRange(raw: string | null | undefined): OverviewRange {
  if (raw === '24h' || raw === 'today' || raw === '7d' || raw === '30d' || raw === 'all') {
    return raw
  }
  return '7d'
}

function chinaDayKey(ms: number): string {
  const d = new Date(ms + CHINA_OFFSET_MS)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function startOfChinaDayMs(ms: number): number {
  const shifted = ms + CHINA_OFFSET_MS
  const dayFloor = Math.floor(shifted / DAY_MS) * DAY_MS
  return dayFloor - CHINA_OFFSET_MS
}

export function rangeStartIso(range: OverviewRange, nowMs = Date.now()): string | null {
  if (range === '24h') return new Date(nowMs - DAY_MS).toISOString()
  const todayStart = startOfChinaDayMs(nowMs)
  if (range === 'today') return new Date(todayStart).toISOString()
  if (range === '7d') return new Date(todayStart - 6 * DAY_MS).toISOString()
  if (range === '30d') return new Date(todayStart - 29 * DAY_MS).toISOString()
  return null
}

function maskEmail(email: string): string {
  const trimmed = email.trim()
  if (!trimmed || !trimmed.includes('@')) return ''
  const [local, domain] = trimmed.split('@')
  if (!local || !domain) return ''
  if (/\.local$/i.test(domain) || domain === 'wx.fmkj.top') return '微信快捷账号'
  if (local.length <= 2) return `${local[0] ?? '*'}*@${domain}`
  return `${local.slice(0, 2)}***@${domain}`
}

function isSyntheticWechatEmail(email: string): boolean {
  const lower = email.trim().toLowerCase()
  return (
    !lower ||
    lower.endsWith('@wx.fmkj.local') ||
    lower.endsWith('@wechat.local') ||
    lower.endsWith('@mp.fmkj.local') ||
    lower.startsWith('wx_')
  )
}

function buildFunnelStages(
  counts: Record<CoreFunnelStep, number>,
): AdminAnalyticsOverview['funnel'] {
  const defs: Array<{ key: CoreFunnelStep; label: string }> = [
    { key: 'upload', label: '上传户型图' },
    { key: 'standardize', label: '规范复刻' },
    { key: 'smart_points', label: '点位生成' },
    { key: 'twin3d', label: '3D 空间' },
    { key: 'quote', label: '生成报价' },
    { key: 'share', label: '分享业主' },
  ]
  const base = Math.max(counts.upload, ...defs.map((d) => counts[d.key]))
  const stages: FunnelStageItem[] = []
  let biggestDrop: AdminAnalyticsOverview['funnel']['biggestDrop'] = null

  for (let i = 0; i < defs.length; i++) {
    const def = defs[i]!
    const count = counts[def.key]
    const prevCount = i === 0 ? count : counts[defs[i - 1]!.key]
    const rateFromStartPct = base > 0 ? Math.min(100, Math.round((count / base) * 100)) : 0
    const stepConversionPct =
      i === 0
        ? count > 0
          ? 100
          : 0
        : prevCount > 0
          ? Math.min(100, Math.round((count / prevCount) * 100))
          : 0
    const dropPct = i === 0 || prevCount <= 0 ? 0 : Math.max(0, 100 - stepConversionPct)

    stages.push({
      key: def.key,
      label: def.label,
      count,
      rateFromStartPct,
      stepConversionPct,
      dropPct,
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

  const overallConversionPct =
    counts.upload > 0 ? Math.min(100, Math.round((counts.share / counts.upload) * 100)) : 0

  return { stages, overallConversionPct, biggestDrop }
}

/**
 * 纯聚合函数：供服务端接口与单元测试共同调用，便于精确覆盖漏斗、在线、下载、趋势与脱敏逻辑。
 */
export function aggregateAdminOverview(input: {
  range: OverviewRange
  nowMs?: number
  recentOnlineEvents: AnalyticsEventDoc[]
  rangeEvents: AnalyticsEventDoc[]
  report: CustomerUsageReport
  users: Array<{ id: string; email?: string | null; createdAt: string; updatedAt: string }>
  wechatUserIds: Set<string>
  projects: Array<{
    id: string
    name: string
    ownerId: string
    createdAt: string
    updatedAt: string
    pointCount: number
    hasSheets: boolean
    hasStandardized: boolean
    hasTwin3d: boolean
    hasQuote: boolean
    hasShare: boolean
    zeroPointSheetCount: number
  }>
  sheetOwnerById: Map<string, string>
}): AdminAnalyticsOverview {
  const nowMs = input.nowMs ?? Date.now()
  const startIso = rangeStartIso(input.range, nowMs)
  const cutoff24hIso = new Date(nowMs - DAY_MS).toISOString()

  // 1. 近 5 分钟实时在线人数（按 visitorHash 去重，按最后活跃平台归类）
  const onlinePlatformByVisitor = new Map<string, AnalyticsPlatform>()
  for (const ev of input.recentOnlineEvents) {
    if (!onlinePlatformByVisitor.has(ev.visitorHash)) {
      onlinePlatformByVisitor.set(ev.visitorHash, ev.platform)
    }
  }
  let onlineWeb = 0
  let onlineMobile = 0
  let onlineDesktopWin = 0
  let onlineDesktopMac = 0
  for (const platform of onlinePlatformByVisitor.values()) {
    if (platform === 'desktop-win') onlineDesktopWin++
    else if (platform === 'desktop-mac') onlineDesktopMac++
    else if (platform === 'mobile') onlineMobile++
    else onlineWeb++
  }
  const onlineDesktop = onlineDesktopWin + onlineDesktopMac
  const onlineWebTotal = onlineWeb + onlineMobile
  const onlineTotal = onlineDesktop + onlineWebTotal
  const onlineDesktopPct = onlineTotal > 0 ? Math.round((onlineDesktop / onlineTotal) * 100) : 0
  const onlineWebPct = onlineTotal > 0 ? 100 - onlineDesktopPct : 0

  // 2. 访问量 PV/UV、热门页面排行、下载拆分、漏斗事件、3D 加载耗时、前端异常、用户终端版本
  let pv = 0
  const uvVisitors = new Set<string>()
  const pageStats = new Map<string, { pv: number; visitors: Set<string> }>()

  const dlCounts: Record<DownloadTarget, number> = {
    'win-nsis': 0,
    'mac-arm64': 0,
    'mac-x64': 0,
    other: 0,
  }

  const funnelEventCounts: Record<CoreFunnelStep, number> = {
    upload: 0,
    standardize: 0,
    smart_points: 0,
    twin3d: 0,
    quote: 0,
    share: 0,
  }
  const twin3dDurations: number[] = []
  let clientErrorsInRange = 0
  let clientErrors24h = 0
  let wechatQrOpensInRange = 0
  const visitFunnelVisitors = new Set<string>()
  const downloadOrWechatVisitors = new Set<string>()
  const registerVisitors = new Set<string>()
  const createProjectVisitors = new Set<string>()
  const design2dVisitors = new Set<string>()
  const quoteVisitors = new Set<string>()
  const twin3dVisitors = new Set<string>()
  const shareVisitors = new Set<string>()
  const scopedEventsInRange: AnalyticsEventDoc[] = []
  const scopedClientErrorEvents: AnalyticsEventDoc[] = []

  const latestUserClient = new Map<
    string,
    { platform: AnalyticsPlatform; appVersion: string | null; at: string }
  >()
  const userClientErrors = new Map<string, number>()
  const activeUsersFromEvents = new Set<string>()

  // 每日趋势桶（today/7d 展示近 7 天，30d/all 展示近 30 天）
  const trendDays = input.range === '30d' || input.range === 'all' ? 30 : 7
  const todayStartMs = startOfChinaDayMs(nowMs)
  const trendMap = new Map<
    string,
    { pv: number; visitors: Set<string>; downloads: number; win: number; mac: number }
  >()
  const orderedDayKeys: string[] = []
  for (let offset = trendDays - 1; offset >= 0; offset--) {
    const key = chinaDayKey(todayStartMs - offset * DAY_MS)
    orderedDayKeys.push(key)
    trendMap.set(key, { pv: 0, visitors: new Set(), downloads: 0, win: 0, mac: 0 })
  }

  const clientErrorItems: AdminErrorStreamItem[] = []
  const userNameMap = new Map(input.report.customers.map((c) => [c.userId, c.name]))

  for (const ev of input.rangeEvents) {
    const inSelectedRange = !startIso || ev.createdAt >= startIso
    if (inSelectedRange) scopedEventsInRange.push(ev)
    const uid = relId(ev.user)
    if (uid && inSelectedRange) {
      activeUsersFromEvents.add(uid)
      const prev = latestUserClient.get(uid)
      if (!prev || ev.createdAt > prev.at) {
        latestUserClient.set(uid, {
          platform: ev.platform,
          appVersion: ev.appVersion ?? null,
          at: ev.createdAt,
        })
      }
    }

    const dayKey = chinaDayKey(Date.parse(ev.createdAt) || nowMs)
    const bucket = trendMap.get(dayKey)

    if (ev.eventType === 'pageview') {
      if (bucket) {
        bucket.pv++
        bucket.visitors.add(ev.visitorHash)
      }
      if (!inSelectedRange) continue
      pv++
      uvVisitors.add(ev.visitorHash)
      visitFunnelVisitors.add(ev.visitorHash)
      const ps = pageStats.get(ev.path) ?? { pv: 0, visitors: new Set<string>() }
      ps.pv++
      ps.visitors.add(ev.visitorHash)
      pageStats.set(ev.path, ps)
    } else if (ev.eventType === 'download') {
      const target = ev.meta?.target ?? 'other'
      if (bucket) {
        bucket.downloads++
        if (target === 'win-nsis') bucket.win++
        else if (target === 'mac-arm64' || target === 'mac-x64') bucket.mac++
      }
      if (!inSelectedRange) continue
      dlCounts[target] = (dlCounts[target] ?? 0) + 1
      downloadOrWechatVisitors.add(ev.visitorHash)
    } else if (ev.eventType === 'funnel') {
      if (!inSelectedRange) continue
      const step = ev.meta?.step
      const actorKey = uid ? `u:${uid}` : ev.visitorHash
      if (step && step in funnelEventCounts) {
        funnelEventCounts[step as CoreFunnelStep]++
      }
      if (step === 'visit') visitFunnelVisitors.add(ev.visitorHash)
      if (step === 'wechat_qr_open' || ev.meta?.action === 'wechat_qr_open') {
        wechatQrOpensInRange++
        downloadOrWechatVisitors.add(ev.visitorHash)
      }
      if (step === 'download_click') downloadOrWechatVisitors.add(ev.visitorHash)
      if (step === 'register') registerVisitors.add(actorKey)
      if (step === 'create_project') createProjectVisitors.add(actorKey)
      if (step === 'standardize' || step === 'smart_points') design2dVisitors.add(actorKey)
      if (step === 'quote') quoteVisitors.add(actorKey)
      if (step === 'twin3d') twin3dVisitors.add(actorKey)
      if (step === 'share') shareVisitors.add(actorKey)
      if (step === 'twin3d' && typeof ev.meta?.durationMs === 'number' && ev.meta.durationMs > 0) {
        twin3dDurations.push(ev.meta.durationMs)
      }
    } else if (ev.eventType === 'client_error') {
      if (ev.createdAt >= cutoff24hIso) clientErrors24h++
      if (!inSelectedRange) continue
      scopedClientErrorEvents.push(ev)
      clientErrorsInRange++
      if (uid) userClientErrors.set(uid, (userClientErrors.get(uid) ?? 0) + 1)
      const summary = redactAnalyticsText(ev.meta?.errorSummary || '未捕获前端异常')
      const actor = uid
        ? (userNameMap.get(uid) ?? `成员 #${uid.slice(-4)}`)
        : `匿名访客 ${ev.visitorHash.slice(0, 8)}`
      clientErrorItems.push({
        id: `ce-${ev.id}`,
        createdAt: ev.createdAt,
        source: ev.meta?.action === 'ai_step_failed' ? 'ai' : 'client',
        severity: 'error',
        title: `${ev.meta?.errorName || '前端异常'} · ${ev.path}`,
        summary,
        path: ev.path,
        platform: ev.platform,
        appVersion: ev.appVersion ?? null,
        actorLabel: actor,
        modelName: null,
        copyText: [
          `[前端异常排障日志]`,
          `时间: ${ev.createdAt}`,
          ...(ev.meta?.fingerprint ? [`指纹: ${ev.meta.fingerprint}`] : []),
          `平台: ${ev.platform}${ev.appVersion ? ` v${ev.appVersion}` : ''}`,
          `路径: ${ev.path}`,
          `触发方: ${actor}`,
          `来源: ${ev.meta?.source ?? 'runtime'}`,
          `摘要: ${summary}`,
        ].join('\n'),
      })
    }
  }

  const topPages: TopPageRow[] = Array.from(pageStats.entries())
    .map(([p, st]) => ({
      path: p,
      label: analyticsPathLabel(p),
      pv: st.pv,
      uv: st.visitors.size,
      sharePct: pv > 0 ? Math.round((st.pv / pv) * 100) : 0,
    }))
    .sort((a, b) => b.pv - a.pv)
    .slice(0, 8)

  const downloadsTotal =
    dlCounts['win-nsis'] + dlCounts['mac-arm64'] + dlCounts['mac-x64'] + dlCounts.other
  const downloadsMac = dlCounts['mac-arm64'] + dlCounts['mac-x64']
  const downloadChannels: DownloadChannelRow[] = [
    {
      target: 'win-nsis',
      label: 'Windows 64 位安装包',
      count: dlCounts['win-nsis'],
      sharePct: downloadsTotal > 0 ? Math.round((dlCounts['win-nsis'] / downloadsTotal) * 100) : 0,
    },
    {
      target: 'mac-arm64',
      label: 'macOS Apple 芯片 (M1–M4)',
      count: dlCounts['mac-arm64'],
      sharePct: downloadsTotal > 0 ? Math.round((dlCounts['mac-arm64'] / downloadsTotal) * 100) : 0,
    },
    {
      target: 'mac-x64',
      label: 'macOS Intel 芯片',
      count: dlCounts['mac-x64'],
      sharePct: downloadsTotal > 0 ? Math.round((dlCounts['mac-x64'] / downloadsTotal) * 100) : 0,
    },
    ...(dlCounts.other > 0
      ? [
          {
            target: 'other' as const,
            label: '其他包',
            count: dlCounts.other,
            sharePct: downloadsTotal > 0 ? Math.round((dlCounts.other / downloadsTotal) * 100) : 0,
          },
        ]
      : []),
  ]

  // 3. 注册与活跃客户分布（微信 vs 邮箱）
  let newInRange = 0
  let wechatUsers = 0
  let emailUsers = 0
  const userLoginMethod = new Map<string, '微信' | '邮箱' | '微信 + 邮箱'>()

  for (const u of input.users) {
    if (!startIso || u.createdAt >= startIso) newInRange++
    const hasWechat = input.wechatUserIds.has(u.id) || isSyntheticWechatEmail(u.email ?? '')
    const hasRealEmail = Boolean(u.email) && !isSyntheticWechatEmail(u.email ?? '')
    if (hasWechat) wechatUsers++
    if (hasRealEmail) emailUsers++
    userLoginMethod.set(
      u.id,
      hasWechat && hasRealEmail ? '微信 + 邮箱' : hasWechat ? '微信' : '邮箱',
    )
  }

  // 4. 核心 6 步转化漏斗（融合真实项目库数据与埋点事件）
  const scopedProjects = startIso
    ? input.projects.filter((p) => p.updatedAt >= startIso || p.createdAt >= startIso)
    : input.projects
  const projCounts: Record<CoreFunnelStep, number> = {
    upload: scopedProjects.filter((p) => p.hasSheets).length,
    standardize: scopedProjects.filter((p) => p.hasStandardized).length,
    smart_points: scopedProjects.filter((p) => p.pointCount > 0).length,
    twin3d: scopedProjects.filter((p) => p.hasTwin3d).length,
    quote: scopedProjects.filter((p) => p.hasQuote).length,
    share: scopedProjects.filter((p) => p.hasShare).length,
  }
  const mergedFunnelCounts: Record<CoreFunnelStep, number> = {
    upload: Math.max(projCounts.upload, funnelEventCounts.upload),
    standardize: Math.max(projCounts.standardize, funnelEventCounts.standardize),
    smart_points: Math.max(projCounts.smart_points, funnelEventCounts.smart_points),
    twin3d: Math.max(projCounts.twin3d, funnelEventCounts.twin3d),
    quote: Math.max(projCounts.quote, funnelEventCounts.quote),
    share: Math.max(projCounts.share, funnelEventCounts.share),
  }
  const funnel = buildFunnelStages(mergedFunnelCounts)

  const launchFunnel = buildLaunchFunnel({
    visitCount: Math.max(uvVisitors.size, visitFunnelVisitors.size),
    downloadOrWechatCount: Math.max(
      downloadOrWechatVisitors.size,
      downloadsTotal + wechatQrOpensInRange > 0 ? downloadOrWechatVisitors.size : 0,
    ),
    downloadsCount: downloadsTotal,
    wechatQrOpenCount: wechatQrOpensInRange,
    registerCount: Math.max(newInRange, registerVisitors.size),
    createProjectCount: Math.max(scopedProjects.length, createProjectVisitors.size),
    design2dCount: Math.max(
      scopedProjects.filter((p) => p.hasStandardized || p.pointCount > 0).length,
      design2dVisitors.size,
    ),
    quoteCount: Math.max(projCounts.quote, quoteVisitors.size),
    twin3dCount: Math.max(projCounts.twin3d, twin3dVisitors.size),
    shareCount: Math.max(projCounts.share, shareVisitors.size),
  })

  // 5. 体验健康度、高频报错 Top 10 指纹聚合、AI 核心动作健康与积分不足拦截
  const scopedAiErrors = startIso
    ? input.report.errorLogs.filter((err) => err.createdAt >= startIso)
    : input.report.errorLogs
  const scopedUploadLogs = startIso
    ? input.report.uploadLogs.filter((up) => up.createdAt >= startIso)
    : input.report.uploadLogs

  const { topFingerprints: errorFingerprints, uniqueCount: uniqueErrorFingerprints } =
    buildErrorFingerprints({
      clientErrorEvents: scopedClientErrorEvents,
      aiErrors: scopedAiErrors,
      topLimit: 10,
    })

  const aiActionHealth = buildAiActionHealth({
    scopedEvents: scopedEventsInRange,
    uploadLogs: scopedUploadLogs,
    modelStats: input.report.modelStats,
    aiErrors: scopedAiErrors,
  })

  const creditsGuard = buildCreditsGuardSummary({
    scopedEvents: scopedEventsInRange,
    aiErrors: scopedAiErrors,
  })

  const aiErrorItems: AdminErrorStreamItem[] = scopedAiErrors.map((err) => {
    const cleanMsg = redactAnalyticsText(err.errorMessage)
    const cleanPrompt = redactAnalyticsText(err.promptPreview, 120)
    return {
      id: `ai-${err.id}`,
      createdAt: err.createdAt,
      source: 'ai',
      severity: 'error',
      title: `AI 异常 · ${err.modelName || err.modelId || '默认模型'}`,
      summary: cleanMsg,
      path: err.projectId ? `/projects/[id]` : null,
      platform: null,
      appVersion: null,
      actorLabel: err.userName || `成员 #${err.userId.slice(-4)}`,
      modelName: err.modelName || err.modelId || null,
      copyText: [
        `[AI 异常排障日志]`,
        `时间: ${err.createdAt}`,
        `客户: ${err.userName || '成员'}`,
        `模型: ${err.modelName} (${err.modelId})`,
        `指令摘要: ${cleanPrompt || '无'}`,
        `报错信息: ${cleanMsg}`,
      ].join('\n'),
    }
  })

  const aiErrors24h = input.report.errorLogs.filter((e) => e.createdAt >= cutoff24hIso).length
  const aiCalls = input.report.modelStats.reduce((s, m) => s + m.calls, 0)
  const aiErrorsTotal = input.report.errorLogs.length
  const actionTotal = aiActionHealth.reduce((s, row) => s + row.total, 0)
  const actionSuccess = aiActionHealth.reduce((s, row) => s + row.successCount, 0)
  const aiSuccessRatePct =
    aiCalls + aiErrorsTotal > 0
      ? Math.round((aiCalls / (aiCalls + aiErrorsTotal)) * 1000) / 10
      : actionTotal > 0
        ? Math.round((actionSuccess / actionTotal) * 1000) / 10
        : null

  const zeroPointProjects = input.projects.filter((p) => p.hasSheets && p.pointCount === 0).length

  const zeroSheetsByOwner = new Map<string, number>()
  for (const p of input.projects) {
    if (p.ownerId && p.zeroPointSheetCount > 0) {
      zeroSheetsByOwner.set(
        p.ownerId,
        (zeroSheetsByOwner.get(p.ownerId) ?? 0) + p.zeroPointSheetCount,
      )
    }
  }
  const aiErrorsByOwner = new Map<string, number>()
  for (const err of input.report.errorLogs) {
    if (err.userId) aiErrorsByOwner.set(err.userId, (aiErrorsByOwner.get(err.userId) ?? 0) + 1)
  }

  const activeUserIds = new Set<string>(activeUsersFromEvents)
  const customers: AdminCustomerDetailRow[] = input.report.customers.map((c) => {
    const cli = latestUserClient.get(c.userId)
    const zeroSheets = zeroSheetsByOwner.get(c.userId) ?? 0
    const errCount = (aiErrorsByOwner.get(c.userId) ?? 0) + (userClientErrors.get(c.userId) ?? 0)
    const lastActiveAt = cli && cli.at > c.lastActiveAt ? cli.at : c.lastActiveAt
    if (!startIso || lastActiveAt >= startIso) {
      activeUserIds.add(c.userId)
    }
    const healthStatus: AdminCustomerDetailRow['healthStatus'] =
      zeroSheets > 0
        ? 'stuck_zero'
        : errCount > 0
          ? 'has_error'
          : c.aiCredits < 5
            ? 'low_credits'
            : 'healthy'

    return {
      userId: c.userId,
      name: c.name,
      emailMasked: maskEmail(c.email),
      loginMethod: userLoginMethod.get(c.userId) ?? '邮箱',
      platform: cli?.platform ?? null,
      appVersion: cli?.appVersion ?? null,
      aiCredits: c.aiCredits,
      creditsConsumed: c.creditsConsumed,
      projectCount: c.projectCount,
      sheetCount: c.sheetCount,
      zeroPointSheetCount: zeroSheets,
      pointCount: c.pointCount,
      quoteCount: c.quoteCount,
      contractCount: c.contractCount,
      messageCount: c.messageCount,
      errorCount: errCount,
      healthStatus,
      lastActiveAt,
    }
  })

  const sheetInspections: AdminSheetInspectionRow[] = input.report.sheetInspections.map((sh) => ({
    ...sh,
    ownerId: input.sheetOwnerById.get(sh.projectId) ?? '',
  }))

  const errorStream = [...clientErrorItems, ...aiErrorItems]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 80)

  const dailyTrend: DailyTrendPoint[] = orderedDayKeys.map((date) => {
    const b = trendMap.get(date)!
    return {
      date,
      label: date.slice(5).replace('-', '/'),
      pv: b.pv,
      uv: b.visitors.size,
      downloads: b.downloads,
      downloadsWin: b.win,
      downloadsMac: b.mac,
    }
  })

  return {
    generatedAt: new Date(nowMs).toISOString(),
    range: input.range,
    rangeLabel: RANGE_LABELS[input.range],
    online: {
      total: onlineTotal,
      web: onlineWebTotal,
      mobile: onlineMobile,
      desktop: onlineDesktop,
      desktopWin: onlineDesktopWin,
      desktopMac: onlineDesktopMac,
      webPct: onlineWebPct,
      desktopPct: onlineDesktopPct,
    },
    traffic: {
      pv,
      uv: uvVisitors.size,
      topPages,
    },
    downloads: {
      total: downloadsTotal,
      windows: dlCounts['win-nsis'],
      mac: downloadsMac,
      macArm64: dlCounts['mac-arm64'],
      macX64: dlCounts['mac-x64'],
      other: dlCounts.other,
      channels: downloadChannels,
    },
    users: {
      total: input.users.length,
      newInRange,
      activeInRange: activeUserIds.size,
      wechatUsers,
      emailUsers,
    },
    funnel,
    health: {
      aiSuccessRatePct,
      aiCalls,
      median3dLoadMs: computePercentile(twin3dDurations, 50),
      p953dLoadMs: computePercentile(twin3dDurations, 95),
      errors24h: aiErrors24h + clientErrors24h,
      clientErrorsInRange,
      aiErrorsTotal,
      uniqueErrorFingerprints,
      creditsInsufficientCount: creditsGuard.insufficientCount,
      wechatQrOpensInRange,
      zeroPointProjects,
      zeroPointSheets: input.report.kpis.zeroPointSheets,
    },
    launchFunnel,
    errorFingerprints,
    aiActionHealth,
    creditsGuard,
    dailyTrend,
    customers,
    sheetInspections,
    errorStream,
    modelStats: input.report.modelStats,
    toolStats: input.report.toolStats,
    uploadLogs: input.report.uploadLogs,
  }
}

export async function loadAdminAnalyticsOverview(
  range: OverviewRange = '7d',
  options?: { report?: CustomerUsageReport },
): Promise<AdminAnalyticsOverview> {
  const payload = await getPayloadClient()
  const nowMs = Date.now()
  const onlineCutoffIso = new Date(nowMs - ONLINE_WINDOW_MS).toISOString()
  const startIso = rangeStartIso(range, nowMs)
  // 「今日 / 24h」模式下仍拉取近 7 天事件以支撑趋势对比图，KPI 口径在聚合阶段严格按 startIso 过滤
  const queryStartIso = range === 'today' || range === '24h' ? rangeStartIso('7d', nowMs) : startIso

  const [report, onlineRes, rangeEventsRes, usersRes, wechatRes, projectsRes, quotesRes] =
    await Promise.all([
      options?.report ? Promise.resolve(options.report) : loadCustomerUsageReport(),
      payload
        .find({
          collection: 'site-analytics-events',
          where: { createdAt: { greater_than_equal: onlineCutoffIso } },
          sort: '-createdAt',
          limit: 1000,
          depth: 0,
          overrideAccess: true,
        })
        .catch(() => ({ docs: [] })),
      payload
        .find({
          collection: 'site-analytics-events',
          ...(queryStartIso ? { where: { createdAt: { greater_than_equal: queryStartIso } } } : {}),
          sort: '-createdAt',
          limit: 5000,
          depth: 0,
          overrideAccess: true,
        })
        .catch(() => ({ docs: [] })),
      payload
        .find({
          collection: 'users',
          sort: '-createdAt',
          limit: 500,
          depth: 0,
          overrideAccess: true,
          select: { email: true, createdAt: true, updatedAt: true },
        })
        .catch(() => ({ docs: [] })),
      payload
        .find({
          collection: 'wechat-accounts',
          limit: 500,
          depth: 0,
          overrideAccess: true,
          select: { user: true },
        })
        .catch(() => ({ docs: [] })),
      payload
        .find({
          collection: 'projects',
          where: { isDemoTemplate: { not_equals: true } },
          sort: '-updatedAt',
          limit: 300,
          depth: 0,
          overrideAccess: true,
        })
        .catch(() => ({ docs: [] })),
      payload
        .find({
          collection: 'quotes',
          limit: 500,
          depth: 0,
          overrideAccess: true,
          select: { project: true },
        })
        .catch(() => ({ docs: [] })),
    ])

  const wechatUserIds = new Set<string>()
  for (const w of wechatRes.docs) {
    const uid = relId((w as { user?: unknown }).user)
    if (uid) wechatUserIds.add(uid)
  }

  const quotedProjectIds = new Set<string>()
  for (const q of quotesRes.docs) {
    const pid = relId((q as { project?: unknown }).project)
    if (pid) quotedProjectIds.add(pid)
  }

  const sheetOwnerById = new Map<string, string>()
  const projectSummaries = projectsRes.docs
    .filter((p) => {
      const isUnmodifiedDemo = /^\[示例\]/.test(p.name || '') && p.createdAt === p.updatedAt
      return !isUnmodifiedDemo
    })
    .map((p) => {
      const pid = String(p.id)
      const ownerId = relId(p.owner) ?? ''
      if (ownerId) sheetOwnerById.set(pid, ownerId)

      const norm = normalizeScene(p.pointMap as Partial<StoredScene> | null)
      const sheets = sceneSheets(norm.elements, norm.files).filter(
        (s) => s.fileId !== 'blank-sheet' && s.url,
      )
      const points = scenePoints(norm.elements, sheets, [])
      const zeroPointSheetCount = sheets.filter(
        (sh) => points.filter((pt) => pt.sheetId === sh.id).length === 0,
      ).length
      const hasStandardized = sheets.some(
        (sh) =>
          Boolean(sh.mmPerUnit) ||
          /norm|std|clean|floorplan/i.test(sh.url ?? '') ||
          points.length > 0,
      )
      const shareCfg = (p as { shareConfig?: { enabled?: boolean } | null }).shareConfig
      const hasTwin3d = Boolean((p as { twin3d?: unknown }).twin3d)

      return {
        id: pid,
        name: p.name,
        ownerId,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        pointCount: Math.max(Number(p.pointCount ?? 0), points.length),
        hasSheets: sheets.length > 0,
        hasStandardized,
        hasTwin3d,
        hasQuote: quotedProjectIds.has(pid),
        hasShare: Boolean(shareCfg?.enabled),
        zeroPointSheetCount,
      }
    })

  return aggregateAdminOverview({
    range,
    nowMs,
    recentOnlineEvents: onlineRes.docs as unknown as AnalyticsEventDoc[],
    rangeEvents: rangeEventsRes.docs as unknown as AnalyticsEventDoc[],
    report,
    users: usersRes.docs.map((u) => ({
      id: String(u.id),
      email: u.email,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    })),
    wechatUserIds,
    projects: projectSummaries,
    sheetOwnerById,
  })
}
