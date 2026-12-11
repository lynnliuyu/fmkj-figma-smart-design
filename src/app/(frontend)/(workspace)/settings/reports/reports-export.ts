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

export function buildMarkdownDigest(report: CustomerUsageReport): string {
  const k = report.kpis
  const lines = [
    `# 繁梦空间 · 客户使用与运维巡检日报（${formatDateTime(report.generatedAt)}）`,
    `- 客户总数：${k.totalCustomers} 人（近 7 日活跃：${k.activeCustomers7d} 人）`,
    `- 业务转化：项目 ${k.totalProjects} 个 → 户型图纸 ${k.totalSheets} 张（其中 0 点位待确认 ${k.zeroPointSheets} 张） → 报价单 ${k.totalQuotes} 份 → 合同 ${k.totalContracts} 份`,
    `- AI 运行：累计消息 ${k.totalAiMessages} 条，消耗积分 ${k.totalCreditsConsumed}，捕获异常 ${k.aiErrorCount} 次`,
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
  ]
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
