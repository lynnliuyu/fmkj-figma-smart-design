import type { AdminAnalyticsOverview, ErrorFingerprintRow } from '@/lib/admin-analytics'
import type { CustomerUsageReport } from '@/lib/usage-diagnostics'

import { formatDateTime } from './format-date-time'

const METHOD_BADGES: Record<string, { text: string; cls: string }> = {
  'dxf-vector': {
    text: 'DXF 矢量提取',
    cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  },
  'vision-snap': {
    text: '视觉模型 + 磁吸',
    cls: 'border-primary/30 bg-primary/10 text-primary',
  },
  'vision-fusion': { text: '视觉识别', cls: 'border-primary/30 bg-primary/10 text-primary' },
  vision: { text: '视觉识别', cls: 'border-primary/30 bg-primary/10 text-primary' },
  'non-plan': {
    text: '非图纸图片（仅看图）',
    cls: 'border-border bg-muted/60 text-muted-foreground',
  },
  'cad-color': {
    text: 'CAD 彩色图层',
    cls: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400',
  },
  'cad-bw': {
    text: 'CAD 黑白几何',
    cls: 'border-muted-foreground/30 bg-muted text-muted-foreground',
  },
  empty: {
    text: '0 点位（无符号）',
    cls: 'border-amber-500/40 bg-amber-500/12 text-amber-800 dark:text-amber-400',
  },
}

const DEFAULT_METHOD_BADGE = {
  text: '标准识别',
  cls: 'border-border bg-muted/60 text-muted-foreground',
}

export function methodLabel(m?: string) {
  return (m ? METHOD_BADGES[m] : undefined) ?? DEFAULT_METHOD_BADGE
}

const CSV_HEADERS = [
  '客户姓名',
  '邮箱',
  '电话',
  '剩余积分',
  '已消耗积分',
  '创建项目数',
  '上传图纸数',
  '识别点位数',
  '生成报价数',
  '生成合同数',
  'AI对话数',
  'AI消息数',
  '最近活跃时间',
]

export function downloadCustomersCsv(customers: CustomerUsageReport['customers']) {
  const rows = customers.map((c) => [
    c.name,
    c.email,
    c.phone,
    c.aiCredits,
    c.creditsConsumed,
    c.projectCount,
    c.sheetCount,
    c.pointCount,
    c.quoteCount,
    c.contractCount,
    c.conversationCount,
    c.messageCount,
    formatDateTime(c.lastActiveAt),
  ])
  const csvContent =
    '\uFEFF' +
    [CSV_HEADERS, ...rows]
      .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `繁梦空间-客户使用报告-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

export function formatLatencyMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—'
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(2)} s`
}

export function buildTopErrorsMarkdownDigest(
  fingerprints: ErrorFingerprintRow[],
  rangeLabel: string,
): string {
  if (fingerprints.length === 0) {
    return `# 繁梦空间 · 高频报错 Top 10 排查包（${rangeLabel}）\n\n当前时间窗口内未捕获高频报错指纹，系统运行稳定。`
  }
  return [
    `# 繁梦空间 · 高频报错 Top ${fingerprints.length} 排查包（${rangeLabel}）`,
    `> 所有摘要与路由均已自动脱敏，可直接粘贴给运维巡检/AI 自愈修复。`,
    '',
    ...fingerprints.flatMap((fp, idx) => [`## #${idx + 1}`, fp.triageMarkdown, '']),
  ].join('\n')
}

export function buildMarkdownDigest(
  report: CustomerUsageReport,
  overview?: AdminAnalyticsOverview,
): string {
  const k = report.kpis
  const lines = [
    `# 繁梦空间 · 宣传期运维与客户使用巡检日报（${formatDateTime(overview?.generatedAt ?? report.generatedAt)}）`,
    ...(overview
      ? [
          `- 统计窗口：${overview.rangeLabel} · 实时在线 ${overview.online.total} 人（网页 ${overview.online.web} / 桌面 ${overview.online.desktop}）`,
          `- 流量与触达：${overview.traffic.pv} PV / ${overview.traffic.uv} UV · 桌面下载 ${overview.downloads.total} 次 · 微信弹窗 ${overview.health.wechatQrOpensInRange} 次 · 新增注册 ${overview.users.newInRange} 人`,
          `- 积分拦截：积分不足触发 ${overview.creditsGuard.insufficientCount} 次（影响 ${overview.creditsGuard.affectedUsers} 位注册用户 / ${overview.creditsGuard.affectedSessions} 个会话）`,
          `- 异常概览：近 24h 报错 ${overview.health.errors24h} 次 · 当前窗口聚合指纹 ${overview.health.uniqueErrorFingerprints} 类 · 3D 加载中位 ${formatLatencyMs(overview.health.median3dLoadMs)} / P95 ${formatLatencyMs(overview.health.p953dLoadMs)}`,
        ]
      : []),
    `- 客户总数：${k.totalCustomers} 人（近 7 日活跃：${k.activeCustomers7d} 人）`,
    `- 业务转化：项目 ${k.totalProjects} 个 → 户型图纸 ${k.totalSheets} 张（其中 0 点位待确认 ${k.zeroPointSheets} 张） → 报价单 ${k.totalQuotes} 份 → 合同 ${k.totalContracts} 份`,
    `- AI 运行：累计消息 ${k.totalAiMessages} 条，消耗积分 ${k.totalCreditsConsumed}，捕获异常 ${k.aiErrorCount} 次`,
  ]

  if (overview && overview.launchFunnel.stages.length > 0) {
    lines.push(
      '',
      '## 宣传期全链路转化漏斗',
      ...overview.launchFunnel.stages.map(
        (st, idx) =>
          `- ${idx + 1}. ${st.label}：${st.count}（占起点 ${st.rateFromStartPct}%${idx > 0 ? `，环比转化 ${st.stepConversionPct}%` : ''}${st.detail ? `，${st.detail}` : ''}）`,
      ),
    )
  }

  if (overview && overview.aiActionHealth.length > 0) {
    lines.push(
      '',
      '## AI 核心动作健康',
      ...overview.aiActionHealth.map(
        (row) =>
          `- ${row.label}：总计 ${row.total} 次，成功率 ${row.successRatePct !== null ? `${row.successRatePct}%` : '—'}，中位 ${formatLatencyMs(row.medianMs)} / P95 ${formatLatencyMs(row.p95Ms)}${row.topReasonCode ? `，主失败码 ${row.topReasonCode}` : ''}`,
      ),
    )
  }

  if (overview && overview.errorFingerprints.length > 0) {
    lines.push(
      '',
      `## 高频报错 Top ${overview.errorFingerprints.length}（按指纹聚合）`,
      ...overview.errorFingerprints.map(
        (fp, idx) =>
          `- #${idx + 1} [\`${fp.fingerprint}\`] ${fp.errorName}（${fp.count} 次 / ${fp.affectedSessions} 会话 / ${fp.affectedUsers} 用户）@ \`${fp.primaryRoute}\`：${fp.summary}`,
      ),
    )
  }

  lines.push(
    '',
    '## 模型调用分布',
    ...(report.modelStats.length
      ? report.modelStats.map(
          (m) =>
            `- ${m.model}：调用 ${m.calls} 次（其中 Auto 自动路由 ${m.autoRoutedCount} 次），消耗 ${m.credits} 积分`,
        )
      : ['- 暂无记录']),
    '',
    '## 最近活跃客户 Top 5',
    ...report.customers
      .slice(0, 5)
      .map(
        (c) =>
          `- ${c.name}：项目 ${c.projectCount} / 图纸 ${c.sheetCount} / 报价 ${c.quoteCount} / 剩余积分 ${c.aiCredits}（最后活跃：${formatDateTime(c.lastActiveAt)}）`,
      ),
  )

  if (report.errorLogs.length > 0) {
    lines.push(
      '',
      '## 最近 AI 报错记录',
      ...report.errorLogs
        .slice(0, 5)
        .map(
          (e) =>
            `- [${formatDateTime(e.createdAt)}] ${e.userName} (${e.modelName})：${e.errorMessage} | 指令：${e.promptPreview}`,
        ),
    )
  }
  return lines.join('\n')
}
