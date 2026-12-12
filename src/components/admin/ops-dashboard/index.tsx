'use client'

import { useCallback, useEffect, useState } from 'react'

import type { AdminAnalyticsOverview, OverviewRange } from '@/lib/admin-analytics'

import { OpsInsightTabs } from './insight-tabs'
import { OpsFunnelStrip, OpsKpiGrid, OpsQuickActions } from './kpi-and-funnel'
import './ops-dashboard.css'

const RANGE_OPTIONS: Array<{ key: OverviewRange; label: string }> = [
  { key: 'today', label: '今日' },
  { key: '7d', label: '近 7 天' },
  { key: '30d', label: '近 30 天' },
  { key: 'all', label: '累计' },
]

function formatClock(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleTimeString('zh-CN', { hour12: false })
}

/**
 * 繁梦空间 /admin 首页核心视图：「客户体验与运营驾驶舱」。
 * 仅对已登录 Payload `admins` 会话加载 `/api/admin/analytics/overview`。
 */
export function AdminOpsDashboard() {
  const [range, setRange] = useState<OverviewRange>('7d')
  const [data, setData] = useState<AdminAnalyticsOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'customers' | 'trends' | 'errors'>('customers')
  const [onlyZero, setOnlyZero] = useState(false)

  const load = useCallback(async (targetRange: OverviewRange) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/analytics/overview?range=${targetRange}`, {
        credentials: 'include',
        cache: 'no-store',
      })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        data?: AdminAnalyticsOverview
        error?: string
      } | null
      if (!res.ok || !json?.ok || !json.data) {
        setError(json?.error ?? `加载失败（HTTP ${res.status}）`)
      } else {
        setData(json.data)
      }
    } catch {
      setError('网络请求失败，请检查服务连通性后重试')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(range)
  }, [load, range])

  const handleJumpToTab = (
    tab: 'customers' | 'trends' | 'errors',
    opts?: { onlyZero?: boolean },
  ) => {
    setActiveTab(tab)
    if (opts?.onlyZero !== undefined) setOnlyZero(opts.onlyZero)
  }

  return (
    <section className="fmkj-ops" aria-label="客户体验与运营驾驶舱">
      <header className="fmkj-ops-header">
        <div>
          <div className="fmkj-ops-eyebrow">
            <span className="fmkj-ops-dot" aria-hidden />
            FMKJ OPERATIONS COCKPIT
          </div>
          <h1 className="fmkj-ops-title">客户体验与运营驾驶舱</h1>
          <p className="fmkj-ops-sub">
            10 秒掌握实时在线、流量与桌面端下载趋势、6 步转化漏斗瓶颈与客户异常排障
            {data ? ` · 更新于 ${formatClock(data.generatedAt)}` : ''}
          </p>
        </div>

        <div className="fmkj-ops-controls">
          <div className="fmkj-ops-seg" role="group" aria-label="统计时间范围">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                className="fmkj-ops-seg-btn"
                data-active={range === opt.key}
                onClick={() => setRange(opt.key)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="fmkj-ops-btn"
            disabled={loading}
            onClick={() => void load(range)}
          >
            {loading ? '刷新中…' : '刷新数据'}
          </button>
        </div>
      </header>

      {error ? (
        <div
          className="fmkj-ops-card"
          style={{
            padding: '16px 18px',
            borderColor: 'rgba(185, 28, 28, 0.35)',
            color: 'var(--ops-red)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <span>驾驶舱数据加载异常：{error}</span>
          <button type="button" className="fmkj-ops-btn" onClick={() => void load(range)}>
            重试
          </button>
        </div>
      ) : null}

      {!data && loading ? (
        <div
          className="fmkj-ops-card"
          style={{ padding: '44px 18px', textAlign: 'center', color: 'var(--ops-muted)' }}
        >
          正在聚合实时在线、访问流量、桌面端下载与客户体验数据…
        </div>
      ) : null}

      {data ? (
        <>
          <OpsKpiGrid data={data} onJumpToTab={handleJumpToTab} />
          <OpsFunnelStrip funnel={data.funnel} />
          <OpsInsightTabs
            data={data}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            onlyZero={onlyZero}
            onToggleOnlyZero={() => setOnlyZero((v) => !v)}
          />
          <OpsQuickActions />
        </>
      ) : null}
    </section>
  )
}
