'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Check, Download, RefreshCw } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { useToast } from '@astryxdesign/core/Toast'
import type {
  AdminAnalyticsOverview,
  AdminErrorStreamItem,
  ErrorFingerprintRow,
  OverviewRange,
} from '@/lib/admin-analytics'
import type { CustomerUsageReport } from '@/lib/usage-diagnostics'

import { formatDateTime } from './format-date-time'
import {
  buildMarkdownDigest,
  buildTopErrorsMarkdownDigest,
  downloadCustomersCsv,
} from './reports-export'
import {
  AiHealthAndCreditsPanel,
  ErrorFingerprintsPanel,
  LaunchFunnelPanel,
  LaunchWarroomKpiGrid,
} from './reports-launch-warroom'
import {
  AiTab,
  CustomersTab,
  ErrorsTab,
  ImagePreviewModal,
  ReportKpiGrid,
  SheetsTab,
} from './reports-tabs'

const TIME_WINDOW_OPTIONS: Array<{ value: OverviewRange; label: string }> = [
  { value: '24h', label: '今日（24h）' },
  { value: '7d', label: '近 7 天' },
  { value: '30d', label: '近 30 天' },
]

export function UsageReportsClient({
  report,
  overview,
}: {
  report: CustomerUsageReport
  overview: AdminAnalyticsOverview
}) {
  const router = useRouter()
  const showToast = useToast()
  const [refreshing, startRefresh] = useTransition()
  const [activeTab, setActiveTab] = useState('warroom')
  const [customerQuery, setCustomerQuery] = useState('')
  const [onlyZeroSheet, setOnlyZeroSheet] = useState(false)
  const [copiedFingerprint, setCopiedFingerprint] = useState<string | null>(null)
  const [previewImg, setPreviewImg] = useState<{ url: string; title: string } | null>(null)

  const selectedWindowValue: OverviewRange =
    overview.range === 'today'
      ? '24h'
      : overview.range === '24h' || overview.range === '7d' || overview.range === '30d'
        ? overview.range
        : '7d'

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase()
    if (!q) return report.customers
    return report.customers.filter((c) =>
      `${c.name} ${c.email} ${c.phone}`.toLowerCase().includes(q),
    )
  }, [report.customers, customerQuery])

  const zeroSheetCount = useMemo(
    () => report.sheetInspections.filter((x) => x.pointCount === 0).length,
    [report.sheetInspections],
  )

  const filteredSheets = useMemo(() => {
    if (!onlyZeroSheet) return report.sheetInspections
    return report.sheetInspections.filter((s) => s.pointCount === 0)
  }, [report.sheetInspections, onlyZeroSheet])

  function handleRangeChange(nextRange: string) {
    if (nextRange === selectedWindowValue) return
    startRefresh(() => {
      router.replace(`/settings/reports?range=${encodeURIComponent(nextRange)}`, { scroll: false })
    })
  }

  function exportCsv() {
    downloadCustomersCsv(report.customers)
    showToast({ body: '已导出 CSV 客户使用报表' })
  }

  function copyMarkdownDigest() {
    void navigator.clipboard?.writeText(buildMarkdownDigest(report, overview))
    showToast({ body: '已复制宣传期 Markdown 运维巡检日报' })
  }

  function copyFingerprintTicket(row: ErrorFingerprintRow) {
    void navigator.clipboard?.writeText(row.triageMarkdown)
    setCopiedFingerprint(row.fingerprint)
    window.setTimeout(() => {
      setCopiedFingerprint((prev) => (prev === row.fingerprint ? null : prev))
    }, 1800)
    showToast({ body: `已复制排查单（${row.fingerprint}），可直接粘贴给 AI 自愈修复` })
  }

  function copyAllTopFingerprints() {
    void navigator.clipboard?.writeText(
      buildTopErrorsMarkdownDigest(overview.errorFingerprints, overview.rangeLabel),
    )
    showToast({ body: `已复制高频报错 Top ${overview.errorFingerprints.length} 巡检包` })
  }

  function copyErrorLog(err: CustomerUsageReport['errorLogs'][number]) {
    const text = `[排障日志] 时间: ${err.createdAt}\n客户: ${err.userName} (${err.userId})\n模型: ${err.modelName} (${err.modelId})\n项目ID: ${err.projectId ?? '无'}\n用户指令: ${err.promptPreview}\n报错信息: ${err.errorMessage}`
    void navigator.clipboard?.writeText(text)
    showToast({ body: '已复制该条排障上下文' })
  }

  function copyStreamError(item: AdminErrorStreamItem) {
    void navigator.clipboard?.writeText(item.copyText)
    showToast({ body: '已复制脱敏排障单' })
  }

  const { kpis } = report
  const totalErrorStreamCount = Math.max(overview.errorStream.length, report.errorLogs.length)

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            size="sm"
            href="/settings"
            as={Link}
            icon={<ArrowLeft />}
            label="返回设置"
          />
          <SegmentedControl
            value={selectedWindowValue}
            onChange={handleRangeChange}
            size="sm"
            label="统计时间窗口"
          >
            {TIME_WINDOW_OPTIONS.map((opt) => (
              <SegmentedControlItem key={opt.value} value={opt.value} label={opt.label} />
            ))}
          </SegmentedControl>
          <span className="text-xs text-muted-foreground">
            窗口：{overview.rangeLabel} · 更新于 {formatDateTime(overview.generatedAt)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => startRefresh(() => router.refresh())}
            isLoading={refreshing}
            icon={<RefreshCw />}
            label="刷新数据"
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={copyMarkdownDigest}
            icon={<Check />}
            label="复制巡检日报"
          />
          <Button size="sm" onClick={exportCsv} icon={<Download />} label="导出 CSV 报表" />
        </div>
      </div>

      <LaunchWarroomKpiGrid overview={overview} />

      <div className="w-full">
        <TabList
          role="tablist"
          value={activeTab}
          onChange={setActiveTab}
          size="sm"
          layout="fill"
          aria-label="诊断台视图切换"
        >
          <Tab
            value="warroom"
            label="宣传期作战总览"
            panelId="reports-panel"
            endContent={
              overview.errorFingerprints.length > 0 ? (
                <span className="ml-1.5 rounded-full bg-destructive/15 px-1.5 text-xs font-semibold text-destructive">
                  Top {overview.errorFingerprints.length}
                </span>
              ) : null
            }
          />
          <Tab
            value="customers"
            label={`客户使用明细 (${report.customers.length})`}
            panelId="reports-panel"
          />
          <Tab
            value="sheets"
            label={`图纸识别复盘 (${report.sheetInspections.length})`}
            panelId="reports-panel"
            endContent={
              kpis.zeroPointSheets > 0 ? (
                <span className="ml-1.5 rounded-full bg-amber-500/20 px-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                  {kpis.zeroPointSheets} 待查
                </span>
              ) : null
            }
          />
          <Tab
            value="ai"
            label={`AI 模型与对话 (${report.recentConversations.length})`}
            panelId="reports-panel"
          />
          <Tab
            value="errors"
            label={`异常明细 (${totalErrorStreamCount})`}
            panelId="reports-panel"
            endContent={
              totalErrorStreamCount > 0 ? (
                <span className="ml-1.5 rounded-full bg-destructive/15 px-1.5 text-xs font-semibold text-destructive">
                  {totalErrorStreamCount}
                </span>
              ) : null
            }
          />
        </TabList>

        {activeTab === 'warroom' ? (
          <div className="mt-4 flex flex-col gap-5">
            <ErrorFingerprintsPanel
              fingerprints={overview.errorFingerprints}
              rangeLabel={overview.rangeLabel}
              copiedFingerprint={copiedFingerprint}
              onCopyTicket={copyFingerprintTicket}
              onCopyAllTickets={copyAllTopFingerprints}
            />
            <LaunchFunnelPanel funnel={overview.launchFunnel} />
            <AiHealthAndCreditsPanel
              aiActionHealth={overview.aiActionHealth}
              creditsGuard={overview.creditsGuard}
            />
            <ReportKpiGrid kpis={kpis} />
          </div>
        ) : null}

        {activeTab === 'customers' ? (
          <CustomersTab
            customers={filteredCustomers}
            query={customerQuery}
            onQueryChange={setCustomerQuery}
          />
        ) : null}

        {activeTab === 'sheets' ? (
          <SheetsTab
            sheets={filteredSheets}
            uploadLogs={report.uploadLogs}
            zeroCount={zeroSheetCount}
            onlyZeroSheet={onlyZeroSheet}
            onToggleZero={() => setOnlyZeroSheet((v) => !v)}
            onPreview={setPreviewImg}
          />
        ) : null}

        {activeTab === 'ai' ? (
          <AiTab
            modelStats={report.modelStats}
            toolStats={report.toolStats}
            recentConversations={report.recentConversations}
          />
        ) : null}

        {activeTab === 'errors' ? (
          <ErrorsTab
            errorLogs={report.errorLogs}
            errorStream={overview.errorStream}
            onCopyError={copyErrorLog}
            onCopyStreamError={copyStreamError}
          />
        ) : null}
      </div>

      <ImagePreviewModal image={previewImg} onClose={() => setPreviewImg(null)} />
    </div>
  )
}
