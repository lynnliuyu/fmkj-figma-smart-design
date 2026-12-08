'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  ArrowRight,
  Box,
  FileSpreadsheet,
  Map as MapIcon,
  Sparkles,
  X,
} from 'lucide-react'

import {
  REFERENCE_RESIDENCE_META,
  REFERENCE_RESIDENCE_PLAN_ID,
  REFERENCE_RESIDENCE_QUOTE_ITEMS,
  computeReferenceQuoteTotal,
  formatCny,
} from '@/components/home-stage/stage-data'
import { Twin3dIframeHost, type Twin3dIframeHandle } from '@/components/twin-3d/Twin3dIframeHost'
import type {
  EeveePointPayload,
  EeveeProjectTwinPayload,
  Twin3dOutboundPointSelected,
} from '@/lib/twin3d-payload'

type DemoViewTab = '3d' | '2d' | 'quote'
type QuoteMode = 'owner' | 'integrator'

interface DemoQuoteRow {
  key: string
  categoryName: string
  productName: string
  spec?: string
  qty: number
  unit: string
  unitPrice: number | null
  pointIds: string[]
  roomId?: string
}

function buildRowsFromLivePayload(points: EeveePointPayload[] | undefined): DemoQuoteRow[] {
  if (!points?.length) return []
  const map = new Map<string, DemoQuoteRow>()
  for (const pt of points) {
    const productName = pt.productName?.trim() || pt.categoryName?.trim() || '智能控制设备'
    const categoryName = pt.categoryName?.trim() || '全屋智控'
    const key = `${categoryName}::${productName}`
    const qty = typeof pt.quoteQty === 'number' && pt.quoteQty > 0 ? pt.quoteQty : 1
    const existing = map.get(key)
    if (existing) {
      existing.qty += qty
      existing.pointIds.push(pt.id)
    } else {
      map.set(key, {
        key,
        categoryName,
        productName,
        qty,
        unit: '件',
        unitPrice: typeof pt.unitPrice === 'number' && pt.unitPrice > 0 ? pt.unitPrice : null,
        pointIds: [pt.id],
      })
    }
  }
  return Array.from(map.values())
}

function buildRowsFromReferenceResidence(): DemoQuoteRow[] {
  return REFERENCE_RESIDENCE_QUOTE_ITEMS.map((item) => ({
    key: item.id,
    categoryName: item.systemName,
    productName: item.productName,
    spec: item.spec,
    qty: item.qty,
    unit: item.unit,
    unitPrice: item.referenceUnitPrice,
    pointIds: [],
    roomId: item.primaryRoomId,
  }))
}

export interface DemoStudioClientProps {
  /** 仅当线上演示库配置了真实 3D 项目时非空；否则为 null，由 twin-3d 直接原生运行 reference_residence_110（10.7m×10.6m 改善三居） */
  livePayload: EeveeProjectTwinPayload | null
}

/**
 * 全屏公开示例 3D 空间工作台（/demo）：
 * - 当演示库无配置 3D 时，直接以 `plan=reference_residence_110` 原生运行 `twin-3d` 引擎内置的
 *   10.7m×10.6m 改善三居完整场景（完整 2D⇄3D、昼夜天气、水地暖透视、智能控制面板）；
 * - 顶栏「3D 空间」「2D 点位」「报价清单」与该 10.7m×10.6m 改善三居数据严格同步，点击报价行可联动聚焦对应房间。
 */
export function DemoStudioClient({ livePayload }: DemoStudioClientProps) {
  const hostRef = useRef<Twin3dIframeHandle>(null)
  const [activeTab, setActiveTab] = useState<DemoViewTab>('3d')
  const [quoteMode, setQuoteMode] = useState<QuoteMode>('owner')
  const [selectedPoint, setSelectedPoint] = useState<Twin3dOutboundPointSelected | null>(null)
  const [engineReady, setEngineReady] = useState(false)

  const isLiveDbProject = Boolean(livePayload)
  const displayTitle = livePayload?.projectName || REFERENCE_RESIDENCE_META.fullTitle
  const displaySubtitle =
    livePayload?.community ||
    `${REFERENCE_RESIDENCE_META.name} · ${REFERENCE_RESIDENCE_META.areaSqm.toFixed(1)} m² · 拖动 360° 旋转 · 昼夜天气与水地暖透视`

  const switchTab = useCallback((next: DemoViewTab) => {
    setActiveTab(next)
    if (next === '2d') {
      hostRef.current?.setViewMode('2d', true)
      hostRef.current?.setMepHighlight(true, { showEdges: true, showAnnotations: true })
    } else if (next === '3d') {
      hostRef.current?.setMepHighlight(false, { showEdges: false, showAnnotations: true })
      hostRef.current?.setViewMode('3d', true)
    }
  }, [])

  const handlePointSelected = useCallback((msg: Twin3dOutboundPointSelected) => {
    if (!msg.pointId) {
      setSelectedPoint(null)
      return
    }
    setSelectedPoint(msg)
  }, [])

  const handleOpenQuoteItem = useCallback(() => {
    setActiveTab('quote')
  }, [])

  const handleViewModeChanged = useCallback((vm: '2d' | '3d') => {
    setActiveTab((prev) => (prev === 'quote' ? prev : vm))
  }, [])

  const quoteRows = useMemo(
    () =>
      livePayload?.points?.length
        ? buildRowsFromLivePayload(livePayload.points)
        : buildRowsFromReferenceResidence(),
    [livePayload],
  )

  const referenceTotal = useMemo(() => {
    if (livePayload?.points?.length) {
      return quoteRows.reduce(
        (sum, row) => sum + (row.unitPrice !== null ? row.unitPrice * row.qty : 0),
        0,
      )
    }
    return computeReferenceQuoteTotal(REFERENCE_RESIDENCE_QUOTE_ITEMS)
  }, [livePayload, quoteRows])

  return (
    <div
      data-slot="demo-studio-page"
      data-source={isLiveDbProject ? 'live' : 'reference_residence_110'}
      data-ready={engineReady ? 'true' : 'false'}
      className="flex h-svh flex-col overflow-hidden bg-[#EFEBE2] text-[#1D1D1F]"
    >
      {/* 顶部建筑制图风操控栏 */}
      <header className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#1D1D1F]/16 bg-[#EFEBE2]/95 px-3 py-2.5 backdrop-blur-md sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 border border-[#1D1D1F]/18 px-2.5 py-1.5 text-xs font-medium text-[#1D1D1F] transition-colors hover:border-[#B8452A] hover:text-[#B8452A]"
          >
            <ArrowLeft className="size-3.5" />
            <span className="hidden sm:inline">返回首页</span>
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-block size-2 shrink-0 bg-[#B8452A]" aria-hidden="true" />
              <h1 className="truncate text-sm font-semibold tracking-tight text-[#1D1D1F]">
                {displayTitle}
              </h1>
            </div>
            <p className="hidden font-mono text-[10px] tracking-[0.1em] text-[#5C5850] sm:block">
              {displaySubtitle}
            </p>
          </div>
        </div>

        {/* 视图切换：3D 空间 / 2D 点位 / 报价清单 */}
        <div
          role="tablist"
          aria-label="示例项目视图切换"
          className="flex items-center border border-[#1D1D1F]/18 bg-[#F8F5EE] p-0.5 text-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === '3d'}
            onClick={() => switchTab('3d')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-medium transition-colors ${
              activeTab === '3d'
                ? 'bg-[#B8452A] text-[#FAF7F2]'
                : 'text-[#5C5850] hover:text-[#1D1D1F]'
            }`}
          >
            <Box className="size-3.5" />
            3D 空间
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === '2d'}
            onClick={() => switchTab('2d')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-medium transition-colors ${
              activeTab === '2d'
                ? 'bg-[#B8452A] text-[#FAF7F2]'
                : 'text-[#5C5850] hover:text-[#1D1D1F]'
            }`}
          >
            <MapIcon className="size-3.5" />
            2D 点位
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'quote'}
            onClick={() => switchTab('quote')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-medium transition-colors ${
              activeTab === 'quote'
                ? 'bg-[#B8452A] text-[#FAF7F2]'
                : 'text-[#5C5850] hover:text-[#1D1D1F]'
            }`}
          >
            <FileSpreadsheet className="size-3.5" />
            报价清单
          </button>
        </div>

        {/* 主转化按钮：用我的户型图做一套 */}
        <Link
          href="/express"
          className="inline-flex items-center gap-1.5 bg-[#B8452A] px-3.5 py-2 text-xs font-medium text-[#FAF7F2] transition-opacity hover:opacity-90"
        >
          <Sparkles className="size-3.5" />
          <span>用我的户型图做一套</span>
          <ArrowRight className="size-3.5" />
        </Link>
      </header>

      {/* 主体：全屏真实 Twin3dIframeHost（默认直接运行内置 10.7m×10.6m 改善三居） */}
      <main className="relative flex-1 overflow-hidden">
        <Twin3dIframeHost
          ref={hostRef}
          mode="share"
          plan={REFERENCE_RESIDENCE_PLAN_ID}
          interactive={!isLiveDbProject}
          payload={livePayload}
          shareTitle={displayTitle}
          initialViewMode="3d"
          className="h-full w-full rounded-none border-0 bg-[#0e0e11]"
          iframeClassName="h-full min-h-full lg:h-full"
          onReady={() => setEngineReady(true)}
          onPointSelected={handlePointSelected}
          onOpenQuoteItem={handleOpenQuoteItem}
          onViewModeChanged={handleViewModeChanged}
        />

        {/* 点击 3D/2D 中智能点位时展示的轻量配置卡 */}
        {selectedPoint && activeTab !== 'quote' && (
          <div className="absolute bottom-4 left-4 z-20 w-[calc(100vw-2rem)] max-w-xs border border-[#1D1D1F]/20 bg-[#EFEBE2]/95 p-4 shadow-xl backdrop-blur-md">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-mono text-[10px] tracking-[0.16em] text-[#B8452A] uppercase">
                  {selectedPoint.pointCode || 'SMART POINT'}
                  {selectedPoint.roomName ? ` · ${selectedPoint.roomName}` : ''}
                </p>
                <h2 className="mt-1 text-sm font-semibold text-[#1D1D1F]">
                  {selectedPoint.productName || selectedPoint.deviceLabel || '智能控制点位'}
                </h2>
                {selectedPoint.categoryName && (
                  <p className="mt-0.5 text-xs text-[#5C5850]">{selectedPoint.categoryName}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedPoint(null)}
                aria-label="关闭点位详情"
                className="border border-[#1D1D1F]/16 p-1 text-[#5C5850] hover:border-[#B8452A] hover:text-[#B8452A]"
              >
                <X className="size-3.5" />
              </button>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-[#1D1D1F]/12 pt-2.5 text-xs">
              <span className="font-mono text-[#B8452A]">
                {typeof selectedPoint.unitPrice === 'number' && selectedPoint.unitPrice > 0
                  ? `${formatCny(selectedPoint.unitPrice)} / 件`
                  : '示例配置'}
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('quote')}
                className="font-medium text-[#1D1D1F] underline underline-offset-4 hover:text-[#B8452A]"
              >
                查看报价清单 →
              </button>
            </div>
          </div>
        )}

        {/* 右侧报价清单抽屉（对齐 10.7m×10.6m 改善三居；点击条目可聚焦 3D 房间/点位） */}
        {activeTab === 'quote' && (
          <aside
            data-slot="demo-quote-drawer"
            aria-label="示例项目报价清单"
            className="absolute inset-y-3 right-3 z-20 flex w-[calc(100vw-1.5rem)] max-w-md flex-col border border-[#1D1D1F]/20 bg-[#EFEBE2]/96 shadow-2xl backdrop-blur-xl sm:inset-y-4 sm:right-4"
          >
            <div className="flex items-start justify-between border-b border-[#1D1D1F]/15 px-5 py-4">
              <div>
                <p className="font-mono text-[10px] tracking-[0.2em] text-[#B8452A] uppercase">
                  SPECIFICATION · {REFERENCE_RESIDENCE_META.name}
                </p>
                <h2 className="mt-1 text-base font-semibold text-[#1D1D1F]">
                  改善三居分系统报价清单（{REFERENCE_RESIDENCE_META.areaSqm.toFixed(1)} m²）
                </h2>
              </div>
              <button
                type="button"
                onClick={() => switchTab('3d')}
                aria-label="返回 3D 空间"
                className="border border-[#1D1D1F]/18 p-1.5 hover:border-[#B8452A] hover:text-[#B8452A]"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="border-b border-[#1D1D1F]/15 px-5 py-3">
              <div className="grid grid-cols-2 border border-[#1D1D1F]/18 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setQuoteMode('owner')}
                  className={`py-1.5 font-medium transition-colors ${
                    quoteMode === 'owner'
                      ? 'bg-[#B8452A] text-[#FAF7F2]'
                      : 'text-[#5C5850] hover:text-[#1D1D1F]'
                  }`}
                >
                  业主参考价
                </button>
                <button
                  type="button"
                  onClick={() => setQuoteMode('integrator')}
                  className={`py-1.5 font-medium transition-colors ${
                    quoteMode === 'integrator'
                      ? 'bg-[#1D1D1F] text-[#FAF7F2]'
                      : 'text-[#5C5850] hover:text-[#1D1D1F]'
                  }`}
                >
                  集成商留白报价
                </button>
              </div>
              <p className="mt-2 text-[11px] text-[#5C5850]">
                点击任意设备行，可在左侧真 3D 空间实时聚焦定位该房间或点位。
              </p>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-3">
              <ul className="divide-y divide-[#1D1D1F]/12">
                {quoteRows.map((row) => {
                  const subtotal = row.unitPrice !== null ? row.unitPrice * row.qty : null
                  return (
                    <li key={row.key}>
                      <button
                        type="button"
                        onClick={() => {
                          if (row.pointIds.length > 0) {
                            hostRef.current?.highlightPoints(row.pointIds, true)
                          } else if (row.roomId) {
                            hostRef.current?.focusRoom(row.roomId)
                          }
                        }}
                        className="flex w-full items-start justify-between gap-3 py-2.5 text-left text-xs transition-colors hover:text-[#B8452A]"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium">{row.productName}</div>
                          <div className="mt-0.5 text-[11px] text-[#5C5850]">
                            {row.categoryName}
                            {row.spec ? ` · ${row.spec}` : ''}
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono">
                          <div>
                            ×{row.qty} {row.unit}
                          </div>
                          <div className="mt-0.5 text-[11px] font-semibold text-[#B8452A]">
                            {quoteMode === 'owner'
                              ? subtotal !== null
                                ? formatCny(subtotal)
                                : '参考选型'
                              : '待定价'}
                          </div>
                        </div>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>

            <div className="border-t border-[#1D1D1F]/15 px-5 py-4">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-[#5C5850]">
                  {quoteMode === 'owner' ? '参考预算合计' : '集成商留白单状态'}
                </span>
                <span className="font-mono text-lg font-semibold text-[#B8452A]">
                  {quoteMode === 'owner' ? formatCny(referenceTotal) : '待填入报价'}
                </span>
              </div>
              <Link
                href="/express"
                className="mt-3 flex w-full items-center justify-center gap-1.5 bg-[#B8452A] px-4 py-2.5 text-xs font-medium text-[#FAF7F2] transition-opacity hover:opacity-90"
              >
                用我的户型图做一套
                <ArrowRight className="size-3.5" />
              </Link>
            </div>
          </aside>
        )}
      </main>
    </div>
  )
}
