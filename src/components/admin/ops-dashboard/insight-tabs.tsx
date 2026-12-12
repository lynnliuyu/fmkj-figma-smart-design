'use client'

import { useMemo, useState } from 'react'

import type { AnalyticsPlatform } from '@/collections/SiteAnalyticsEvents'
import type { AdminAnalyticsOverview, AdminErrorStreamItem } from '@/lib/admin-analytics'

function formatShortTime(iso: string): string {
  if (!iso || iso.startsWith('1970-')) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}

function platformLabel(platform: AnalyticsPlatform | null): string {
  if (platform === 'desktop-win') return 'Windows 桌面'
  if (platform === 'desktop-mac') return 'macOS 桌面'
  if (platform === 'mobile') return '移动端'
  if (platform === 'web') return '网页端'
  return '—'
}

function healthBadge(status: AdminAnalyticsOverview['customers'][number]['healthStatus']) {
  if (status === 'stuck_zero') return { text: '0 点位卡住', cls: 'fmkj-ops-pill-amber' }
  if (status === 'has_error') return { text: '有报错记录', cls: 'fmkj-ops-pill-red' }
  if (status === 'low_credits') return { text: '低积分', cls: 'fmkj-ops-pill-blue' }
  return { text: '使用正常', cls: 'fmkj-ops-pill-green' }
}

function DailyTrendChart({ data }: { data: AdminAnalyticsOverview['dailyTrend'] }) {
  const maxPv = Math.max(1, ...data.map((d) => d.pv))
  const maxDl = Math.max(1, ...data.map((d) => d.downloads))
  const chartW = 720
  const chartH = 190
  const padL = 36
  const padR = 36
  const padT = 18
  const padB = 30
  const plotW = chartW - padL - padR
  const plotH = chartH - padT - padB
  const stepX = data.length > 0 ? plotW / data.length : plotW
  const barW = Math.max(6, Math.min(28, stepX * 0.56))

  const dlPoints = data
    .map((d, i) => {
      const x = padL + i * stepX + stepX / 2
      const y = padT + plotH - (d.downloads / maxDl) * (plotH - 6)
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  const labelStep = data.length > 14 ? 5 : 1

  return (
    <div style={{ width: '100%', overflowX: 'auto' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          fontSize: 12,
          color: 'var(--ops-muted)',
          marginBottom: 8,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span
            style={{
              width: 10,
              height: 10,
              borderRadius: 3,
              background: 'rgba(184, 69, 42, 0.28)',
              border: '1px solid #b8452a',
              display: 'inline-block',
            }}
          />
          每日访问量 PV（左轴）
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span
            style={{
              width: 12,
              height: 2.5,
              borderRadius: 2,
              background: '#1d4ed8',
              display: 'inline-block',
            }}
          />
          每日下载次数（右轴）
        </span>
      </div>
      <svg
        viewBox={`0 0 ${chartW} ${chartH}`}
        style={{ width: '100%', minWidth: 480, height: 'auto', display: 'block' }}
        role="img"
        aria-label="每日访问量与客户端下载量趋势图"
      >
        {[0, 0.5, 1].map((ratio) => {
          const y = padT + plotH * (1 - ratio)
          return (
            <g key={ratio}>
              <line
                x1={padL}
                x2={chartW - padR}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity={0.1}
                strokeDasharray="3 3"
              />
              <text
                x={padL - 6}
                y={y + 4}
                textAnchor="end"
                fontSize="10"
                fill="currentColor"
                fillOpacity={0.55}
              >
                {Math.round(maxPv * ratio)}
              </text>
              <text
                x={chartW - padR + 6}
                y={y + 4}
                textAnchor="start"
                fontSize="10"
                fill="#1d4ed8"
                fillOpacity={0.75}
              >
                {Math.round(maxDl * ratio)}
              </text>
            </g>
          )
        })}

        {data.map((d, i) => {
          const cx = padL + i * stepX + stepX / 2
          const h = (d.pv / maxPv) * (plotH - 6)
          const y = padT + plotH - h
          return (
            <g key={d.date}>
              <rect
                x={cx - barW / 2}
                y={y}
                width={barW}
                height={Math.max(h, d.pv > 0 ? 3 : 0)}
                rx={3}
                fill="#b8452a"
                fillOpacity={0.28}
                stroke="#b8452a"
                strokeOpacity={0.7}
                strokeWidth={1}
              >
                <title>
                  {d.date}: PV {d.pv} / UV {d.uv} / 下载 {d.downloads}
                </title>
              </rect>
              {i % labelStep === 0 || i === data.length - 1 ? (
                <text
                  x={cx}
                  y={chartH - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fill="currentColor"
                  fillOpacity={0.6}
                >
                  {d.label}
                </text>
              ) : null}
            </g>
          )
        })}

        {data.length > 1 ? (
          <polyline
            fill="none"
            stroke="#1d4ed8"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={dlPoints}
          />
        ) : null}

        {data.map((d, i) => {
          const cx = padL + i * stepX + stepX / 2
          const cy = padT + plotH - (d.downloads / maxDl) * (plotH - 6)
          return (
            <circle key={`dl-${d.date}`} cx={cx} cy={cy} r={3.2} fill="#1d4ed8">
              <title>
                {d.date}: 下载 {d.downloads} 次（Win {d.downloadsWin} / Mac {d.downloadsMac}）
              </title>
            </circle>
          )
        })}
      </svg>
    </div>
  )
}

export function OpsInsightTabs({
  data,
  activeTab,
  onTabChange,
  onlyZero,
  onToggleOnlyZero,
}: {
  data: AdminAnalyticsOverview
  activeTab: 'customers' | 'trends' | 'errors'
  onTabChange: (tab: 'customers' | 'trends' | 'errors') => void
  onlyZero: boolean
  onToggleOnlyZero: () => void
}) {
  const [customerQuery, setCustomerQuery] = useState('')
  const [errorFilter, setErrorFilter] = useState<'all' | 'client' | 'ai'>('all')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [previewImg, setPreviewImg] = useState<{ url: string; title: string } | null>(null)

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase()
    return data.customers.filter((c) => {
      if (onlyZero && c.zeroPointSheetCount === 0) return false
      if (!q) return true
      return `${c.name} ${c.emailMasked} ${c.loginMethod} ${c.appVersion ?? ''}`
        .toLowerCase()
        .includes(q)
    })
  }, [data.customers, customerQuery, onlyZero])

  const filteredSheets = useMemo(() => {
    const q = customerQuery.trim().toLowerCase()
    return data.sheetInspections.filter((sh) => {
      if (onlyZero && sh.pointCount > 0) return false
      if (!q) return true
      return `${sh.projectName} ${sh.ownerName} ${sh.sheetName}`.toLowerCase().includes(q)
    })
  }, [data.sheetInspections, customerQuery, onlyZero])

  const filteredErrors = useMemo(() => {
    if (errorFilter === 'all') return data.errorStream
    return data.errorStream.filter((e) => e.source === errorFilter)
  }, [data.errorStream, errorFilter])

  const copyError = (item: AdminErrorStreamItem) => {
    void navigator.clipboard?.writeText(item.copyText)
    setCopiedId(item.id)
    window.setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1600)
  }

  return (
    <div className="fmkj-ops-card">
      <div className="fmkj-ops-tabs" role="tablist" aria-label="运营洞察维度">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'customers'}
          className="fmkj-ops-tab"
          data-active={activeTab === 'customers'}
          onClick={() => onTabChange('customers')}
        >
          客户使用明细 ({data.customers.length})
          {data.health.zeroPointSheets > 0 ? (
            <span className="fmkj-ops-pill fmkj-ops-pill-amber">
              {data.health.zeroPointSheets} 张 0 点位
            </span>
          ) : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'trends'}
          className="fmkj-ops-tab"
          data-active={activeTab === 'trends'}
          onClick={() => onTabChange('trends')}
        >
          访问与下载趋势
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'errors'}
          className="fmkj-ops-tab"
          data-active={activeTab === 'errors'}
          onClick={() => onTabChange('errors')}
        >
          AI 与前端报错排障 ({data.errorStream.length})
          {data.health.errors24h > 0 ? (
            <span className="fmkj-ops-pill fmkj-ops-pill-red">{data.health.errors24h}</span>
          ) : null}
        </button>
      </div>

      {/* Tab 1: 客户使用明细 + 户型图缩略图预览 */}
      {activeTab === 'customers' ? (
        <div className="fmkj-ops-card-body">
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              marginBottom: 14,
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <input
                type="search"
                className="fmkj-ops-input"
                placeholder="搜索客户姓名、账号或客户端版本…"
                value={customerQuery}
                onChange={(e) => setCustomerQuery(e.target.value)}
              />
              <button
                type="button"
                className={`fmkj-ops-btn ${onlyZero ? 'fmkj-ops-btn-primary' : ''}`}
                onClick={onToggleOnlyZero}
              >
                {onlyZero
                  ? '显示全部客户与图纸'
                  : `只看 0 点位卡住客户（${data.health.zeroPointSheets}）`}
              </button>
            </div>
            <span style={{ fontSize: 12, color: 'var(--ops-muted)' }}>
              匹配 {filteredCustomers.length} 位客户 · {filteredSheets.length} 张户型图
            </span>
          </div>

          <div className="fmkj-ops-table-wrap">
            <table className="fmkj-ops-table">
              <thead>
                <tr>
                  <th>客户与登录方式</th>
                  <th>终端与版本</th>
                  <th className="fmkj-ops-num">项目 / 图纸</th>
                  <th className="fmkj-ops-num">总点位</th>
                  <th className="fmkj-ops-num">报价 / 合同</th>
                  <th className="fmkj-ops-num">剩余 / 消耗积分</th>
                  <th>体验状态</th>
                  <th className="fmkj-ops-num">最近活跃</th>
                </tr>
              </thead>
              <tbody>
                {filteredCustomers.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      style={{
                        textAlign: 'center',
                        padding: '26px 12px',
                        color: 'var(--ops-muted)',
                      }}
                    >
                      暂无匹配的客户记录
                    </td>
                  </tr>
                ) : (
                  filteredCustomers.slice(0, 40).map((c) => {
                    const badge = healthBadge(c.healthStatus)
                    return (
                      <tr key={c.userId}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{c.name}</div>
                          <div
                            style={{
                              fontSize: 11.5,
                              color: 'var(--ops-muted)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              marginTop: 2,
                            }}
                          >
                            <span>{c.emailMasked || '成员账号'}</span>
                            <span className="fmkj-ops-pill fmkj-ops-pill-neutral">
                              {c.loginMethod}
                            </span>
                          </div>
                        </td>
                        <td>
                          <div>{platformLabel(c.platform)}</div>
                          {c.appVersion ? (
                            <div style={{ fontSize: 11, color: 'var(--ops-muted)' }}>
                              v{c.appVersion}
                            </div>
                          ) : null}
                        </td>
                        <td className="fmkj-ops-num">
                          {c.projectCount} 项目 / {c.sheetCount} 图
                        </td>
                        <td className="fmkj-ops-num">
                          <strong>{c.pointCount}</strong>
                          {c.zeroPointSheetCount > 0 ? (
                            <span
                              style={{
                                marginLeft: 5,
                                color: 'var(--ops-amber)',
                                fontSize: 11,
                                fontWeight: 600,
                              }}
                            >
                              ({c.zeroPointSheetCount} 空图)
                            </span>
                          ) : null}
                        </td>
                        <td className="fmkj-ops-num">
                          {c.quoteCount} / {c.contractCount}
                        </td>
                        <td className="fmkj-ops-num">
                          <span
                            style={{
                              fontWeight: 600,
                              color: c.aiCredits < 5 ? 'var(--ops-red)' : undefined,
                            }}
                          >
                            {c.aiCredits}
                          </span>{' '}
                          <span style={{ color: 'var(--ops-muted)' }}>/ {c.creditsConsumed}</span>
                        </td>
                        <td>
                          <span className={`fmkj-ops-pill ${badge.cls}`}>{badge.text}</span>
                        </td>
                        <td className="fmkj-ops-num" style={{ color: 'var(--ops-muted)' }}>
                          {formatShortTime(c.lastActiveAt)}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* 户型图缩略图复盘网格（整合原 /settings/reports 诊断能力） */}
          <div style={{ marginTop: 20 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
              客户户型图缩略图排查（点击缩略图放大核查原图）
            </div>
            {filteredSheets.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--ops-muted)', padding: '12px 0' }}>
                暂无符合条件的客户户型图。
              </div>
            ) : (
              <div className="fmkj-ops-sheets-grid">
                {filteredSheets.slice(0, 12).map((sh) => (
                  <div key={sh.id} className="fmkj-ops-sheet-card">
                    <div style={{ display: 'flex', gap: 10 }}>
                      <button
                        type="button"
                        className="fmkj-ops-thumb-btn"
                        aria-label={`预览户型图 ${sh.sheetName}`}
                        onClick={() =>
                          setPreviewImg({
                            url: sh.url,
                            title: `${sh.projectName} · ${sh.sheetName}`,
                          })
                        }
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={sh.url} alt={sh.sheetName} />
                      </button>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontWeight: 600,
                            fontSize: 12.5,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {sh.projectName}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--ops-muted)', marginTop: 2 }}>
                          {sh.ownerName} · {sh.sheetName}
                        </div>
                        <div
                          style={{
                            marginTop: 6,
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: 6,
                            fontSize: 11.5,
                          }}
                        >
                          <span
                            className={`fmkj-ops-pill ${sh.pointCount === 0 ? 'fmkj-ops-pill-amber' : 'fmkj-ops-pill-green'}`}
                          >
                            {sh.pointCount} 点位
                          </span>
                          <span style={{ color: 'var(--ops-muted)' }}>
                            开关 {sh.switchCount} · 灯具 {sh.lightCount}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: 11.5,
                        color: 'var(--ops-muted)',
                        borderTop: '1px solid var(--ops-border)',
                        paddingTop: 8,
                      }}
                    >
                      <span>{formatShortTime(sh.updatedAt)}</span>
                      <a
                        href={`/projects/${sh.projectId}/point-map`}
                        style={{
                          color: 'var(--ops-accent)',
                          fontWeight: 600,
                          textDecoration: 'none',
                        }}
                      >
                        去点位图排查 →
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Tab 2: 访问与下载趋势 */}
      {activeTab === 'trends' ? (
        <div
          className="fmkj-ops-card-body"
          style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
        >
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 4 }}>
              每日访问量与桌面端下载对比趋势（近 {data.dailyTrend.length} 天）
            </div>
            <DailyTrendChart data={data.dailyTrend} />
          </div>

          <div className="fmkj-ops-two-col">
            <div className="fmkj-ops-card">
              <div className="fmkj-ops-card-head">
                <div>
                  <h4 className="fmkj-ops-card-title">热门页面 Top 排行</h4>
                  <p className="fmkj-ops-card-desc">已自动过滤爬虫与 /admin 自身流量</p>
                </div>
              </div>
              <div
                className="fmkj-ops-card-body"
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                {data.traffic.topPages.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--ops-muted)' }}>
                    当前周期暂无访问记录
                  </div>
                ) : (
                  data.traffic.topPages.map((p) => (
                    <div key={p.path} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: 12.5,
                          gap: 8,
                        }}
                      >
                        <span style={{ fontWeight: 600 }}>
                          {p.label}{' '}
                          <code style={{ fontSize: 11, color: 'var(--ops-muted)' }}>{p.path}</code>
                        </span>
                        <span style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                          <strong>{p.pv}</strong> PV · {p.uv} UV ({p.sharePct}%)
                        </span>
                      </div>
                      <div className="fmkj-ops-bar-track">
                        <div
                          className="fmkj-ops-bar-fill"
                          style={{ width: `${Math.max(4, p.sharePct)}%` }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="fmkj-ops-card">
              <div className="fmkj-ops-card-head">
                <div>
                  <h4 className="fmkj-ops-card-title">桌面客户端下载渠道分布</h4>
                  <p className="fmkj-ops-card-desc">按 Windows / macOS Apple / macOS Intel 分拆</p>
                </div>
              </div>
              <div
                className="fmkj-ops-card-body"
                style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
              >
                {data.downloads.channels.map((ch) => (
                  <div key={ch.target} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div
                      style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}
                    >
                      <span style={{ fontWeight: 600 }}>{ch.label}</span>
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                        <strong>{ch.count}</strong> 次 ({ch.sharePct}%)
                      </span>
                    </div>
                    <div className="fmkj-ops-bar-track">
                      <div
                        className="fmkj-ops-bar-fill"
                        style={{
                          width: `${ch.count > 0 ? Math.max(5, ch.sharePct) : 0}%`,
                          background: ch.target === 'win-nsis' ? '#1d4ed8' : '#b8452a',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Tab 3: AI 与前端报错排障流水 */}
      {activeTab === 'errors' ? (
        <div
          className="fmkj-ops-card-body"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div className="fmkj-ops-seg">
              {(
                [
                  ['all', `全部异常 (${data.errorStream.length})`],
                  [
                    'client',
                    `前端/桌面端 (${data.errorStream.filter((e) => e.source === 'client').length})`,
                  ],
                  ['ai', `AI 服务 (${data.errorStream.filter((e) => e.source === 'ai').length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="fmkj-ops-seg-btn"
                  data-active={errorFilter === key}
                  onClick={() => setErrorFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <span style={{ fontSize: 12, color: 'var(--ops-muted)' }}>
              所有日志已自动脱敏（剥离邮箱/手机号/令牌/明文 IP），支持一键复制排障
            </span>
          </div>

          {filteredErrors.length === 0 ? (
            <div
              style={{
                padding: '28px 16px',
                textAlign: 'center',
                borderRadius: 10,
                background: 'var(--ops-surface-muted)',
                fontSize: 13,
                color: 'var(--ops-muted)',
              }}
            >
              当前时间范围内没有捕获到 AI 或前端异常日志，系统运行稳定。
            </div>
          ) : (
            <div className="fmkj-ops-err-list">
              {filteredErrors.map((err) => (
                <div key={err.id} className="fmkj-ops-err-item">
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span
                        className={`fmkj-ops-pill ${err.source === 'ai' ? 'fmkj-ops-pill-amber' : 'fmkj-ops-pill-red'}`}
                      >
                        {err.source === 'ai' ? 'AI 异常' : '前端异常'}
                      </span>
                      <strong style={{ fontSize: 13 }}>{err.title}</strong>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
                      <span style={{ color: 'var(--ops-muted)' }}>
                        {formatShortTime(err.createdAt)}
                      </span>
                      <button type="button" className="fmkj-ops-btn" onClick={() => copyError(err)}>
                        {copiedId === err.id ? '已复制脱敏日志 ✓' : '复制脱敏日志'}
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: 12.5, lineHeight: 1.5 }}>{err.summary}</div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: 'var(--ops-muted)',
                      display: 'flex',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span>触发方：{err.actorLabel}</span>
                    {err.platform ? (
                      <span>
                        终端：{platformLabel(err.platform)}
                        {err.appVersion ? ` v${err.appVersion}` : ''}
                      </span>
                    ) : null}
                    {err.modelName ? <span>模型：{err.modelName}</span> : null}
                  </div>
                </div>
              ))}
            </div>
          )}

          {data.modelStats.length > 0 ? (
            <div className="fmkj-ops-card" style={{ marginTop: 4 }}>
              <div className="fmkj-ops-card-head">
                <h4 className="fmkj-ops-card-title">AI 模型调用分布</h4>
              </div>
              <div
                className="fmkj-ops-card-body"
                style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}
              >
                {data.modelStats.map((m) => (
                  <span key={m.model} className="fmkj-ops-pill fmkj-ops-pill-neutral">
                    {m.model}：{m.calls} 次（{m.credits} 积分）
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 户型图原图放大弹窗 */}
      {previewImg ? (
        <div
          className="fmkj-ops-modal"
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewImg(null)}
        >
          <div className="fmkj-ops-modal-box" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 16px',
                borderBottom: '1px solid var(--ops-border)',
                fontWeight: 600,
              }}
            >
              <span>{previewImg.title}</span>
              <button type="button" className="fmkj-ops-btn" onClick={() => setPreviewImg(null)}>
                关闭
              </button>
            </div>
            <div
              style={{
                padding: 16,
                overflow: 'auto',
                textAlign: 'center',
                background: 'var(--ops-surface-muted)',
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewImg.url}
                alt={previewImg.title}
                style={{ maxWidth: '100%', maxHeight: '75vh', borderRadius: 8, background: '#fff' }}
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
