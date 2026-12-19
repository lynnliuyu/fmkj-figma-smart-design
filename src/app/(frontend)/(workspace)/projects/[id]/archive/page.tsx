import Link from 'next/link'
import { ArrowUpRight, BookOpen } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { WORKBENCH_PAGE_CLASS, WORKBENCH_SECTION_HEADING_CLASS } from '@/components/page-header'
import { relId } from '@/lib/access'
import { getCompanyInfo } from '@/lib/cached-data'
import { fmtLongDate } from '@/lib/contracts'
import { FINAL_QUOTE_SOURCE_LABEL, resolveFinalQuote } from '@/lib/deliverables'
import { categoryOfType, deviceTypeOf } from '@/lib/device-types'
import { miniAppCodeForCompany } from '@/lib/mini-app-code'
import { normalizeScene, planAreaOf, sceneAreas, scenePoints, sceneSheets } from '@/lib/point-scene'
import { inferScopeFromTitle } from '@/lib/point-scopes'
import { parseShareConfig, presentShareConfig } from '@/lib/project-access'
import { projectDisplayName, quoteShortTitle } from '@/lib/project-name'
import { yuan } from '@/lib/quotes'
import { nightScenePhotoForScene } from '@/lib/scene-night-photos'
import { loadAfterSales } from '@/lib/services/after-sales-service'
import { socialCaseTitle, socialSheetTitle } from '@/lib/social-poster'
import { DECK_THEMES, isDeckTheme } from '@/plugins/proposal/deck/themes'
import { buildTemplateGallery, getTemplatePreviewDocs } from '@/plugins/proposal/preview'
import { loadProposalTemplates } from '@/plugins/proposal/registry'
import {
  DEFAULT_PROPOSAL_TEMPLATE,
  ownerTemplates,
  resolveProposalTemplate,
} from '@/plugins/proposal/templates'
import { getPluginFlags } from '@/plugins/state'
import { cn } from '@/lib/utils'

import { getProject, getProjectDeals } from '../project-data'
import { AfterSalesSummary } from './after-sales-summary'
import { ArchiveButton } from './archive-button'
import { CopyClientLinkButton } from './copy-client-link'
import { DeliveryPackage, type DeliveryDoc } from './delivery-package'
import { ProposalStage, type ProposalStageStyle } from './proposal-stage'
import { ShareSettings } from './share-settings'
import { SocialPosterDialog, type SocialPosterData } from './social-poster-dialog'
import { ArchiveTemplatePicker } from './template-picker-field'

/** 归档：核对资料 → 确认定稿（一份报价、一份方案）→ 打包交付资料 → 归档（项目转为只读）。 */
export default async function ProjectArchivePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [{ user, payload, project, archived, role, readOnly }, { quotes, contract }] =
    await Promise.all([getProject(id), getProjectDeals(id)])

  // 分享配置只有 CMS 管理员有字段读权限：必须系统身份读取，避免成员打开时误判无链接而重置业主链接
  const shareDoc = await payload
    .findByID({
      collection: 'projects',
      id: project.id,
      depth: 0,
      overrideAccess: true,
      select: { shareConfig: true } as never,
    })
    .catch(() => null)
  const rawShare = (shareDoc as { shareConfig?: unknown } | null)?.shareConfig
  const shareConfig = parseShareConfig(rawShare)
  if (!rawShare || typeof (rawShare as { token?: unknown })?.token !== 'string') {
    await payload
      .update({
        collection: 'projects',
        id: project.id,
        data: { shareConfig } as never,
        overrideAccess: true,
        depth: 0,
      })
      .catch(() => null)
  }

  const ownerId = relId(project.owner) || user.id
  const [flags, templates, company, fullSceneDoc, previewDocs] = await Promise.all([
    getPluginFlags(ownerId),
    loadProposalTemplates(user),
    getCompanyInfo(ownerId),
    payload
      .findByID({
        collection: 'projects',
        id: project.id,
        depth: 0,
        overrideAccess: true,
        select: { pointMap: true },
      })
      .catch(() => null),
    getTemplatePreviewDocs().catch(() => null),
  ])

  const pid = String(project.id)
  const points = project.pointCount ?? 0
  const final = resolveFinalQuote(quotes, {
    contractQuoteId: relId(contract?.quote),
    finalQuoteId: relId(project.finalQuote),
  })
  const finalQuote = final.quote
  const afterSales = flags['after-sales'] ? await loadAfterSales(user, pid).catch(() => null) : null

  // 组装「小红书 / 朋友圈 3:4 案例晒单海报」脱敏数据（不暴露业主姓名与电话）
  const normalized = normalizeScene(fullSceneDoc?.pointMap as never)
  const allSheets = sceneSheets(normalized.elements, normalized.files).filter((s) => s.url)
  const allAreas = sceneAreas(normalized.elements, allSheets)
  const allPoints = scenePoints(normalized.elements, allSheets, allAreas)
  const typeCounter = new Map<string, number>()
  for (const pt of allPoints) {
    typeCounter.set(pt.deviceType, (typeCounter.get(pt.deviceType) ?? 0) + 1)
  }
  const hasLighting = allPoints.some((p) => categoryOfType(p.deviceType)?.slug === 'lighting')
  const sceneIdeas = [
    ...(hasLighting
      ? [
          {
            name: '观影模式',
            title: '灯光退场，电影开场。',
            description: '观影场景 · 从客厅灯光开始讨论',
          },
        ]
      : []),
    ...(allPoints.some((p) => p.deviceType === 'curtain-track')
      ? [
          {
            name: '睡眠模式',
            title: '把一天，留在灯光之外。',
            description: '睡眠场景 · 窗帘与休息习惯一起确认',
          },
        ]
      : []),
    ...(hasLighting && allPoints.some((p) => p.deviceType === 'motion-sensor')
      ? [
          {
            name: '起夜模式',
            title: '夜里起身，脚下有光。',
            description: '夜间引导 · 感应与低亮度照明意向',
          },
        ]
      : []),
  ]
  const posterData: SocialPosterData = {
    title: socialCaseTitle(project.community, [project.customerName, project.customerPhone]),
    platform: project.platform || '全屋智能',
    pointCount: allPoints.length || points,
    roomCount: new Set(allPoints.map((p) => p.areaId).filter(Boolean)).size || allAreas.length,
    floorCount: allSheets.length,
    totalAmount: finalQuote?.total ?? project.budget ?? null,
    budgetLabel: finalQuote ? '本次方案报价参考' : '项目预算参考',
    companyName: company.name,
    qrCodeUrl: company.qrCode?.url ?? '/brand/wechat-contact-qr.jpg',
    miniAppCodeUrl: miniAppCodeForCompany(company.name),
    sheets: allSheets.map((sheet, index) => ({
      name: socialSheetTitle(sheet.name, index),
      url: sheet.url!,
      points: allPoints
        .filter((p) => p.sheetId === sheet.id && p.rx !== null && p.ry !== null)
        .map(({ id: ptId, deviceType, code, rx, ry, angle }) => ({
          id: ptId,
          deviceType,
          code,
          rx,
          ry,
          angle,
        })),
      areas: allAreas.filter((a) => a.sheetId === sheet.id).map((a) => planAreaOf(a, sheet)),
    })),
    topTypes: [...typeCounter.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([type, count]) => ({ type, name: deviceTypeOf(type)?.name ?? '设备', count })),
    scenePhotos: sceneIdeas.flatMap((idea) => {
      const photo = nightScenePhotoForScene(idea.name)
      return photo
        ? [
            {
              key: photo.key,
              title: idea.title,
              description: idea.description,
              url: photo.url,
              alt: photo.alt,
            },
          ]
        : []
    }),
  }

  const payments = contract?.payments ?? []
  const received = payments.filter((p) => p.received).length
  const deckTemplates = ownerTemplates(templates)
  const tpl =
    resolveProposalTemplate(project.proposalTemplate, deckTemplates) ??
    resolveProposalTemplate(DEFAULT_PROPOSAL_TEMPLATE, deckTemplates) ??
    deckTemplates[0] ??
    null
  const construction = templates.find((t) => t.framework === 'construction') ?? null

  const ready =
    points > 0 &&
    Boolean(
      finalQuote &&
      (final.source === 'contract' ||
        final.source === 'chosen' ||
        finalQuote.status === 'accepted'),
    ) &&
    contract?.status === 'signed' &&
    payments.length > 0 &&
    received === payments.length

  const proposalQuery = (template: string, embed?: boolean) =>
    `/print/projects/${pid}/proposal?${new URLSearchParams({
      template,
      ...(embed ? { embed: '1' } : {}),
      ...(finalQuote
        ? { quoteId: String(finalQuote.id), scope: inferScopeFromTitle(finalQuote.title) }
        : {}),
    }).toString()}`

  const docs: DeliveryDoc[] = [
    {
      key: 'plans',
      title: '点位图',
      note: points ? `${points} 个点位` : '未布置点位',
      url: points ? `/print/projects/${pid}/plans` : null,
      defaultOn: true,
    },
    {
      key: 'checklist',
      title: '点位交底清单',
      note: points ? '' : '未布置点位',
      url: points ? `/print/projects/${pid}/checklist` : null,
      defaultOn: true,
    },
    {
      key: 'quote',
      title: '定稿报价单',
      note: finalQuote ? yuan(finalQuote.total) : '未生成报价',
      url: finalQuote ? `/print/quotes/${finalQuote.id}` : null,
      defaultOn: true,
    },
    ...(flags.proposal
      ? [
          {
            key: 'proposal' as const,
            title: tpl ? `方案（${tpl.label}）` : '方案',
            note: points ? '' : '未布置点位',
            url: points && tpl ? proposalQuery(tpl.value) : null,
            defaultOn: true,
          },
        ]
      : []),
    {
      key: 'contract',
      title: '合同',
      note: contract ? contract.number : '未生成合同',
      url: contract ? `/print/contracts/${contract.id}` : null,
      defaultOn: true,
    },
    ...(flags.proposal && construction
      ? [
          {
            key: 'construction' as const,
            title: '施工交底',
            note: points ? '' : '未布置点位',
            url: points ? `/print/projects/${pid}/proposal?template=${construction.value}` : null,
            defaultOn: false,
          },
        ]
      : []),
    {
      key: 'cad-dxf',
      kind: 'dxf',
      title: '施工 CAD 图纸（.dxf）',
      note: points ? '8 图层 UTF-8 · 仅 ZIP 附带' : '未布置点位',
      url: points ? `/api/projects/${pid}/cad-dxf` : null,
      previewUrl: points ? `/capabilities/cad?project=${encodeURIComponent(pid)}` : null,
      defaultOn: false,
    },
    ...(flags['after-sales']
      ? [
          {
            key: 'after-sales' as const,
            title: '售后维保卡',
            note: afterSales?.warranty.end
              ? `质保至 ${afterSales.warranty.end}`
              : '质保权益、设备台账与报修方式',
            url: `/print/projects/${pid}/after-sales`,
            defaultOn: false,
          },
        ]
      : []),
  ]

  const gallery = flags.proposal
    ? buildTemplateGallery(deckTemplates, previewDocs, { insights: flags['room-insights'] })
    : null
  const previewLinks = Object.fromEntries(
    deckTemplates.map((t) => [t.value, proposalQuery(t.value, true)]),
  )

  const displayName = projectDisplayName(project.name)
  const stageStyles: ProposalStageStyle[] = flags.proposal
    ? deckTemplates.map((t) => {
        const themeObj = DECK_THEMES[isDeckTheme(t.theme) ? t.theme : 'qixu']
        return {
          value: t.value,
          label: t.label,
          swatch: t.accent || themeObj.style.colors.accent,
          embedUrl: proposalQuery(t.value, true),
          fullUrl: proposalQuery(t.value),
        }
      })
    : []
  const primaryProposalHref = flags.proposal && tpl && points > 0 ? proposalQuery(tpl.value) : null
  const constructionFullUrl =
    flags.proposal && construction && points > 0
      ? `/print/projects/${pid}/proposal?template=${encodeURIComponent(construction.value)}`
      : null
  const constructionEmbedUrl = constructionFullUrl ? `${constructionFullUrl}&embed=1` : null

  const presentedShare = presentShareConfig(shareConfig)
  const shareExpired =
    Boolean(presentedShare.expiresAt) && Date.parse(presentedShare.expiresAt as string) < Date.now()
  const metaLine = archived
    ? `${displayName} · 已于 ${fmtLongDate(project.archivedAt)} 归档（只读）`
    : [displayName, points > 0 ? `${points} 个点位` : '待布点', tpl?.label]
        .filter(Boolean)
        .join(' · ')

  return (
    <div data-slot="archive-page-root" className={cn(WORKBENCH_PAGE_CLASS, 'pb-24')}>
      {/* 1. 单行极简页头 */}
      <header
        data-slot="archive-minimal-header"
        className="flex flex-wrap items-center justify-between gap-4 pt-1"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className={WORKBENCH_SECTION_HEADING_CLASS}>方案与交付</h1>
            {archived ? <Badge variant="neutral" label="已归档" /> : null}
          </div>
          <p className="truncate text-sm text-muted-foreground tabular-nums">{metaLine}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {primaryProposalHref ? (
            <Button
              variant="primary"
              size="sm"
              href={primaryProposalHref}
              icon={<BookOpen className="size-3.5" />}
              label="预览完整方案书"
            />
          ) : null}
          {shareConfig.enabled ? (
            <CopyClientLinkButton token={shareConfig.token} label="分享给业主" />
          ) : null}
          {points > 0 ? <SocialPosterDialog data={posterData} label="案例海报" /> : null}
        </div>
      </header>

      {/* 2. 首屏核心：方案画册实时预览主舞台 */}
      {flags.proposal ? (
        <ProposalStage
          projectId={pid}
          projectName={displayName}
          hasPoints={points > 0}
          editable={!readOnly}
          activeTemplate={tpl?.value ?? null}
          styles={stageStyles}
          constructionEmbedUrl={constructionEmbedUrl}
          constructionFullUrl={constructionFullUrl}
          allTemplatesPicker={
            gallery && deckTemplates.length ? (
              <ArchiveTemplatePicker
                projectId={pid}
                templates={gallery.items}
                thumbs={gallery.thumbs}
                value={tpl?.value ?? null}
                previewLinks={previewLinks}
                editable={!readOnly}
                compact
              />
            ) : undefined
          }
        />
      ) : null}

      {/* 3. 下方双栏极简工作区：左栏交付文件打包导出 + 右栏业主分享与项目归档 */}
      <section
        aria-label="交付文件与分享归档"
        data-slot="archive-dual-workspace"
        className="grid items-start gap-6 lg:grid-cols-2"
      >
        <DeliveryPackage
          projectId={pid}
          projectName={displayName}
          editable={!readOnly}
          docs={docs}
          quotes={quotes.map((q) => ({
            value: String(q.id),
            label: `${quoteShortTitle(q.title, project.name)} · ${yuan(q.total)}`,
          }))}
          finalQuote={{
            id: finalQuote ? String(finalQuote.id) : null,
            sourceLabel: final.source ? FINAL_QUOTE_SOURCE_LABEL[final.source] : null,
            locked: final.source === 'contract',
          }}
          proposalPicker={
            gallery && deckTemplates.length ? (
              <ArchiveTemplatePicker
                projectId={pid}
                templates={gallery.items}
                thumbs={gallery.thumbs}
                value={tpl?.value ?? null}
                previewLinks={previewLinks}
                editable={!readOnly}
              />
            ) : undefined
          }
          cover={{
            company: company.name,
            customer: project.customerName ?? '',
            address: [project.community, project.address].filter(Boolean).join(' '),
            date: new Date().toLocaleDateString('zh-CN', {
              timeZone: 'Asia/Shanghai',
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            }),
          }}
        />

        <div
          data-slot="archive-share-and-lifecycle"
          className="flex min-w-0 flex-col divide-y divide-border/70 overflow-hidden rounded-2xl bg-card text-card-foreground shadow-2xs ring-1 ring-border/80"
        >
          {/* 业主免登录分享与安全设置（默认收起密码/有效期，保持极简） */}
          <div className="px-6 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="text-sm font-medium tracking-[-0.01em] text-foreground">
                  业主分享与安全
                </h2>
                {shareConfig.enabled ? (
                  <Badge
                    variant={shareExpired ? 'warning' : 'success'}
                    label={
                      shareExpired
                        ? '已过期'
                        : presentedShare.hasPassword
                          ? '已开启 · 密码锁'
                          : '已开启'
                    }
                  />
                ) : (
                  <Badge variant="neutral" label="未开启" />
                )}
              </div>
              {shareConfig.enabled ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  <Link
                    href={`/share/${encodeURIComponent(shareConfig.token)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition-colors outline-none hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
                  >
                    <span>业主页</span>
                    <ArrowUpRight className="size-3.5" />
                  </Link>
                  <CopyClientLinkButton token={shareConfig.token} label="复制链接" />
                </div>
              ) : null}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              业主免登录即可沉浸式浏览 3D 空间、对比方案报价并勾选暂缓项与签名确认意向。
            </p>
            {role === 'owner' ? (
              <ShareSettings projectId={pid} config={presentedShare} embedded />
            ) : null}
          </div>

          {/* 售后维保摘要（自然融为一体，不另起喧宾夺主大盒） */}
          {afterSales ? <AfterSalesSummary projectId={pid} data={afterSales} embedded /> : null}

          {/* 项目归档 / 恢复 */}
          {role !== 'read' ? (
            <div
              data-slot="archive-lifecycle-row"
              className="flex flex-col items-start gap-3 bg-subtle/30 px-6 py-4"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  {archived ? '恢复为进行中项目' : ready ? '资料已齐备，可归档' : '项目归档'}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {archived
                    ? '恢复后可继续编辑点位、报价和合同'
                    : '归档后转为只读，仍可随时预览与导出交付资料'}
                </p>
              </div>
              <ArchiveButton projectId={pid} archived={archived} primary={ready} />
            </div>
          ) : null}
        </div>
      </section>
    </div>
  )
}
