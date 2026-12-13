'use client'

import { useMemo, useRef, useState } from 'react'
import { Box, MapPinned, Pencil } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { WORKBENCH_PAGE_CLASS, WORKBENCH_SECTION_HEADING_CLASS } from '@/components/page-header'
import { Panel } from '@/components/panel'
import { yuan } from '@/lib/quotes'
import { cn } from '@/lib/utils'

import { ProjectForm, type ProjectFormValues } from '../project-form'
import { OverviewKpiCards } from './overview-kpi-cards'
import type { ProjectVisualOverview } from './overview-summary'
import { OverviewVisualBoard } from './overview-visual-board'
import { OverviewWorkflowBar } from './overview-workflow-bar'

function createFallbackOverview(projectId: string, twin3dEnabled: boolean): ProjectVisualOverview {
  const steps: ProjectVisualOverview['workflow']['steps'] = [
    {
      key: 'floorplan',
      index: 1,
      title: '上传底图',
      detail: '待上传户型图',
      href: `/projects/${projectId}/point-map`,
      state: 'current',
    },
    {
      key: 'points',
      index: 2,
      title: '2D 布点',
      detail: '待放置设备点位',
      href: `/projects/${projectId}/point-map`,
      state: 'upcoming',
    },
    {
      key: 'quote',
      index: 3,
      title: '生成报价',
      detail: '待生成报价单',
      href: `/projects/${projectId}/quotes`,
      state: 'upcoming',
    },
    ...(twin3dEnabled
      ? [
          {
            key: 'twin3d' as const,
            index: 4,
            title: '3D 空间',
            detail: '需先上传底图',
            href: `/projects/${projectId}/twin-3d`,
            state: 'upcoming' as const,
          },
        ]
      : []),
    {
      key: 'delivery',
      index: twin3dEnabled ? 5 : 4,
      title: '合同与分享',
      detail: '待起草与分享',
      href: `/projects/${projectId}/contract`,
      state: 'upcoming',
    },
  ]

  return {
    floors: [],
    floorCount: 0,
    roomCount: 0,
    pointCount: 0,
    unassignedPointCount: 0,
    rooms: [],
    systems: [],
    quotes: { count: 0, primary: null, primarySource: null, recent: [] },
    twin3d: { enabled: twin3dEnabled, totalFloors: 0, readyFloors: 0 },
    contract: { status: 'none', label: '未起草', number: null, amount: null },
    share: {
      status: 'off',
      active: false,
      hasPassword: false,
      expired: false,
      label: '未开启',
      detail: '业主免登录分享未开启',
    },
    workflow: {
      steps,
      completedCount: 0,
      totalCount: steps.length,
      nextAction: {
        headline: '先上传户型底图，即可快速布点并自动生成报价与 3D 空间。',
        ctaLabel: '去上传底图',
        href: `/projects/${projectId}/point-map`,
      },
    },
  }
}

export type ProjectOverviewData = {
  id: string
  displayName: string
  customerName: string | null
  customerPhone: string | null
  community: string | null
  address: string | null
  platform: string | null
  budget: number | null
  notes: string | null
  needSummary: string | null
  updated: string
  stage: { label: string; variant: 'neutral' | 'info' | 'warning' | 'success' }
}

/** 紧凑档案项：有值时清晰展示，未填项淡化且不占多余空间。 */
function ArchiveField({
  label,
  value,
  className,
  children,
}: {
  label: string
  value?: string | null
  className?: string
  children?: React.ReactNode
}) {
  const empty = !children && !value
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          'mt-0.5 text-sm break-words',
          empty ? 'text-muted-foreground/80' : 'font-medium text-foreground',
        )}
      >
        {children ?? (value || '未填写')}
      </dd>
    </div>
  )
}

/**
 * 项目总览：
 * 1. 顶部 4 项核心指标概览卡（户型点位 / 报价方案 / 3D 空间 / 合同与业主分享）；
 * 2. 全流程 5 步可视化进度条与下一步建议；
 * 3. 主画板（户型点位缩略预览 + 房间分布、设备系统占比与最近报价快链）；
 * 4. 下半区紧凑收纳客户档案、平台预算、需求摘要与备注；点「编辑信息」进入 ProjectForm 与 DeleteProject。
 */
export function ProjectOverview({
  data,
  summary,
  form,
  owners,
  readOnly,
  twin3dEnabled = false,
  danger,
}: {
  data: ProjectOverviewData
  summary?: ProjectVisualOverview
  form: ProjectFormValues
  owners?: { value: string; label: string }[]
  readOnly: boolean
  twin3dEnabled?: boolean
  danger?: React.ReactNode
}) {
  const [editing, setEditing] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  const closeEditor = () => {
    setEditing(false)
    requestAnimationFrame(() => editButton.current?.focus())
  }

  const effectiveSummary = useMemo(
    () => summary ?? createFallbackOverview(data.id, twin3dEnabled),
    [summary, data.id, twin3dEnabled],
  )

  if (editing) {
    return (
      <div className={WORKBENCH_PAGE_CLASS}>
        <ProjectForm initial={form} owners={owners} onSaved={closeEditor} onCancel={closeEditor} />
        {danger}
      </div>
    )
  }

  const metaLine = [data.community, data.platform, data.budget ? `预算 ${yuan(data.budget)}` : null]
    .filter(Boolean)
    .join(' · ')

  const archiveFields = [
    data.customerName ? { key: 'customerName', label: '客户姓名', value: data.customerName } : null,
    data.customerPhone
      ? {
          key: 'customerPhone',
          label: '联系电话',
          node: (
            <a
              href={`tel:${data.customerPhone}`}
              className="font-medium text-foreground underline-offset-4 hover:underline tabular-nums focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              {data.customerPhone}
            </a>
          ),
        }
      : null,
    data.platform ? { key: 'platform', label: '主平台', value: data.platform } : null,
    data.community ? { key: 'community', label: '小区 / 楼盘', value: data.community } : null,
    data.address ? { key: 'address', label: '房号 / 详细地址', value: data.address } : null,
    data.budget
      ? {
          key: 'budget',
          label: '项目预算',
          node: <span className="tabular-nums">{yuan(data.budget)}</span>,
        }
      : null,
  ].filter((item): item is NonNullable<typeof item> => item !== null)

  const missingArchiveLabels = [
    !data.customerName ? '客户姓名' : null,
    !data.customerPhone ? '联系电话' : null,
    !data.platform ? '主平台' : null,
    !data.community ? '小区 / 楼盘' : null,
    !data.address ? '房号地址' : null,
    !data.budget ? '预算' : null,
  ].filter((label): label is string => label !== null)

  return (
    <div className={WORKBENCH_PAGE_CLASS}>
      {/* 页头 */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className={WORKBENCH_SECTION_HEADING_CLASS}>项目总览</h2>
            <Badge variant={data.stage.variant} label={data.stage.label} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            更新于 {data.updated}
            {metaLine ? ` · ${metaLine}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            href={`/projects/${data.id}/point-map`}
            icon={<MapPinned />}
            label="点位图"
          />
          {twin3dEnabled ? (
            <Button
              variant="secondary"
              size="sm"
              href={`/projects/${data.id}/twin-3d`}
              icon={<Box />}
              label="3D 空间"
            />
          ) : null}
          {readOnly ? null : (
            <Button
              ref={editButton}
              variant="primary"
              size="sm"
              onClick={() => setEditing(true)}
              icon={<Pencil />}
              label="编辑信息"
            />
          )}
        </div>
      </header>

      {/* 1. 顶部 4 项核心指标概览卡 */}
      <OverviewKpiCards projectId={data.id} summary={effectiveSummary} />

      {/* 2. 全流程 5 步可视化进度条 + 下一步建议 */}
      <OverviewWorkflowBar summary={effectiveSummary} />

      {/* 3. 主画板：户型点位预览 + 房间与设备分布 + 最近报价 */}
      <OverviewVisualBoard projectId={data.id} summary={effectiveSummary} />

      {/* 4. 紧凑下半区：客户档案、平台预算、需求摘要与备注 */}
      <div className="grid gap-5 lg:grid-cols-12" data-slot="overview-archive-section">
        <div className="min-w-0 lg:col-span-7">
          <Panel
            id="overview-customer"
            title="客户与房屋档案"
            actions={
              !readOnly ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditing(true)}
                  icon={<Pencil />}
                  label="补充 / 修改"
                />
              ) : null
            }
          >
            {archiveFields.length > 0 ? (
              <div className="space-y-4">
                <dl
                  className={cn(
                    'grid gap-x-6 gap-y-4',
                    archiveFields.length === 1
                      ? 'grid-cols-1'
                      : archiveFields.length === 2
                        ? 'sm:grid-cols-2'
                        : 'sm:grid-cols-3',
                  )}
                >
                  {archiveFields.map((item) => (
                    <ArchiveField key={item.key} label={item.label} value={item.value}>
                      {item.node}
                    </ArchiveField>
                  ))}
                </dl>
                {missingArchiveLabels.length > 0 ? (
                  <p className="border-t border-border/60 pt-3 text-xs text-muted-foreground">
                    待补充：{missingArchiveLabels.join('、')}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                尚未完善客户姓名、楼盘地址、主平台与预算
                {readOnly ? '。' : '，点击右上「编辑信息」快速补齐。'}
              </p>
            )}
          </Panel>
        </div>

        <div className="min-w-0 lg:col-span-5">
          <Panel id="overview-notes" title="需求摘要与备注" flush>
            {data.needSummary ? (
              <div className="border-b border-border/60 px-6 py-4">
                <p className="text-xs font-medium text-muted-foreground">业主需求摘要</p>
                <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-line text-fg-secondary">
                  {data.needSummary}
                </p>
              </div>
            ) : null}
            {data.notes ? (
              <div className="px-6 py-4">
                {data.needSummary ? (
                  <p className="mb-1.5 text-xs font-medium text-muted-foreground">设计师备注</p>
                ) : null}
                <p className="text-sm leading-relaxed whitespace-pre-line text-fg-secondary">
                  {data.notes}
                </p>
              </div>
            ) : !data.needSummary ? (
              <p className="px-6 py-4 text-sm text-muted-foreground">
                暂无需求摘要与备注{readOnly ? '' : '，点「编辑信息」补充'}。
              </p>
            ) : null}
          </Panel>
        </div>
      </div>
    </div>
  )
}
