'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  ArrowUpDown,
  Check,
  Download,
  FileSpreadsheet,
  Loader2,
  Printer,
} from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Dialog } from '@astryxdesign/core/Dialog'
import { Switch } from '@astryxdesign/core/Switch'
import { useToast } from '@astryxdesign/core/Toast'
import { ProductBuyLinks } from '@/components/product-buy-links'
import {
  buildPlanSvg,
  buildQuoteCsv,
  getCatalogCandidates,
  LIGHTING_MODE_OPTIONS,
  PLANNER_ECOSYSTEM_OPTIONS,
  PLANNER_MODULE_COLORS,
  type PlannerCatalogItem,
  type PlannerModuleKey,
  type PlannerModules,
  type PlannerPoint,
  type PlannerQuoteLine,
} from '@/lib/owner-planner'
import type { ProjectPlannerState } from '@/lib/owner-planner-server'
import { cn } from '@/lib/utils'

import { OwnerPlannerCanvas } from './owner-planner-canvas'
import { PlannerItemThumb, SwapProductDialog } from './owner-planner-dialogs'

function formatYuan(n: number): string {
  return `¥${Math.round(n).toLocaleString('zh-CN')}`
}

function downloadText(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * 真实项目 DB 持久化 5 步规划工作面板（Issue #790）：
 * - 每次切换「无主灯 ↔ 有主灯」、监控、Wi-Fi、窗帘、门锁、传感或「更换商品」，
 *   均通过 `PATCH /api/express/planner/[projectId]` 真实写回 Postgres（`projects` + `quotes`）；
 * - 刷新 F5、导出 CSV/SVG、方案书、小程序 `/mp/v1/` 与 `#787` 安装发单页读到 100% 同一份数据库记录。
 */
export function ExpressPlannerPanel({
  initialState,
  initialCatalog,
}: {
  initialState: ProjectPlannerState
  initialCatalog: PlannerCatalogItem[]
}) {
  const showToast = useToast()
  const [state, setState] = useState<ProjectPlannerState>(initialState)
  const [catalog, setCatalog] = useState<PlannerCatalogItem[]>(initialCatalog)
  const [activeLayer, setActiveLayer] = useState<PlannerModuleKey | 'all'>('all')
  const [selectedPoint, setSelectedPoint] = useState<PlannerPoint | null>(null)
  const [swapLine, setSwapLine] = useState<PlannerQuoteLine | null>(null)
  const [confirmOverwriteReq, setConfirmOverwriteReq] = useState<{
    payload: { modules?: PlannerModules; swap?: { deviceType: string; productId: string } }
    successMsg: string
    message: string
  } | null>(null)
  const [saving, setSaving] = useState(false)

  const quote = state.quote
  const visiblePoints = useMemo(
    () =>
      activeLayer === 'all'
        ? state.points
        : state.points.filter((p) => p.moduleKey === activeLayer),
    [activeLayer, state.points],
  )
  const presentModules = useMemo(
    () =>
      (Object.keys(quote.countsByModule) as PlannerModuleKey[]).filter(
        (k) => quote.countsByModule[k] > 0,
      ),
    [quote.countsByModule],
  )
  const swapCandidates = useMemo(
    () =>
      swapLine ? getCatalogCandidates(swapLine.deviceType, catalog, state.modules.ecosystem) : [],
    [swapLine, catalog, state.modules.ecosystem],
  )

  async function persistPatch(
    payload: {
      modules?: PlannerModules
      swap?: { deviceType: string; productId: string }
      confirmOverwrite?: boolean
    },
    successMsg: string,
  ) {
    setSaving(true)
    try {
      const res = await fetch(`/api/express/planner/${encodeURIComponent(state.projectId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        code?: string
        error?: string
        state?: ProjectPlannerState
        catalog?: PlannerCatalogItem[]
      } | null
      if (
        res.status === 409 &&
        json?.code === 'CONFIRM_OVERWRITE_POINTS' &&
        !payload.confirmOverwrite
      ) {
        setConfirmOverwriteReq({
          payload: { modules: payload.modules, swap: payload.swap },
          successMsg,
          message:
            json.error ||
            '当前图纸包含手工或 AI 点位，切换方案将重新布设这些点位，请确认是否覆盖。',
        })
        return
      }
      if (!res.ok || !json?.ok || !json.state) {
        showToast({ body: json?.error || '保存到数据库失败，请稍后重试', type: 'error' })
        return
      }
      setState(json.state)
      if (json.catalog) setCatalog(json.catalog)
      showToast({ body: successMsg })
    } catch {
      showToast({ body: '网络异常，未能保存到数据库', type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      data-slot="real-db-planner-panel"
      className="space-y-5"
      aria-label="真实项目模块化方案与实时报价"
    >
      {/* 方案设计切换（写回 Postgres projects + quotes） */}
      <Card
        padding={0}
        className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              模块化方案设计（实时写库同步至点位图与报价单）
            </h2>
            <Badge
              variant={state.quoteId ? 'success' : 'neutral'}
              label={state.quoteId ? '已同步云端报价单' : '待保存报价单'}
            />
          </div>
          {saving ? (
            <span className="inline-flex items-center gap-1 text-xs text-primary">
              <Loader2 className="size-3.5 animate-spin" />
              正在保存至数据库…
            </span>
          ) : (
            <span className="text-[11px] text-muted-foreground">
              修改自动落库 · 刷新与小程序同步生效
            </span>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {LIGHTING_MODE_OPTIONS.map((opt) => {
            const active = state.modules.lightingMode === opt.key
            return (
              <button
                key={opt.key}
                type="button"
                disabled={saving}
                aria-pressed={active}
                data-slot={`db-lighting-mode-${opt.key}`}
                onClick={() =>
                  void persistPatch(
                    { modules: { ...state.modules, lightingMode: opt.key } },
                    `已切换并保存为「${opt.label}」，点位图与报价已同步`,
                  )
                }
                className={cn(
                  'rounded-xl px-4 py-3 text-left transition-colors disabled:opacity-60',
                  active
                    ? 'bg-primary/8 ring-2 ring-primary'
                    : 'bg-muted/25 ring-1 ring-border/80 hover:bg-muted/45',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-foreground">{opt.label}</span>
                  {active ? <Check className="size-4 text-primary" /> : null}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">{opt.subtitle}</p>
              </button>
            )
          })}
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { key: 'securityCamera' as const, label: '安防监控' },
            { key: 'wholeHomeWifi' as const, label: '全屋 Wi-Fi' },
            { key: 'electricCurtain' as const, label: '电动窗帘' },
            { key: 'smartLock' as const, label: '智能门锁' },
            { key: 'sensors' as const, label: '传感安防' },
          ].map((item) => (
            <div
              key={item.key}
              data-slot={`db-module-toggle-${item.key}`}
              className="flex items-center justify-between gap-2 rounded-xl bg-muted/25 px-3 py-2 ring-1 ring-border/75"
            >
              <span className="text-xs font-medium text-foreground">{item.label}</span>
              <Switch
                id={`db-switch-${item.key}`}
                label={item.label}
                isLabelHidden
                isDisabled={saving}
                value={state.modules[item.key]}
                onChange={(checked: boolean) =>
                  void persistPatch(
                    { modules: { ...state.modules, [item.key]: checked } },
                    `已${checked ? '开启' : '关闭'}「${item.label}」并同步写回数据库`,
                  )
                }
              />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">智能生态：</span>
          {PLANNER_ECOSYSTEM_OPTIONS.map((eco) => {
            const active = state.modules.ecosystem === eco.key
            return (
              <button
                key={eco.key}
                type="button"
                disabled={saving}
                aria-pressed={active}
                onClick={() =>
                  void persistPatch(
                    { modules: { ...state.modules, ecosystem: eco.key } },
                    `已切换生态为「${eco.label}」并保存`,
                  )
                }
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'bg-foreground text-background'
                    : 'bg-muted/40 text-muted-foreground ring-1 ring-border/70 hover:text-foreground',
                )}
              >
                {eco.label}
              </button>
            )
          })}
        </div>
      </Card>

      {/* 双栏真实 2D 点位图 + 真实数据库报价与换品 */}
      <div className="grid items-start gap-5 xl:grid-cols-12">
        {state.hasRealRooms ? (
          <OwnerPlannerCanvas
            lightingLabel={quote.lightingLabel}
            rooms={state.rooms}
            canvasWidth={state.sheetWidth}
            canvasHeight={state.sheetHeight}
            points={state.points}
            visiblePoints={visiblePoints}
            presentModules={presentModules}
            countsByModule={quote.countsByModule}
            activeLayer={activeLayer}
            onSelectLayer={setActiveLayer}
            selectedPoint={selectedPoint}
            onSelectPoint={setSelectedPoint}
            previewUrl={null}
            twin3dCost={0}
          />
        ) : null}

        <Card
          padding={0}
          className={cn(
            'overflow-hidden rounded-2xl border border-border bg-card shadow-2xs',
            state.hasRealRooms ? 'xl:col-span-6' : 'xl:col-span-12',
          )}
        >
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/70 px-5 py-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-foreground">
                真实云端报价明细（{quote.lightingLabel} · {quote.ecosystemLabel}）
              </h3>
              <p className="text-xs text-muted-foreground tabular-nums">
                {quote.lines.length} 类 · 共 {quote.totalDevices} 件
                {quote.pendingLineCount > 0 ? ` · ${quote.pendingLineCount} 项待选型` : ''}
              </p>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-[11px] text-muted-foreground">数据库实时总价</p>
              <p
                data-slot="db-planner-quote-total"
                className="text-2xl font-semibold tracking-tight text-foreground tabular-nums"
              >
                {state.quoteTotal > 0 ? formatYuan(state.quoteTotal) : '待选型'}
              </p>
            </div>
          </div>

          {quote.lines.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              当前项目尚未布设有效点位，请先在点位图完成区域识别或点击上方切换方案生成。
            </div>
          ) : (
            <ul className="divide-y divide-border/70">
              {quote.lines.map((line) => (
                <li
                  key={line.lineKey}
                  data-slot="db-planner-quote-row"
                  className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <PlannerItemThumb
                      imageUrl={line.imageUrl}
                      alt={line.productName}
                      moduleKey={line.moduleKey}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: PLANNER_MODULE_COLORS[line.moduleKey] }}
                        />
                        <span className="truncate text-sm font-medium text-foreground">
                          {line.productName}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {line.deviceLabel} · {line.roomSummary} · {line.quantity} {line.unit}
                        {line.unitPriceYuan !== null
                          ? ` × ${formatYuan(line.unitPriceYuan)}`
                          : ' · 待选型'}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={saving}
                          data-slot={`db-swap-product-${line.deviceType}`}
                          onClick={() => setSwapLine(line)}
                          className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-foreground ring-1 ring-border/70 transition-colors hover:bg-muted disabled:opacity-50"
                        >
                          <ArrowUpDown className="size-3" />
                          <span>{line.pricePending ? '选择在售商品' : '更换商品'}</span>
                        </button>
                        {line.productId ? (
                          <ProductBuyLinks
                            productId={line.productId}
                            productName={line.productName}
                            hasJd={line.hasJdLink}
                            hasTaobaoUrl={line.hasTaobaoUrl}
                            hasTaobaoTpwd={line.hasTaobaoTpwd}
                            size="xs"
                            printHidden
                          />
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center justify-between gap-2 sm:flex-col sm:items-end sm:justify-center sm:gap-0.5 sm:text-right">
                    {line.subtotalYuan !== null ? (
                      <p className="text-sm font-semibold text-foreground tabular-nums">
                        {formatYuan(line.subtotalYuan)}
                      </p>
                    ) : (
                      <Badge variant="warning" label="待选型" />
                    )}
                    {line.sku && line.sku !== '待选型' ? (
                      <p className="font-mono text-[10px] text-muted-foreground">{line.sku}</p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-muted/20 px-5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={<FileSpreadsheet className="size-3.5" />}
                onClick={() => {
                  downloadText(
                    buildQuoteCsv(quote, state.projectName),
                    `${state.projectName}-报价单.csv`,
                    'text/csv;charset=utf-8',
                  )
                  showToast({ body: '已导出真实报价单 CSV' })
                }}
                label="导出报价单 CSV"
              />
              {state.hasRealRooms ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  icon={<Download className="size-3.5" />}
                  onClick={() => {
                    downloadText(
                      buildPlanSvg(
                        state.rooms,
                        state.points,
                        state.projectName,
                        state.sheetWidth,
                        state.sheetHeight,
                      ),
                      `${state.projectName}-2D点位图.svg`,
                      'image/svg+xml;charset=utf-8',
                    )
                    showToast({ body: '已导出 2D 点位图 SVG' })
                  }}
                  label="导出 2D 点位图"
                />
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                icon={<Printer className="size-3.5" />}
                onClick={() => window.print()}
                label="打印"
              />
            </div>
            <Link
              href={`/projects/${encodeURIComponent(state.projectId)}/proposal`}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <span>查看完整方案书</span>
              <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </Card>
      </div>

      {swapLine ? (
        <SwapProductDialog
          swapLine={swapLine}
          candidates={swapCandidates}
          onClose={() => setSwapLine(null)}
          onSelect={(cand) => {
            const deviceType = swapLine.deviceType
            setSwapLine(null)
            void persistPatch(
              { swap: { deviceType, productId: cand.id } },
              `已更换并保存为「${cand.name}」，数据库报价已同步`,
            )
          }}
        />
      ) : null}

      {confirmOverwriteReq ? (
        <Dialog
          isOpen
          onOpenChange={(open) => {
            if (!open && !saving) setConfirmOverwriteReq(null)
          }}
          aria-label="确认覆盖现有手工或 AI 点位"
          width="min(92vw, 440px)"
          padding={0}
        >
          <div
            data-slot="confirm-overwrite-points-dialog"
            className="space-y-4 bg-card p-5 text-card-foreground"
          >
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-foreground">确认覆盖现有图纸点位</h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {confirmOverwriteReq.message}
              </p>
              <p className="text-[11px] text-muted-foreground">
                确认后将按当前模块化规则重新生成标准点位图标，并同步更新草稿报价单中的规划设备行（手工报价行与备注予以保留）。
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                isDisabled={saving}
                label="取消"
                onClick={() => setConfirmOverwriteReq(null)}
              />
              <Button
                type="button"
                variant="primary"
                size="sm"
                isDisabled={saving}
                label="确认覆盖"
                onClick={() => {
                  const req = confirmOverwriteReq
                  setConfirmOverwriteReq(null)
                  void persistPatch({ ...req.payload, confirmOverwrite: true }, req.successMsg)
                }}
              />
            </div>
          </div>
        </Dialog>
      ) : null}
    </section>
  )
}
