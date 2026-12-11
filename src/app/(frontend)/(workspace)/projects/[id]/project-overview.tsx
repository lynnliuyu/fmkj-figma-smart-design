'use client'

import { useRef, useState } from 'react'
import { Box, MapPinned, Pencil } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { yuan } from '@/lib/quotes'
import { cn } from '@/lib/utils'

import { ProjectForm, type ProjectFormValues } from '../project-form'
import { WORKBENCH_PAGE_CLASS, WORKBENCH_SECTION_HEADING_CLASS } from '@/components/page-header'
import { Panel } from '@/components/panel'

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

/** 一项资料：没填写时显示浅色的「未填写」，不留空白 */
function Field({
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
          'mt-1 text-sm break-words',
          empty ? 'text-muted-foreground' : 'font-medium text-foreground',
        )}
      >
        {children ?? (value || '未填写')}
      </dd>
    </div>
  )
}

/**
 * 项目信息：紧凑清爽的项目核心档案（客户与房屋、方案配置、备注与需求），
 * 点「编辑信息」进入表单；删除项目只在编辑视图底部出现。
 */
export function ProjectOverview({
  data,
  form,
  owners,
  readOnly,
  twin3dEnabled = false,
  danger,
}: {
  data: ProjectOverviewData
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

  if (editing) {
    return (
      <div className={WORKBENCH_PAGE_CLASS}>
        <ProjectForm initial={form} owners={owners} onSaved={closeEditor} onCancel={closeEditor} />
        {danger}
      </div>
    )
  }

  return (
    <div className={WORKBENCH_PAGE_CLASS}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className={WORKBENCH_SECTION_HEADING_CLASS}>项目信息</h2>
            <Badge variant={data.stage.variant} label={data.stage.label} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">更新于 {data.updated}</p>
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

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-5 lg:col-span-2">
          <Panel id="overview-customer" title="客户与房屋" flush>
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 px-6 py-4">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">客户</p>
                <p
                  className={cn(
                    'mt-1 truncate text-lg font-semibold tracking-tight',
                    !data.customerName && 'font-normal text-muted-foreground',
                  )}
                >
                  {data.customerName || '未填写客户姓名'}
                </p>
              </div>
              {data.customerPhone ? (
                <a
                  href={`tel:${data.customerPhone}`}
                  className="rounded-md text-sm font-medium tabular-nums text-foreground underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                >
                  {data.customerPhone}
                </a>
              ) : (
                <span className="text-sm text-muted-foreground">未填写电话</span>
              )}
            </div>
            <dl className="grid gap-4 border-t border-border/60 px-6 py-4 sm:grid-cols-2">
              <Field label="小区 / 楼盘" value={data.community} />
              <Field label="房号 / 详细地址" value={data.address} />
            </dl>
          </Panel>

          <Panel id="overview-notes" title="备注与需求" flush>
            {data.needSummary ? (
              <div className="border-b border-border/60 px-6 py-4">
                <p className="text-xs font-medium text-muted-foreground">业主需求摘要</p>
                <p className="mt-2 text-sm leading-relaxed whitespace-pre-line text-fg-secondary">
                  {data.needSummary}
                </p>
              </div>
            ) : null}
            {data.notes ? (
              <p className="px-6 py-4 text-sm leading-relaxed whitespace-pre-line text-fg-secondary">
                {data.notes}
              </p>
            ) : (
              <p className="px-6 py-4 text-sm text-muted-foreground">
                暂无备注{readOnly ? '' : '，点「编辑信息」补充'}。
              </p>
            )}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <Panel id="overview-config" title="方案配置">
            <dl className="grid gap-4">
              <Field label="主平台" value={data.platform} />
              <Field label="预算">
                {data.budget ? (
                  <span className="tabular-nums">{yuan(data.budget)}</span>
                ) : undefined}
              </Field>
              <Field label="项目名称" value={data.displayName} />
            </dl>
          </Panel>
        </div>
      </div>
    </div>
  )
}
