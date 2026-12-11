'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Check, Download, RefreshCw } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { useToast } from '@astryxdesign/core/Toast'
import type { CustomerUsageReport } from '@/lib/usage-diagnostics'

import { formatDateTime } from './format-date-time'
import { buildMarkdownDigest, downloadCustomersCsv } from './reports-export'
import {
  AiTab,
  CustomersTab,
  ErrorsTab,
  ImagePreviewModal,
  ReportKpiGrid,
  SheetsTab,
} from './reports-tabs'

export function UsageReportsClient({ report }: { report: CustomerUsageReport }) {
  const router = useRouter()
  const showToast = useToast()
  const [refreshing, startRefresh] = useTransition()
  const [activeTab, setActiveTab] = useState('customers')
  const [customerQuery, setCustomerQuery] = useState('')
  const [onlyZeroSheet, setOnlyZeroSheet] = useState(false)
  const [previewImg, setPreviewImg] = useState<{ url: string; title: string } | null>(null)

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

  function exportCsv() {
    downloadCustomersCsv(report.customers)
    showToast({ body: '已导出 CSV 客户使用报表' })
  }

  function copyMarkdownDigest() {
    void navigator.clipboard?.writeText(buildMarkdownDigest(report))
    showToast({ body: '已复制 Markdown 运维巡检日报' })
  }

  function copyErrorLog(err: CustomerUsageReport['errorLogs'][number]) {
    const text = `[排障日志] 时间: ${err.createdAt}\n客户: ${err.userName} (${err.userId})\n模型: ${err.modelName} (${err.modelId})\n项目ID: ${err.projectId ?? '无'}\n用户指令: ${err.promptPreview}\n报错信息: ${err.errorMessage}`
    void navigator.clipboard?.writeText(text)
    showToast({ body: '已复制该条排障上下文' })
  }

  const { kpis } = report

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Button
            variant="secondary"
            size="sm"
            href="/settings"
            as={Link}
            icon={<ArrowLeft />}
            label="返回设置"
          />
          <span className="text-xs text-muted-foreground">
            数据生成于 {formatDateTime(report.generatedAt)}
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

      <ReportKpiGrid kpis={kpis} />

      <div className="w-full">
        <TabList
          value={activeTab}
          onChange={setActiveTab}
          size="sm"
          layout="fill"
          aria-label="报表分类"
        >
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
            label={`AI 模型与对话追踪 (${report.recentConversations.length})`}
            panelId="reports-panel"
          />
          <Tab
            value="errors"
            label={`异常与排障日志 (${report.errorLogs.length})`}
            panelId="reports-panel"
            endContent={
              report.errorLogs.length > 0 ? (
                <span className="ml-1.5 rounded-full bg-destructive/15 px-1.5 text-xs font-semibold text-destructive">
                  {report.errorLogs.length}
                </span>
              ) : null
            }
          />
        </TabList>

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
          <ErrorsTab errorLogs={report.errorLogs} onCopyError={copyErrorLog} />
        ) : null}
      </div>

      <ImagePreviewModal image={previewImg} onClose={() => setPreviewImg(null)} />
    </div>
  )
}
