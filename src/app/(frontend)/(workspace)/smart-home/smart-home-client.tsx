'use client'

/**
 * 智能家居总控页的客户端交互区。
 *
 * 有可用的桌面桥时直连 Home Assistant，按连接状态显示实时中控或建筑风双栏引导。
 * 无可用的桌面桥时显示桌面客户端引导。
 *
 * 控制行为：调用 `callService`，pending 时禁用，失败就地提示，成功后重新
 * `getStates()`。不做乐观更新 —— 界面只反映主进程真正读回来的状态。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  callHaService,
  detectDesktopHa,
  isHaControlDomain,
  readHaStates,
  readHaStatus,
  type DesktopHaBridge,
  type HaControlService,
  type HaEntityState,
  type HaStatus,
} from '@/lib/desktop-ha'
import type { EntityRow } from '@/plugins/ha-mcp/overview'

import { buildLiveEntityIndex, CONTROL_GROUPS, type CategoryFilter } from './smart-home-helpers'
import {
  AllDevicesPanel,
  AttentionList,
  CategoryFilterBar,
  ConnectionBar,
  DesktopErrorView,
  DesktopRequiredView,
  DesktopUnconfiguredView,
  DeviceGroup,
  LoadingView,
  PinnedQuickStrip,
  ReadingCard,
  SummaryStrip,
} from './smart-home-sections'

/** 一次 `getStates` 的结果：`stale` 表示已有更晚发起的读取，旧快照不能落 UI。 */
type StatesReadResult =
  | { kind: 'ok'; states: HaEntityState[] }
  | { kind: 'stale' }
  | { kind: 'error' }

type BridgeView =
  | { kind: 'desktop-required'; canOpenClient: boolean }
  | { kind: 'loading' }
  | { kind: 'unconfigured'; status: HaStatus }
  | { kind: 'live'; ha: DesktopHaBridge; status: HaStatus; states: HaEntityState[] }
  | { kind: 'error'; message: string }

/** 置顶集合存在 localStorage，key 含 baseUrl，换服务器不会串数据。 */
function usePinnedEntities(baseUrl: string | null) {
  const storageKey = `fmkj:ha:pins:${baseUrl ?? 'unconfigured'}`
  const [pinned, setPinned] = useState<ReadonlySet<string>>(() => new Set())

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey)
      if (!raw) {
        setPinned(new Set())
        return
      }
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        setPinned(new Set(parsed.filter((value): value is string => typeof value === 'string')))
      }
    } catch {
      setPinned(new Set())
    }
  }, [storageKey])

  const toggle = useCallback(
    (entityId: string) => {
      setPinned((previous) => {
        const next = new Set(previous)
        if (next.has(entityId)) next.delete(entityId)
        else next.add(entityId)
        try {
          window.localStorage.setItem(storageKey, JSON.stringify([...next]))
        } catch {
          // 隐私模式 / 配额满：置顶只在本次会话生效，不影响控制。
        }
        return next
      })
    },
    [storageKey],
  )

  return [pinned, toggle] as const
}

/** 桌面实时中控视图：状态带 → 4 项 KPI → 常用速控 → 品类芯片与设备磁贴 → 环境读数 → 异常折叠条 → 全部实体表。 */
function LiveView({
  ha,
  status,
  states,
  updatedAt,
  refreshing,
  refreshWarning,
  onStates,
  onRefresh,
  readStates,
}: {
  ha: DesktopHaBridge
  status: HaStatus
  states: HaEntityState[]
  updatedAt: number | null
  refreshing: boolean
  refreshWarning: string | null
  onStates: (states: HaEntityState[]) => void
  onRefresh: () => void
  readStates: () => Promise<StatesReadResult>
}) {
  const [pending, setPending] = useState<Record<string, HaControlService>>({})
  const pendingRef = useRef(pending)
  pendingRef.current = pending
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [pinned, togglePin] = usePinnedEntities(status.baseUrl)
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('all')

  const index = useMemo(() => buildLiveEntityIndex(states), [states])

  // 若当前筛选的品类在刷新后变空，自动回落到「全部」
  const effectiveCategory: CategoryFilter = useMemo(() => {
    if (activeCategory === 'all') return 'all'
    const count = index.grouped.get(activeCategory)?.length ?? 0
    return count > 0 ? activeCategory : 'all'
  }, [activeCategory, index.grouped])

  const pinnedEntities = useMemo(() => {
    if (pinned.size === 0) return []
    return index.entities
      .filter((entity) => isHaControlDomain(entity.domain) && pinned.has(entity.entityId))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
  }, [index.entities, pinned])

  const visibleGroups = useMemo(
    () =>
      CONTROL_GROUPS.filter((group) => {
        if (effectiveCategory !== 'all' && group.domain !== effectiveCategory) return false
        return (index.grouped.get(group.domain)?.length ?? 0) > 0
      }),
    [effectiveCategory, index.grouped],
  )

  const runAction = useCallback(
    async (entity: EntityRow, service: HaControlService, data?: Record<string, unknown>) => {
      if (pendingRef.current[entity.entityId]) return

      setPending((prev) => ({ ...prev, [entity.entityId]: service }))
      setErrors((prev) => {
        if (!(entity.entityId in prev)) return prev
        const next = { ...prev }
        delete next[entity.entityId]
        return next
      })

      const result = await callHaService(
        { domain: entity.domain, service, entityId: entity.entityId, ...(data ? { data } : {}) },
        ha,
      )

      if (!result.ok) {
        setErrors((prev) => ({ ...prev, [entity.entityId]: result.error ?? '操作失败' }))
        setPending((prev) => {
          const next = { ...prev }
          delete next[entity.entityId]
          return next
        })
        return
      }

      // 成功不做乐观更新：重新读一遍主进程聚合后的真实状态，和刷新共用代次保护。
      const statesResult = await readStates()
      if (statesResult.kind === 'ok') {
        onStates(statesResult.states)
      } else if (statesResult.kind === 'error') {
        setErrors((prev) => ({
          ...prev,
          [entity.entityId]: '操作已提交，但刷新状态失败，请重试。',
        }))
      }
      setPending((prev) => {
        const next = { ...prev }
        delete next[entity.entityId]
        return next
      })
    },
    [ha, onStates, readStates],
  )

  const handleJumpToAttention = useCallback(() => {
    const target = document.getElementById('ha-attention-section')
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  return (
    <div className="flex flex-col gap-6 pb-8">
      <ConnectionBar
        status={status}
        updatedAt={updatedAt}
        refreshing={refreshing}
        warning={refreshWarning}
        onRefresh={onRefresh}
      />

      <SummaryStrip
        controlCount={index.controlCount}
        onCount={index.onCount}
        offlineCount={index.offlineEntities.length}
        sensorCount={index.readings.length}
        onlineCount={index.onlineCount}
        totalCount={index.entities.length}
        onlineRate={index.onlineRate}
        climateSummary={index.climateSummary}
        onJumpToAttention={index.offlineEntities.length > 0 ? handleJumpToAttention : undefined}
      />

      <PinnedQuickStrip
        entities={pinnedEntities}
        attributesById={index.attributesById}
        pending={pending}
        onTogglePin={togglePin}
        onAction={(entity, service, data) => void runAction(entity, service, data)}
      />

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-semibold tracking-tight text-foreground">空间设备控制</h2>
          <CategoryFilterBar
            activeCategory={effectiveCategory}
            onSelectCategory={setActiveCategory}
            controlCount={index.controlCount}
            onCount={index.onCount}
            grouped={index.grouped}
            domainOnCounts={index.domainOnCounts}
          />
        </div>

        {index.controlCount === 0 ? (
          <div className="rounded-2xl bg-card px-5 py-8 text-center text-sm text-muted-foreground ring-1 ring-border">
            还没有读到灯光、开关、窗帘或空调设备。
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {visibleGroups.map((group) => {
              const groupEntities = index.grouped.get(group.domain) ?? []
              return (
                <DeviceGroup
                  key={group.domain}
                  domain={group.domain}
                  label={group.label}
                  entities={groupEntities}
                  attributesById={index.attributesById}
                  pinned={pinned}
                  pending={pending}
                  errors={errors}
                  onTogglePin={togglePin}
                  onAction={(entity, service, data) => void runAction(entity, service, data)}
                />
              )
            })}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold tracking-tight text-foreground">环境读数</h2>
          {index.readings.length > 0 ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              共 {index.readings.length} 项传感读数
            </span>
          ) : null}
        </div>
        {index.readings.length === 0 ? (
          <div className="rounded-2xl bg-card px-5 py-6 text-sm text-muted-foreground ring-1 ring-border">
            没有读到温度或湿度传感器。
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {index.readings.slice(0, 8).map((reading) => (
                <ReadingCard
                  key={reading.entity.entityId}
                  entity={reading.entity}
                  unit={reading.unit}
                  kind={reading.kind}
                />
              ))}
            </div>
            {index.readings.length > 8 ? (
              <p className="text-xs text-muted-foreground">
                还有 {index.readings.length - 8} 个读数未显示。
              </p>
            ) : null}
          </>
        )}
      </section>

      <AttentionList entities={index.offlineEntities} />
      <AllDevicesPanel entities={index.entities} />
    </div>
  )
}

/** 首屏先展示入口说明，挂载后由桌面桥接管实时视图。 */
export function SmartHomeClient() {
  const [view, setView] = useState<BridgeView>({ kind: 'desktop-required', canOpenClient: false })
  const [attempt, setAttempt] = useState(0)
  const [updatedAt, setUpdatedAt] = useState<number | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshWarning, setRefreshWarning] = useState<string | null>(null)
  const statesReadSeq = useRef(0)

  useEffect(() => {
    let cancelled = false

    void (async () => {
      const ha = await detectDesktopHa()
      if (cancelled) return

      if (!ha) {
        const desktop = (window as Window & { fanmengDesktop?: { isDesktop?: boolean } })
          .fanmengDesktop
        setView({ kind: 'desktop-required', canOpenClient: desktop?.isDesktop === true })
        return
      }

      setView({ kind: 'loading' })

      const status = await readHaStatus(ha)
      if (cancelled) return
      if (!status) {
        setView({ kind: 'error', message: '无法读取桌面客户端的 Home Assistant 状态。' })
        return
      }

      if (!status.configured) {
        setView({ kind: 'unconfigured', status })
        return
      }

      if (!status.connected) {
        setView({
          kind: 'error',
          message: status.error ?? '无法连接 Home Assistant，请检查地址或令牌。',
        })
        return
      }

      const states = await readHaStates(ha)
      if (cancelled) return
      if (!states) {
        setView({
          kind: 'error',
          message: status.error ?? '无法读取 Home Assistant 实体状态，请检查连接或令牌。',
        })
        return
      }

      setUpdatedAt(Date.now())
      setRefreshWarning(null)
      setView({ kind: 'live', ha, status, states })
    })()

    return () => {
      cancelled = true
    }
  }, [attempt])

  const readLatestStates = useCallback(async (ha: DesktopHaBridge): Promise<StatesReadResult> => {
    statesReadSeq.current += 1
    const sequence = statesReadSeq.current
    const states = await readHaStates(ha)
    if (sequence !== statesReadSeq.current) return { kind: 'stale' }
    if (!states) return { kind: 'error' }
    return { kind: 'ok', states }
  }, [])

  const handleStates = useCallback((states: HaEntityState[]) => {
    setUpdatedAt(Date.now())
    setRefreshWarning(null)
    setView((current) => (current.kind === 'live' ? { ...current, states } : current))
  }, [])

  async function refreshLive() {
    if (view.kind !== 'live' || refreshing) return
    const ha = view.ha

    setRefreshing(true)
    setRefreshWarning(null)

    const status = await readHaStatus(ha)
    if (!status || !status.configured || !status.connected) {
      setRefreshWarning(status?.error ?? '无法连接 Home Assistant，请检查地址或令牌。')
      setRefreshing(false)
      return
    }

    const result = await readLatestStates(ha)
    if (result.kind === 'stale') {
      setRefreshing(false)
      return
    }
    if (result.kind === 'error') {
      setRefreshWarning(status.error ?? '无法读取 Home Assistant 实体状态，请检查连接或令牌。')
      setRefreshing(false)
      return
    }

    setUpdatedAt(Date.now())
    setRefreshWarning(null)
    setView((current) =>
      current.kind === 'live' ? { ...current, status, states: result.states } : current,
    )
    setRefreshing(false)
  }

  if (view.kind === 'loading') return <LoadingView />
  if (view.kind === 'unconfigured') return <DesktopUnconfiguredView status={view.status} />
  if (view.kind === 'error') {
    return <DesktopErrorView message={view.message} onRetry={() => setAttempt((n) => n + 1)} />
  }
  if (view.kind === 'live') {
    return (
      <LiveView
        ha={view.ha}
        status={view.status}
        states={view.states}
        updatedAt={updatedAt}
        refreshing={refreshing}
        refreshWarning={refreshWarning}
        onStates={handleStates}
        onRefresh={() => void refreshLive()}
        readStates={() => readLatestStates(view.ha)}
      />
    )
  }

  return <DesktopRequiredView canOpenClient={view.canOpenClient} />
}
