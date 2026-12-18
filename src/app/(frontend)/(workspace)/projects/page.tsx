import Form from 'next/form'
import Link from 'next/link'
import {
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  Plus,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react'
import type { Where } from 'payload'

import { EmptyState } from '@/components/empty-state'
import { FilterTabs } from '@/components/filter-tabs'
import { PageHeader, WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table'
import { SearchField } from '@/components/search-field'
import { relId } from '@/lib/access'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { clampPage, PAGE_SIZE } from '@/lib/projects-pagination'
import { getPayloadClient } from '@/lib/payload'
import { countScenePoints } from '@/lib/point-count'
import { fmtDate } from '@/lib/projects'
import { yuan } from '@/lib/quotes'
import { isDemoProjectName, projectDisplayName } from '@/lib/project-name'

import { claimDemoProject } from './actions'
import { redirectToLogin } from '@/lib/login-redirect'

export const metadata = { title: pageTitle('项目') }

type Amount = { value: number; caption: string }

/** 系统为新成员发放的示例项目，名称带「【示例】」前缀 */
const isDemo = isDemoProjectName

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; view?: string; page?: string }>
}) {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()
  const { q = '', view = '', page: pageParam = '' } = await searchParams
  const archived = view === 'archived'
  const keyword = q.trim()
  const payload = await getPayloadClient()

  const statusWhere: Where = archived
    ? { status: { equals: 'archived' } }
    : { status: { not_equals: 'archived' } }
  const where: Where = keyword
    ? {
        and: [
          statusWhere,
          {
            or: [
              { name: { like: keyword } },
              { customerName: { like: keyword } },
              { community: { like: keyword } },
              { address: { like: keyword } },
              { customerPhone: { like: keyword } },
            ],
          },
        ],
      }
    : statusWhere

  // 页码先夹到 1..MAX_PAGE：非数字 / 0 / 负数 / 小数回落第 1 页；过大的（1e18、Infinity）夹到上限，
  // 再由下面的 totalDocs 回落末页。必须夹，否则数据库会拼出溢出 offset 直接 500（#213 实测 1e18）。
  const requestedPage = clampPage(pageParam)

  const findPage = (page: number) =>
    payload.find({
      collection: 'projects',
      where,
      depth: 0,
      limit: PAGE_SIZE,
      page,
      // 总数复用状态页签计数，搜索时才另计匹配数。
      pagination: false,
      sort: '-updatedAt',
      user,
      overrideAccess: false,
      select: {
        name: true,
        customerName: true,
        community: true,
        platform: true,
        status: true,
        pointCount: true,
        updatedAt: true,
      },
    })
  const countProjects = (where: Where) =>
    payload.count({ collection: 'projects', where, user, overrideAccess: false })
  const activeCountPromise = countProjects({ status: { not_equals: 'archived' } })
  const archivedCountPromise = countProjects({ status: { equals: 'archived' } })
  const [result, activeCount, archivedCount, matchedCount, demoCount] = await Promise.all([
    findPage(requestedPage),
    activeCountPromise,
    archivedCountPromise,
    keyword ? countProjects(where) : archived ? archivedCountPromise : activeCountPromise,
    countProjects({ and: [{ owner: { equals: user.id } }, { name: { like: '【示例】' } }] }),
  ])
  const totalPages = Math.max(1, Math.ceil(matchedCount.totalDocs / PAGE_SIZE))
  const page = Math.min(requestedPage, totalPages)
  const projects = (page === requestedPage ? result : await findPage(page)).docs
  const ids = projects.map((p) => p.id)

  // 还没有点位数统计的旧项目：一次查询补算（下次保存点位图时会写入）
  const legacy = projects.filter((p) => p.pointCount == null).map((p) => p.id)
  const legacyMaps = legacy.length
    ? payload.find({
        collection: 'projects',
        where: { id: { in: legacy } },
        depth: 0,
        limit: legacy.length,
        pagination: false,
        user,
        overrideAccess: false,
        select: { pointMap: true },
      })
    : { docs: [] }

  // 点位与报价的批量读取互相独立。
  const [quotes, maps] = ids.length
    ? await Promise.all([
        payload.find({
          collection: 'quotes',
          where: { project: { in: ids } },
          depth: 0,
          limit: 2000,
          pagination: false,
          sort: '-updatedAt',
          user,
          overrideAccess: false,
          select: { project: true, total: true, status: true },
        }),
        legacyMaps,
      ])
    : [{ docs: [] }, { docs: [] }]
  const counts = new Map(maps.docs.map((d) => [d.id, countScenePoints(d.pointMap)]))
  for (const p of projects) if (p.pointCount == null) p.pointCount = counts.get(p.id) ?? 0

  const quoteStats = new Map<string, { latest: number | null; accepted: number | null }>()
  for (const quote of quotes.docs) {
    const pid = relId(quote.project)
    if (!pid) continue
    const total = typeof quote.total === 'number' && Number.isFinite(quote.total) ? quote.total : 0
    if (total <= 0) continue
    const stat = quoteStats.get(pid) ?? { latest: null, accepted: null }
    if (stat.latest === null) stat.latest = total
    if (quote.status === 'accepted' && stat.accepted === null) stat.accepted = total
    quoteStats.set(pid, stat)
  }

  const amountOf = (pid: string): Amount | null => {
    const stat = quoteStats.get(pid)
    if (!stat) return null
    if (stat.accepted !== null && stat.accepted > 0)
      return { value: stat.accepted, caption: '已确认' }
    if (stat.latest !== null && stat.latest > 0) return { value: stat.latest, caption: '最新报价' }
    return null
  }

  /** 切状态页签、改搜索词都不带 page —— 自然回到第 1 页；只有翻页才显式传 page。 */
  const href = (patch: Record<string, string>) => {
    const params = new URLSearchParams({ q, view, ...patch })
    for (const [k, v] of [...params]) if (!v) params.delete(k)
    const s = params.toString()
    return s ? `/projects?${s}` : '/projects'
  }

  const canClaimDemo = demoCount.totalDocs === 0
  const showEmptyActions = projects.length === 0 && !keyword && !archived
  const showFirstPlanOnboarding =
    !archived &&
    !keyword &&
    activeCount.totalDocs + archivedCount.totalDocs <= demoCount.totalDocs &&
    projects.every((p) => isDemo(p.name))
  const claimButton = canClaimDemo ? (
    <form action={claimDemoProject}>
      <Button type="submit" variant="secondary" icon={<Sparkles />} label="领取示例项目" />
    </form>
  ) : null

  return (
    <section className={WORKBENCH_PAGE_CLASS}>
      <PageHeader
        title="项目工作台"
        description={
          keyword ? (
            <>
              匹配「{keyword}」共{' '}
              <span className="font-medium text-foreground tabular-nums">
                {matchedCount.totalDocs}
              </span>{' '}
              个
            </>
          ) : undefined
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {showEmptyActions ? null : claimButton}
            <Button variant="primary" href="/projects/new" icon={<Plus />} label="新建项目" />
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterTabs
          label="项目状态"
          trackClassName="max-sm:h-9"
          items={[
            {
              key: 'active',
              label: '进行中',
              count: activeCount.totalDocs,
              href: href({ view: '' }),
              active: !archived,
            },
            {
              key: 'archived',
              label: '已归档',
              count: archivedCount.totalDocs,
              href: href({ view: 'archived' }),
              active: archived,
            },
          ]}
        />
        <Form action="/projects" className="flex w-full items-center sm:w-auto">
          {archived ? <input type="hidden" name="view" value="archived" /> : null}
          <div className="relative min-w-0 flex-1 sm:w-72 sm:flex-none">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <SearchField
              name="q"
              defaultValue={q}
              placeholder="搜索项目、客户或楼盘…"
              ariaLabel="搜索项目"
              controlClassName="h-9 rounded-full border-0 bg-card pl-9 text-sm shadow-2xs ring-1 ring-border"
            />
          </div>
        </Form>
      </div>

      {showFirstPlanOnboarding ? (
        <Card
          padding={0}
          data-slot="projects-first-plan-onboarding"
          className="rounded-2xl border-0 bg-card px-5 py-4 text-card-foreground shadow-2xs ring-1 ring-border sm:px-6"
        >
          <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3.5 sm:items-center">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
              >
                <Upload className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold tracking-[-0.01em] text-foreground">
                  上传你的第一张户型图，3 分钟出 2D 点位图 + 自动报价 + 3D 实景展厅
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {projects.length > 0
                    ? '也可先点下方示例项目体验效果'
                    : '支持 PNG / JPG 户型图，上传后即可体验智能布点与 3D 实景展厅'}
                </p>
              </div>
            </div>
            <div className="shrink-0">
              <Button
                variant="primary"
                size="sm"
                href="/projects/new"
                icon={<Plus />}
                label="新建项目并上传户型图"
              />
            </div>
          </div>
        </Card>
      ) : null}

      {projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="size-5" />}
          title={
            keyword
              ? '没有找到符合条件的项目'
              : archived
                ? '还没有归档的项目'
                : '还没有进行中的项目'
          }
          description={
            keyword
              ? '请尝试其他关键词'
              : archived
                ? '已归档的历史项目会集中保存在这里'
                : '点击「新建项目」即可直接进入点位图画布'
          }
          action={
            showEmptyActions ? (
              <>
                <Button size="sm" href="/projects/new" icon={<Plus />} label="新建项目" />
                {claimButton}
              </>
            ) : null
          }
        />
      ) : (
        <Card
          padding={0}
          className="overflow-hidden rounded-2xl border-0 bg-card text-sm text-card-foreground shadow-xs ring-1 ring-border"
        >
          {/*
            官方 Table 的单元格自带 max-width:0（truncate 用），裸宽度类会被压成内边距宽，
            所以每处固定列宽都补 max-w-none；行悬停交给官方 hasHover。
          */}
          <Table hasHover>
            <TableHeader className="bg-muted/35">
              <TableRow isHeaderRow>
                <TableHeaderCell className="pl-4 text-xs font-semibold text-muted-foreground sm:pl-6">
                  项目名称与客户
                </TableHeaderCell>
                <TableHeaderCell className="w-28 max-w-none text-right text-xs font-semibold text-muted-foreground">
                  点位
                </TableHeaderCell>
                <TableHeaderCell className="hidden w-40 max-w-none text-right text-xs font-semibold text-muted-foreground sm:table-cell">
                  最新报价
                </TableHeaderCell>
                <TableHeaderCell className="hidden w-28 max-w-none pr-6 text-right text-xs font-semibold text-muted-foreground md:table-cell">
                  最近更新
                </TableHeaderCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              {projects.map((p) => {
                const pid = String(p.id)
                const amount = amountOf(pid)
                const display = projectDisplayName(p.name)
                return (
                  <TableRow key={pid} className="group relative">
                    <TableCell className="max-w-0 py-3.5 pl-4 sm:pl-6">
                      <div className="flex min-w-0 items-center gap-2">
                        <Link
                          href={`/projects/${pid}/point-map`}
                          prefetch={false}
                          className="truncate text-sm font-semibold text-foreground after:absolute after:inset-0"
                        >
                          {display}
                        </Link>
                        {isDemo(p.name) ? (
                          <Badge
                            variant="neutral"
                            className="h-4.5 shrink-0 px-1.5 text-[11px] font-normal text-muted-foreground"
                            label={'示例'}
                          />
                        ) : null}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">
                        {[p.customerName, p.community, p.platform].filter(Boolean).join(' · ') ||
                          '未填写客户与楼盘'}
                      </div>
                    </TableCell>
                    <TableCell className="w-28 max-w-none text-right tabular-nums">
                      {p.pointCount ? (
                        <span className="text-sm font-medium text-foreground tabular-nums">
                          {p.pointCount}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">未布点</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden w-40 max-w-none text-right sm:table-cell">
                      {amount ? (
                        <div>
                          <div className="text-sm font-semibold text-foreground tabular-nums">
                            {yuan(amount.value)}
                          </div>
                          <div className="text-xs text-muted-foreground">{amount.caption}</div>
                        </div>
                      ) : (
                        <span className="text-sm text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden w-28 max-w-none pr-6 text-right text-xs text-muted-foreground tabular-nums md:table-cell">
                      {fmtDate(p.updatedAt)}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* 分页：页码走 URL，切页签/改搜索词都会回到第 1 页（#210 A） */}
      {totalPages > 1 ? (
        <nav className="flex items-center justify-center gap-2 pt-1" aria-label="项目分页">
          {page > 1 ? (
            <Button
              variant="secondary"
              size="sm"
              href={href({ page: String(page - 1) })}
              icon={<ChevronLeft />}
              label="上一页"
            />
          ) : null}
          <span className="px-2 text-sm text-muted-foreground tabular-nums">
            {page} / {totalPages}
          </span>
          {page < totalPages ? (
            <Button
              variant="secondary"
              size="sm"
              href={href({ page: String(page + 1) })}
              icon={<ChevronRight />}
              label="下一页"
            />
          ) : null}
        </nav>
      ) : null}
    </section>
  )
}
