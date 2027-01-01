'use client'

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react'
import { useRouter } from 'next/navigation'
import {
  Check,
  CheckSquare,
  ChevronDown,
  Layers,
  Loader2,
  Percent,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { PendingQuotePrices } from '@/components/pending-quote-prices'
import { WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { Button } from '@astryxdesign/core/Button'
import { Card as AstryxCard } from '@astryxdesign/core/Card'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { IconButton } from '@astryxdesign/core/IconButton'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'
import { AI_PAGE_ACTION, type AiPageActionDetail } from '@/lib/ai-bridge'
import { deviceTypeLabel } from '@/lib/device-types'
import { registerLeaveGuard } from '@/lib/leave-guard'
import { inferScopeFromTitle, POINT_SCOPES, type PointScope } from '@/lib/point-scopes'
import type { StoredScene } from '@/lib/point-scene'
import {
  formatCatalogPickerPrice,
  formatQuoteTotalDisplay,
  hasCatalogPositivePrice,
  isEmptyDraftQuote,
  isPositiveQuotePrice,
  PENDING_QUOTE_PRICE,
  quoteTotals,
  requiresManualQuotePrice,
  yuan,
} from '@/lib/quotes'
import { cn } from '@/lib/utils'
import {
  saveQuote,
  setQuoteProjectDefault,
  syncQuoteFromPointMap,
  type PreservedQuoteRow,
} from '../actions'
import { analyzeQuotePointDrift } from '../quote-drift'
import { QuotePointDriftBanner } from '../quote-point-drift-banner'
import {
  buildQuoteCatalogIndex,
  EditableNumber,
  LineThumb,
  newQuoteLine,
  QuoteItemName,
  quoteItemLabel,
  QuoteSummaryItemsView,
  swapQuoteLine,
  type ProductOption,
  type QuoteEditorLine as Line,
} from './quote-items-table'
import {
  buildQuoteFloorViews,
  evaluateQuotePointMapSync,
  mergePreservedRows,
  readQuoteOverrideStash,
  removePreservedRow,
  writeQuoteOverrideStash,
} from './quote-plan-helpers'
import {
  QuoteFloorsView,
  QuoteOverviewCard,
  QuoteSettlementPanels,
  type QuoteFee as Fee,
  type QuoteViewMode,
} from './quote-sections'
import type { QuoteDocumentGroupMode } from './quote-document-helpers'
import { QuoteDocumentView, useQuoteDocumentExport } from './quote-document-view'
import { SwapProductDialog, type SwapScope } from './swap-product-dialog'

export { newQuoteLine, QuoteItemName, quoteItemLabel, swapQuoteLine, type ProductOption }
export const DEFAULT_QUOTE_FEE_NAME = '安装调试费'

type QuoteState = {
  id: string
  title: string
  status: string
  updatedAt?: string | null
  discount: number
  notes: string
  items: Line[]
  fees: Fee[]
}

export function QuoteEditor({
  quote: initial,
  project,
  projectQuotes = [],
  projectScene,
  projectDefaults,
  projectPlatform = null,
  products,
  readOnly,
  lockReason = null,
  contract = null,
  ownerShareToken = null,
  pendingPoints = 0,
  initialViewMode = 'edit',
}: {
  quote: QuoteState
  project: { id: string; name: string; customerName: string }
  projectQuotes?: { id: string; title: string; total: number }[]
  projectScene?: Partial<StoredScene> | null
  projectDefaults?: unknown
  projectPlatform?: string | null
  products: ProductOption[]
  readOnly: boolean
  /** 只读原因：项目已归档，或报价已用于已签订的合同 */
  lockReason?: string | null
  /** 项目的合同（每个项目一份）以及是否依据这份报价 */
  contract?: { number: string; status: string; usesThisQuote: boolean } | null
  /** 业主免登录分享链接 token（与顶栏「同事协作」链接彻底分离） */
  ownerShareToken?: string | null
  /** 从点位图生成时未能确定型号的点位数 */
  pendingPoints?: number
  /** 初始视角：edit（编辑视图）或 document（真实纸面报价单视图） */
  initialViewMode?: QuoteViewMode
}) {
  const router = useRouter()
  const showToast = useToast()
  const [quote, setQuote] = useState(initial)
  const [viewMode, setViewMode] = useState<QuoteViewMode>(initialViewMode)
  const [docGroupMode, setDocGroupMode] = useState<QuoteDocumentGroupMode>(() =>
    projectScene?.elements?.length ? 'room' : 'system',
  )
  const [dirty, setDirty] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [productQuery, setProductQuery] = useState('')
  const [swapKey, setSwapKey] = useState<string | null>(null)
  const [lineQuery, setLineQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set())
  const [saving, startSaving] = useTransition()
  const [syncing, setSyncing] = useState(false)
  const [copiedOwnerShare, setCopiedOwnerShare] = useState(false)
  const mountedRef = useRef(true)
  const lastAutoSyncKeyRef = useRef<string | null>(null)
  const quoteRef = useRef(quote)
  quoteRef.current = quote
  const overrideStashRef = useRef<{ quoteId: string; rows: PreservedQuoteRow[] }>({
    quoteId: initial.id,
    rows: [],
  })

  const captureOverrideStash = useCallback((quoteId: string, lines: readonly Line[]) => {
    const base =
      overrideStashRef.current.quoteId === quoteId && overrideStashRef.current.rows.length > 0
        ? overrideStashRef.current.rows
        : readQuoteOverrideStash(quoteId)
    const merged = mergePreservedRows(base, lines)
    overrideStashRef.current = { quoteId, rows: merged }
    writeQuoteOverrideStash(quoteId, merged)
    return merged
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    setQuote(initial)
    setDirty(false)
    setSelectedKeys(new Set())
    captureOverrideStash(initial.id, initial.items)
  }, [initial, captureOverrideStash])

  // 单次 O(N) 归并：一次遍历计算已定价行、待定价行、总件数与 key 索引，消除重复扫描
  const { pricedItems, pendingPriceItems, itemKeySet, totalQuantity } = useMemo(() => {
    const priced: Line[] = []
    const pending: Line[] = []
    const keys = new Set<string>()
    let qty = 0
    for (const line of quote.items) {
      keys.add(line.key)
      qty += line.quantity || 0
      if (line.pendingPrice) pending.push(line)
      else priced.push(line)
    }
    return { pricedItems: priced, pendingPriceItems: pending, itemKeySet: keys, totalQuantity: qty }
  }, [quote.items])

  const totalLabel = pendingPriceItems.length ? '已定价合计' : '报价总额'
  const emptyDraft = isEmptyDraftQuote(quote)
  const totals = useMemo(
    () => quoteTotals(pricedItems, quote.fees, quote.discount),
    [pricedItems, quote.fees, quote.discount],
  )
  const allItemsPending = pricedItems.length === 0 && pendingPriceItems.length > 0
  const allPendingQuote = allItemsPending && totals.feeTotal === 0 && !(quote.discount > 0)
  const totalDisplay = allPendingQuote
    ? PENDING_QUOTE_PRICE
    : formatQuoteTotalDisplay(totals.total, quote)

  const floorGroups = useMemo(
    () => buildQuoteFloorViews(projectScene, projectDefaults, products, pricedItems),
    [projectScene, projectDefaults, products, pricedItems],
  )
  const showFloorsView = floorGroups.length > 0
  const roomCount = useMemo(
    () => floorGroups.reduce((sum, floor) => sum + floor.rooms.length, 0),
    [floorGroups],
  )
  const initialScope = useMemo(() => inferScopeFromTitle(initial.title), [initial.title])
  const currentScope = useMemo(() => inferScopeFromTitle(quote.title), [quote.title])
  const currentScopeMeta = useMemo(
    () => POINT_SCOPES.find((s) => s.value === currentScope) ?? POINT_SCOPES[0],
    [currentScope],
  )
  const syncCheck = useMemo(
    () =>
      evaluateQuotePointMapSync({
        scene: projectScene,
        defaults: projectDefaults,
        platform: projectPlatform,
        products,
        items: initial.items,
        scope: initialScope,
      }),
    [projectScene, projectDefaults, projectPlatform, products, initial.items, initialScope],
  )
  // 实时比对当前编辑态 `quote.items` 与 2D 点位图有效设备点位总数，捕捉未同步、手工改量及待选型缺口
  const liveDrift = useMemo(
    () =>
      analyzeQuotePointDrift({
        scene: projectScene,
        defaults: projectDefaults,
        platform: projectPlatform,
        products,
        items: quote.items,
        scope: currentScope,
      }),
    [projectScene, projectDefaults, projectPlatform, products, quote.items, currentScope],
  )
  const autoSyncKey = syncCheck.hasPoints
    ? `${initial.id}|${initialScope}|${syncCheck.pointMapSignature}`
    : null

  // 进入项目报价页时自动比对点位图与当前报价快照；仅在非只读且点位确实有变动时静默同步一次，无变化不写库、不死循环
  useEffect(() => {
    if (readOnly || !project || !autoSyncKey) return
    if (lastAutoSyncKeyRef.current === autoSyncKey) return
    lastAutoSyncKeyRef.current = autoSyncKey
    if (!syncCheck.needsSync) return
    setSyncing(true)
    void syncQuoteFromPointMap(initial.id, initialScope)
      .then((res) => {
        if (!mountedRef.current) return
        if (!res.ok) {
          showToast({ body: res.error, type: 'error' })
          return
        }
        router.refresh()
      })
      .catch(() => {
        if (mountedRef.current) {
          showToast({ body: '自动同步点位图失败，请稍后重试', type: 'error' })
        }
      })
      .finally(() => {
        if (mountedRef.current) setSyncing(false)
      })
  }, [
    autoSyncKey,
    initial.id,
    initialScope,
    project,
    readOnly,
    router,
    showToast,
    syncCheck.needsSync,
  ])

  // 函数式稳定回调：保证 React.memo 子视图在编辑备注/搜索/开关下拉时不触发无意义重渲染
  const update = useCallback((patch: Partial<QuoteState>) => {
    setQuote((q) => ({ ...q, ...patch }))
    setDirty(true)
  }, [])

  const updateLine = useCallback((key: string, patch: Partial<Line>) => {
    setQuote((q) => ({ ...q, items: q.items.map((l) => (l.key === key ? { ...l, ...patch } : l)) }))
    setDirty(true)
  }, [])

  const deleteLine = useCallback((key: string) => {
    setQuote((q) => {
      const target = q.items.find((x) => x.key === key)
      if (target) {
        const base =
          overrideStashRef.current.quoteId === q.id && overrideStashRef.current.rows.length > 0
            ? overrideStashRef.current.rows
            : readQuoteOverrideStash(q.id)
        const nextRows = removePreservedRow(base, target)
        overrideStashRef.current = { quoteId: q.id, rows: nextRows }
        writeQuoteOverrideStash(q.id, nextRows)
      }
      return { ...q, items: q.items.filter((x) => x.key !== key) }
    })
    setDirty(true)
  }, [])

  const updateFee = useCallback((key: string, patch: Partial<Fee>) => {
    setQuote((q) => ({ ...q, fees: q.fees.map((f) => (f.key === key ? { ...f, ...patch } : f)) }))
    setDirty(true)
  }, [])

  const addFee = useCallback((name?: string, amount = 0) => {
    setQuote((q) => ({
      ...q,
      fees: [...q.fees, { key: crypto.randomUUID(), name: name ?? DEFAULT_QUOTE_FEE_NAME, amount }],
    }))
    setDirty(true)
  }, [])

  const deleteFee = useCallback((key: string) => {
    setQuote((q) => ({ ...q, fees: q.fees.filter((x) => x.key !== key) }))
    setDirty(true)
  }, [])

  const addProduct = useCallback((p: ProductOption) => {
    setQuote((q) => {
      const existing = q.items.find((l) => l.product === p.id)
      const items = existing
        ? q.items.map((l) =>
            l.key === existing.key
              ? { ...l, quantity: existing.quantity + 1, rev: (existing.rev ?? 0) + 1 }
              : l,
          )
        : [...q.items, newQuoteLine(p)]
      return { ...q, items }
    })
    setDirty(true)
    setPickerOpen(false)
  }, [])

  const catalog = useMemo(() => buildQuoteCatalogIndex(products), [products])
  const { manualPriceIds, pickerGroups, catalogPriceOf } = catalog

  // 惰性构建产品选择器选项：仅在下拉面板打开时计算，避免每次改价/改备注重渲染整份目录 JSX
  const productPickerItems = useMemo(() => {
    if (!pickerOpen) return []
    const q = productQuery.trim().toLowerCase()
    const sections = pickerGroups
      .map((g) => ({
        type: 'section' as const,
        id: g.type || 'none',
        title: g.type ? deviceTypeLabel(g.type) : '未分类',
        items: g.items
          .filter((entry) => !q || entry.search.includes(q))
          .map(({ product: p }) => ({
            id: p.id,
            label: p.name,
            description: `${p.brand?.name ?? ''} · ${p.sku}`,
            icon: (
              <LineThumb
                image={p.image}
                deviceType={p.deviceType}
                size={32}
                className="size-8 rounded bg-muted"
              />
            ),
            endContent: (
              <span
                className={cn(
                  'text-xs tabular-nums',
                  !hasCatalogPositivePrice(p) && !requiresManualQuotePrice(p)
                    ? 'text-muted-foreground'
                    : undefined,
                )}
              >
                {formatCatalogPickerPrice(p)}
              </span>
            ),
            onClick: () => addProduct(p),
          })),
      }))
      .filter((s) => s.items.length)
    return sections.length ? sections : [{ label: '没有匹配的产品', isDisabled: true }]
  }, [pickerOpen, productQuery, pickerGroups, addProduct])

  const swapLine = swapKey ? (quote.items.find((l) => l.key === swapKey) ?? null) : null
  const applySwap = (p: ProductOption, scope: SwapScope, setDefault: boolean) => {
    if (!swapLine) return
    const targets =
      scope === 'type'
        ? quote.items.filter((l) => l.deviceType && l.deviceType === swapLine.deviceType)
        : [swapLine]
    const keys = new Set(targets.map((l) => l.key))
    // 数量保持不变；单价改为新产品售价
    update({ items: quote.items.map((l) => (keys.has(l.key) ? swapQuoteLine(l, p) : l)) })
    showToast({ body: `已更换 ${targets.length} 行为「${p.name}」，记得保存` })
    if (setDefault && project && p.deviceType) {
      void setQuoteProjectDefault(project.id, p.deviceType, p.id).then((r) =>
        r.ok
          ? showToast({ body: '已同时设为项目默认型号' })
          : showToast({ body: r.error, type: 'error' }),
      )
    }
  }

  const filteredItems = useMemo(() => {
    const q = lineQuery.trim().toLowerCase()
    if (!q) return pricedItems
    return pricedItems.filter((l) =>
      `${l.name} ${l.shortName} ${l.sku} ${l.deviceType ? deviceTypeLabel(l.deviceType) : ''}`
        .toLowerCase()
        .includes(q),
    )
  }, [pricedItems, lineQuery])

  // O(S) 过滤已失效的选中 key（替代原先 O(S×N) 的 quote.items.some 嵌套遍历）
  const activeSelectedKeys = useMemo(() => {
    if (!selectedKeys.size) return selectedKeys
    const next = new Set<string>()
    for (const k of selectedKeys) if (itemKeySet.has(k)) next.add(k)
    return next
  }, [selectedKeys, itemKeySet])

  const selectedSubtotal = useMemo(() => {
    if (!activeSelectedKeys.size) return 0
    let sum = 0
    for (const l of quote.items) {
      if (activeSelectedKeys.has(l.key)) sum += l.price * l.quantity
    }
    return sum
  }, [quote.items, activeSelectedKeys])

  const allFilteredSelected =
    filteredItems.length > 0 && filteredItems.every((l) => activeSelectedKeys.has(l.key))

  const toggleSelectAllFiltered = useCallback(
    (checked: boolean) => {
      setSelectedKeys((prev) => {
        const next = new Set(prev)
        for (const l of filteredItems) {
          if (checked) next.add(l.key)
          else next.delete(l.key)
        }
        return next
      })
    },
    [filteredItems],
  )

  const toggleSelectLine = useCallback((key: string, checked: boolean) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev)
      if (checked) next.add(key)
      else next.delete(key)
      return next
    })
  }, [])

  const applyBatchDiscount = (rate: number) => {
    if (!activeSelectedKeys.size) return
    update({
      items: quote.items.map((l) => {
        if (!activeSelectedKeys.has(l.key)) return l
        const base = catalogPriceOf(l.product) ?? l.price
        return { ...l, price: Math.round(base * rate * 100) / 100 }
      }),
    })
    showToast({
      body: `已对所选 ${activeSelectedKeys.size} 项设备应用 ${Math.round(rate * 100) / 10} 折`,
    })
  }

  const restoreBatchOriginPrice = () => {
    if (!activeSelectedKeys.size) return
    update({
      items: quote.items.map((l) => {
        if (!activeSelectedKeys.has(l.key)) return l
        const origin = catalogPriceOf(l.product)
        return origin !== undefined ? { ...l, price: origin } : l
      }),
    })
    showToast({ body: `已恢复所选 ${activeSelectedKeys.size} 项设备的目录原价` })
  }

  const deleteBatchSelected = () => {
    if (!activeSelectedKeys.size) return
    const count = activeSelectedKeys.size
    update({ items: quote.items.filter((l) => !activeSelectedKeys.has(l.key)) })
    setSelectedKeys(new Set())
    showToast({ body: `已删除所选 ${count} 项设备` })
  }

  const roundDownTotal = useCallback(
    (unit: 100 | 1000) => {
      const gross = totals.productTotal + totals.feeTotal
      if (gross <= unit) return
      const target = Math.floor(gross / unit) * unit
      const nextDiscount = Math.max(0, Math.round((gross - target) * 100) / 100)
      update({ discount: nextDiscount })
      showToast({ body: `已自动抹零至 ${yuan(target)}（优惠 ${yuan(nextDiscount)}）` })
    },
    [totals.productTotal, totals.feeTotal, update, showToast],
  )

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const persist = async () => {
    const missingPrice = quote.items.find(
      (line) =>
        line.product && manualPriceIds.has(line.product) && !isPositiveQuotePrice(line.price),
    )
    if (missingPrice) {
      showToast({ body: `「${missingPrice.name}」请填写大于 0 的单价`, type: 'error' })
      return false
    }
    const result = await saveQuote(quote.id, {
      title: quote.title,
      status: quote.status,
      discount: quote.discount,
      notes: quote.notes,
      items: quote.items.map((l) => ({
        id: l.id,
        product: l.product,
        name: l.name,
        shortName: l.shortName || null,
        sku: l.sku,
        unit: l.unit,
        price: l.price,
        pricePending: Boolean(l.pendingPrice),
        quantity: l.quantity,
      })),
      fees: quote.fees.map(({ key: _k, ...f }) => f),
    }).catch(() => ({ ok: false as const, error: '暂时无法保存报价，请检查网络后重试。' }))
    if (!result.ok) {
      showToast({ body: result.error, type: 'error' })
      return false
    }
    setDirty(false)
    captureOverrideStash(quote.id, quote.items)
    showToast({ body: '报价已保存' })
    router.refresh()
    return true
  }

  const save = useCallback(
    (then?: () => void) =>
      startSaving(async () => {
        if (await persistRef.current()) then?.()
      }),
    [],
  )

  // 切换项目板块或侧边栏导航时，先自动保存未保存的修改
  const persistRef = useRef(persist)
  persistRef.current = persist
  useEffect(() => {
    if (!dirty || readOnly) return
    return registerLeaveGuard(
      async () =>
        (await persistRef.current()) ||
        window.confirm('报价保存失败，仍要离开吗？未保存的修改会丢失。'),
    )
  }, [dirty, readOnly])

  const navigateOrSave = useCallback(
    (url: string) => {
      const go = () => router.push(url)
      if (dirty && !readOnly) save(go)
      else go()
    },
    [dirty, readOnly, router, save],
  )

  /** 无缝跳回点位图（如有未保存的临时改价或换型号，先自动保存再跳转；支持直接定位到指定楼层、房间或点位代号） */
  const switchToPointMap = useCallback(
    (opts?: { sheet?: string; area?: string; point?: string }) => {
      const params = new URLSearchParams({ quoteId: quote.id, scope: currentScope })
      if (opts?.sheet) params.set('sheet', opts.sheet)
      if (opts?.area) params.set('area', opts.area)
      if (opts?.point) params.set('point', opts.point)
      navigateOrSave(`/projects/${project.id}/point-map?${params.toString()}`)
    },
    [quote.id, currentScope, project.id, navigateOrSave],
  )

  /** 复制业主免登录分享链接（与顶栏「协作（同事）」彻底区分） */
  const copyOwnerShareLink = useCallback(async () => {
    if (!ownerShareToken) {
      showToast({ body: '该项目的业主分享链接未开启，可在归档页设置中开启', type: 'error' })
      return
    }
    const url = `${window.location.origin}/share/${encodeURIComponent(ownerShareToken)}`
    try {
      await navigator.clipboard.writeText(url)
      setCopiedOwnerShare(true)
      showToast({
        body: '已复制业主分享链接（免登录查看点位图、方案与报价），可直接发给客户微信',
      })
      setTimeout(() => setCopiedOwnerShare(false), 2000)
    } catch {
      showToast({ body: '复制失败，请手动复制分享链接', type: 'error' })
    }
  }, [ownerShareToken, showToast])

  /** 切换同步范围或由 AI 触发时，从点位图同步最新点位数量到当前报价（保留临时改价、换过的型号、待报价、同范围增项与附加费用） */
  const syncFromPointMap = async (targetScope: PointScope = currentScope) => {
    if (syncing || saving) return
    const runSync = async () => {
      setSyncing(true)
      try {
        const latest = quoteRef.current
        const preservedRows = captureOverrideStash(latest.id, latest.items)
        const res = await syncQuoteFromPointMap(latest.id, targetScope, preservedRows)
        if (!res.ok) {
          showToast({ body: res.error, type: 'error' })
          return
        }
        lastAutoSyncKeyRef.current = null
        showToast({
          body: `已按「${POINT_SCOPES.find((s) => s.value === res.scope)?.fullLabel}」自动同步`,
        })
        router.refresh()
      } finally {
        if (mountedRef.current) setSyncing(false)
      }
    }
    if (dirty && !readOnly) save(() => void runSync())
    else await runSync()
  }

  const syncFromAi = useEffectEvent(() => {
    if (readOnly) return showToast({ body: '当前报价为只读', type: 'error' })
    if (syncing || saving) return showToast({ body: '请等待当前操作完成', type: 'error' })
    void syncFromPointMap()
  })
  useEffect(() => {
    function handleAction(event: Event) {
      const detail = (event as CustomEvent<AiPageActionDetail>).detail
      if (detail?.projectId !== project.id || detail.action !== 'sync-quote') return
      event.preventDefault()
      syncFromAi()
    }
    window.addEventListener(AI_PAGE_ACTION, handleAction)
    return () => window.removeEventListener(AI_PAGE_ACTION, handleAction)
  }, [project.id])

  const summary = useMemo(
    () => ({
      totals,
      discount: quote.discount,
      totalLabel,
      totalDisplay,
      emptyDraft,
      allItemsPending,
      pendingCount: pendingPriceItems.length,
    }),
    [
      totals,
      quote.discount,
      totalLabel,
      totalDisplay,
      emptyDraft,
      allItemsPending,
      pendingPriceItems.length,
    ],
  )
  const overviewQuote = useMemo(
    () => ({ id: quote.id, title: quote.title, status: quote.status }),
    [quote.id, quote.title, quote.status],
  )
  const overviewStatus = useMemo(
    () => ({ dirty, saving, syncing, readOnly }),
    [dirty, saving, syncing, readOnly],
  )
  const handleViewModeChange = useCallback((next: QuoteViewMode) => {
    setViewMode(next)
    try {
      const url = new URL(window.location.href)
      if (next === 'document') url.searchParams.set('view', 'document')
      else url.searchParams.delete('view')
      window.history.replaceState(
        window.history.state,
        '',
        `${url.pathname}${url.search}${url.hash}`,
      )
    } catch {
      // ignore in restricted environments
    }
  }, [])

  const docExportName = `${project.name || quote.title || '全屋智能报价单'}-报价单`
  const docExport = useQuoteDocumentExport(docExportName)
  const { handlePrint: handleDocPrint, handleExportPdf: handleDocExportPdf } = docExport

  const overviewActions = useMemo(
    () => ({
      onTitleChange: (title: string) => update({ title }),
      onStatusChange: (status: string) => update({ status }),
      onSelectQuote: (id: string) => navigateOrSave(`/projects/${project.id}/quotes/${id}`),
      onViewModeChange: handleViewModeChange,
      onPrint: () => navigateOrSave(`/print/quotes/${quote.id}`),
      onDocPrint: handleDocPrint,
      onDocExportPdf: () => void handleDocExportPdf(),
      onCopyOwnerShare: () => void copyOwnerShareLink(),
      onSwitchToPointMap: switchToPointMap,
      onSave: () => save(),
    }),
    [
      update,
      navigateOrSave,
      project.id,
      quote.id,
      handleViewModeChange,
      handleDocPrint,
      handleDocExportPdf,
      copyOwnerShareLink,
      switchToPointMap,
      save,
    ],
  )
  const onDiscountChange = useCallback((discount: number) => update({ discount }), [update])
  const onNotesChange = useCallback((notes: string) => update({ notes }), [update])

  const batchBtnClass =
    'h-7 gap-1 bg-primary-foreground/15 px-2.5 text-xs font-medium text-primary-foreground hover:bg-primary-foreground/25'

  return (
    <section className={cn(WORKBENCH_PAGE_CLASS, 'pb-6 print:block print:p-0')}>
      <SwapProductDialog
        open={Boolean(swapLine)}
        onOpenChange={(o) => !o && setSwapKey(null)}
        line={swapLine}
        products={products}
        sameTypeLines={
          swapLine
            ? quote.items.filter((l) => l.deviceType && l.deviceType === swapLine.deviceType).length
            : 0
        }
        canSetDefault={Boolean(project)}
        onConfirm={applySwap}
      />
      <QuoteOverviewCard
        quote={overviewQuote}
        itemCount={quote.items.length}
        totalQuantity={totalQuantity}
        summary={summary}
        statusFlags={overviewStatus}
        viewMode={viewMode}
        exportingPdf={docExport.exporting}
        lockReason={lockReason}
        contract={contract}
        projectId={project.id}
        projectQuotes={projectQuotes}
        ownerShareToken={ownerShareToken}
        copiedOwnerShare={copiedOwnerShare}
        pendingPoints={liveDrift.hasDrift ? 0 : pendingPoints}
        actions={overviewActions}
      />

      {viewMode === 'document' ? (
        <QuoteDocumentView
          paperRef={docExport.paperRef}
          projectName={project.name}
          quoteTitle={quote.title}
          updatedAt={quote.updatedAt}
          platform={projectPlatform}
          scopeLabel={currentScopeMeta.label}
          dirty={dirty}
          itemCount={quote.items.length}
          totalQuantity={totalQuantity}
          roomCount={roomCount}
          pricedItems={pricedItems}
          pendingPriceItems={pendingPriceItems}
          floorGroups={floorGroups}
          products={products}
          fees={quote.fees}
          notes={quote.notes}
          summary={summary}
          groupMode={docGroupMode}
          onGroupModeChange={setDocGroupMode}
          dialogProps={docExport.dialogProps}
        />
      ) : (
        <>
          {liveDrift.hasDrift ? (
            <QuotePointDriftBanner
              report={liveDrift}
              projectId={project.id}
              quoteId={quote.id}
              readOnly={readOnly}
              syncing={syncing}
              disabled={saving}
              onSync={() => syncFromPointMap(currentScope)}
              onOpenPointMap={() => switchToPointMap()}
            />
          ) : null}

          <AstryxCard
            padding={0}
            className="gap-0 overflow-hidden border-0 bg-card text-sm text-card-foreground shadow-xs ring-1 ring-border"
          >
            {activeSelectedKeys.size > 0 && !showFloorsView && !readOnly ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary bg-primary px-4 py-2.5 text-primary-foreground sm:px-5">
                <div className="flex items-center gap-3 text-xs font-medium">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <CheckSquare className="size-4" />
                    已选 {activeSelectedKeys.size} 项设备
                  </span>
                  <span className="h-3.5 w-px bg-primary-foreground/30" />
                  <span className="text-primary-foreground/90 tabular-nums">
                    选中行小计 {yuan(selectedSubtotal)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <DropdownMenu
                    alignment="end"
                    renderTrigger={(props) => (
                      <Button
                        {...props}
                        size="sm"
                        variant="secondary"
                        className={batchBtnClass}
                        icon={<Percent />}
                        label="批量折扣"
                      />
                    )}
                    items={[0.95, 0.9, 0.85, 0.8].map((rate) => ({
                      label: `按目录价 ${(rate * 10).toFixed(1)} 折计算`,
                      onClick: () => applyBatchDiscount(rate),
                    }))}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={restoreBatchOriginPrice}
                    className={batchBtnClass}
                    icon={<RotateCcw />}
                    label="恢复原价"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={deleteBatchSelected}
                    className={cn(batchBtnClass, 'hover:bg-red-500/80')}
                    icon={<Trash2 />}
                    label="批量删除"
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedKeys(new Set())}
                    className="h-7 px-2 text-xs text-primary-foreground/85 hover:bg-primary-foreground/15 hover:text-primary-foreground"
                    icon={<X />}
                    label="取消选择"
                  />
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border bg-subtle/40 px-4 py-3 sm:px-5">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="shrink-0 font-heading text-sm font-semibold whitespace-nowrap text-foreground">
                  设备明细清单
                </div>
                {showFloorsView ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Layers className="size-3.5" />
                    <span>按房间</span>
                    <span className="tabular-nums">· {roomCount} 个区域</span>
                  </span>
                ) : null}
                {!showFloorsView && pricedItems.length > 0 ? (
                  <div className="relative w-48 sm:w-56">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <TextInput
                      label={'筛选报价明细'}
                      isLabelHidden
                      value={lineQuery}
                      onChange={(v) => setLineQuery(v)}
                      placeholder="筛选型号、SKU 或分类…"
                      hasClear
                      controlClassName="h-8 border-border bg-background pl-8 text-xs"
                    />
                  </div>
                ) : null}
              </div>
              {readOnly ? null : (
                <div className="flex flex-wrap items-center gap-2">
                  {project && (syncing || liveDrift.hasPoints) ? (
                    <span
                      data-slot="quote-auto-sync-status"
                      className={cn(
                        'inline-flex items-center gap-1 text-xs',
                        !syncing && liveDrift.hasDrift
                          ? 'text-warning font-medium'
                          : 'text-muted-foreground',
                      )}
                    >
                      {syncing ? (
                        <>
                          <Loader2 className="size-3 animate-spin" />
                          <span>同步中…</span>
                        </>
                      ) : liveDrift.hasDrift ? (
                        <span className="tabular-nums">
                          {liveDrift.diffCount > 0
                            ? `与点位图差 ${liveDrift.diffCount} 个`
                            : '点位明细待同步'}
                        </span>
                      ) : (
                        <>
                          <Check className="size-3 text-success" />
                          <span>已自动同步</span>
                        </>
                      )}
                    </span>
                  ) : null}
                  {project ? (
                    <DropdownMenu
                      alignment="end"
                      renderTrigger={(props) => (
                        <Button
                          {...props}
                          variant="secondary"
                          size="sm"
                          data-slot="quote-sync-scope-trigger"
                          isDisabled={syncing || saving}
                          isLoading={syncing}
                          label={`同步范围：${currentScopeMeta.label}`}
                          icon={<ChevronDown />}
                        />
                      )}
                      items={POINT_SCOPES.map((s) => ({
                        id: s.value,
                        label: (
                          <span
                            className={cn('flex-1', s.value === currentScope && 'font-semibold')}
                          >
                            {s.fullLabel}
                          </span>
                        ),
                        endContent:
                          s.value === currentScope ? (
                            <Check className="size-3.5 text-primary" />
                          ) : null,
                        onClick: () => {
                          if (s.value !== currentScope) void syncFromPointMap(s.value)
                        },
                      }))}
                    />
                  ) : null}
                  <DropdownMenu
                    alignment="end"
                    placement="below"
                    menuWidth={384}
                    menuMaxHeight={384}
                    isMenuOpen={pickerOpen}
                    onOpenChange={(o) => {
                      setPickerOpen(o)
                      if (!o) setProductQuery('')
                    }}
                    renderTrigger={(props) => (
                      <Button
                        {...props}
                        variant="secondary"
                        size="sm"
                        icon={<Plus />}
                        label="添加产品"
                      />
                    )}
                    header={
                      <TextInput
                        label="搜索产品"
                        isLabelHidden
                        value={productQuery}
                        onChange={(v) => setProductQuery(v)}
                        placeholder="搜索产品名称、型号、品牌或设备类型"
                        aria-label="搜索产品名称、型号、品牌或设备类型"
                        controlClassName="h-8"
                      />
                    }
                    items={productPickerItems}
                  />
                </div>
              )}
            </div>
            <div id="quote-lines-panel">
              {quote.items.length === 0 ? (
                <p className="px-6 py-10 text-center text-sm text-muted-foreground">
                  还没有产品。可以在点位图里放置设备后重新生成，或点击「添加产品」。
                </p>
              ) : !pricedItems.length ? null : showFloorsView ? (
                <QuoteFloorsView
                  floorGroups={floorGroups}
                  hasProject={Boolean(project)}
                  readOnly={readOnly}
                  catalog={catalog}
                  onSwitchToPointMap={switchToPointMap}
                  onSwapLine={setSwapKey}
                  onUpdateLine={updateLine}
                />
              ) : (
                <QuoteSummaryItemsView
                  pricedItems={pricedItems}
                  filteredItems={filteredItems}
                  productTotal={totals.productTotal}
                  readOnly={readOnly}
                  activeSelectedKeys={activeSelectedKeys}
                  allFilteredSelected={allFilteredSelected}
                  catalog={catalog}
                  onToggleSelectAll={toggleSelectAllFiltered}
                  onToggleSelectLine={toggleSelectLine}
                  onUpdateLine={updateLine}
                  onDeleteLine={deleteLine}
                  onSwapLine={setSwapKey}
                />
              )}
              <PendingQuotePrices
                className="border-t px-5 py-4 text-sm"
                lines={pendingPriceItems.map((line) => ({
                  ...line,
                  controls: readOnly ? null : (
                    <>
                      <EditableNumber
                        value={0}
                        onChange={(price) => {
                          if (isPositiveQuotePrice(price))
                            updateLine(line.key, { price, pendingPrice: false })
                        }}
                        label={`${line.name} 单价`}
                        disabled={readOnly}
                        manualPrice
                        commitOnBlur
                        className="h-8 w-24"
                      />
                      <EditableNumber
                        value={line.quantity}
                        onChange={(quantity) => updateLine(line.key, { quantity })}
                        label={`${line.name} 数量`}
                        disabled={readOnly}
                        className="h-8 w-16"
                      />
                      {line.deviceType ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setSwapKey(line.key)}
                          label="更换型号"
                        />
                      ) : null}
                      <IconButton
                        variant="ghost"
                        size="sm"
                        icon={<Trash2 />}
                        label={`删除 ${line.name}`}
                        onClick={() => deleteLine(line.key)}
                      />
                    </>
                  ),
                }))}
              />
            </div>
          </AstryxCard>

          <QuoteSettlementPanels
            fees={quote.fees}
            notes={quote.notes}
            summary={summary}
            readOnly={readOnly}
            onAddFee={addFee}
            onUpdateFee={updateFee}
            onDeleteFee={deleteFee}
            onDiscountChange={onDiscountChange}
            onNotesChange={onNotesChange}
            onRoundDownTotal={roundDownTotal}
          />
        </>
      )}
    </section>
  )
}
