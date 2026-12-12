'use client'

import type { AdminAnalyticsOverview } from '@/lib/admin-analytics'

function formatDurationMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '暂无样本'
  if (ms < 1000) return `${ms} ms`
  return `${(ms / 1000).toFixed(1)} s`
}

export function OpsKpiGrid({
  data,
  onJumpToTab,
}: {
  data: AdminAnalyticsOverview
  onJumpToTab: (tab: 'customers' | 'trends' | 'errors', opts?: { onlyZero?: boolean }) => void
}) {
  const { online, traffic, downloads, users, funnel, health } = data
  const topPage = traffic.topPages[0]
  const hasHealthAlert = health.errors24h > 0 || health.zeroPointSheets > 0

  return (
    <div className="fmkj-ops-kpi-grid">
      {/* 1. 当前实时在线人数 */}
      <div className="fmkj-ops-kpi">
        <div className="fmkj-ops-kpi-top">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span className="fmkj-ops-dot" aria-hidden />
            当前实时在线人数
          </span>
          <span className="fmkj-ops-pill fmkj-ops-pill-green">近 5 分钟</span>
        </div>
        <div className="fmkj-ops-kpi-main">
          <span>{online.total}</span>
          <span className="fmkj-ops-kpi-unit">人在线</span>
        </div>
        <div className="fmkj-ops-kpi-foot">
          <span>
            网页端 <strong>{online.web}</strong> ({online.webPct}%)
          </span>
          <span>
            桌面端 <strong>{online.desktop}</strong> ({online.desktopPct}%)
          </span>
        </div>
      </div>

      {/* 2. 网站访问量 PV / UV */}
      <div
        className="fmkj-ops-kpi"
        onClick={() => onJumpToTab('trends')}
        style={{ cursor: 'pointer' }}
      >
        <div className="fmkj-ops-kpi-top">
          <span>网站访问量（PV / UV）</span>
          <span className="fmkj-ops-pill fmkj-ops-pill-blue">{data.rangeLabel}</span>
        </div>
        <div className="fmkj-ops-kpi-main">
          <span>{traffic.pv}</span>
          <span className="fmkj-ops-kpi-unit">PV · {traffic.uv} UV</span>
        </div>
        <div className="fmkj-ops-kpi-foot">
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              maxWidth: '100%',
            }}
          >
            最热：{topPage ? `${topPage.label} (${topPage.pv})` : '等待访问数据'}
          </span>
        </div>
      </div>

      {/* 3. 客户端下载次数 */}
      <div
        className="fmkj-ops-kpi"
        onClick={() => onJumpToTab('trends')}
        style={{ cursor: 'pointer' }}
      >
        <div className="fmkj-ops-kpi-top">
          <span>客户端下载次数</span>
          <span className="fmkj-ops-pill fmkj-ops-pill-neutral">Win / Mac</span>
        </div>
        <div className="fmkj-ops-kpi-main">
          <span>{downloads.total}</span>
          <span className="fmkj-ops-kpi-unit">次下载</span>
        </div>
        <div className="fmkj-ops-kpi-foot">
          <span>
            Windows <strong>{downloads.windows}</strong>
          </span>
          <span>
            macOS <strong>{downloads.mac}</strong>
            {downloads.mac > 0 ? ` (M:${downloads.macArm64} / I:${downloads.macX64})` : ''}
          </span>
        </div>
      </div>

      {/* 4. 注册与活跃客户 */}
      <div
        className="fmkj-ops-kpi"
        onClick={() => onJumpToTab('customers')}
        style={{ cursor: 'pointer' }}
      >
        <div className="fmkj-ops-kpi-top">
          <span>注册与活跃客户</span>
          <span className="fmkj-ops-pill fmkj-ops-pill-neutral">新增 +{users.newInRange}</span>
        </div>
        <div className="fmkj-ops-kpi-main">
          <span>{users.total}</span>
          <span className="fmkj-ops-kpi-unit">总成员 · {users.activeInRange} 活跃</span>
        </div>
        <div className="fmkj-ops-kpi-foot">
          <span>
            微信 <strong>{users.wechatUsers}</strong>
          </span>
          <span>
            邮箱 <strong>{users.emailUsers}</strong>
          </span>
        </div>
      </div>

      {/* 5. 核心体验漏斗转化 */}
      <div className="fmkj-ops-kpi">
        <div className="fmkj-ops-kpi-top">
          <span>核心体验漏斗转化</span>
          <span className="fmkj-ops-pill fmkj-ops-pill-amber">6 步链路</span>
        </div>
        <div className="fmkj-ops-kpi-main">
          <span>{funnel.overallConversionPct}%</span>
          <span className="fmkj-ops-kpi-unit">传图 → 分享</span>
        </div>
        <div className="fmkj-ops-kpi-foot">
          {funnel.biggestDrop ? (
            <span style={{ color: 'var(--ops-accent)', fontWeight: 600 }}>
              流失最高：{funnel.biggestDrop.fromLabel} → {funnel.biggestDrop.toLabel} (-
              {funnel.biggestDrop.dropPct}%)
            </span>
          ) : (
            <span>各环节暂未出现明显流失</span>
          )}
        </div>
      </div>

      {/* 6. 体验健康度与 0 点位告警 */}
      <div
        className="fmkj-ops-kpi"
        onClick={() =>
          onJumpToTab(health.errors24h > 0 ? 'errors' : 'customers', {
            onlyZero: health.errors24h === 0 && health.zeroPointSheets > 0,
          })
        }
        style={{ cursor: 'pointer' }}
      >
        <div className="fmkj-ops-kpi-top">
          <span>体验健康度与告警</span>
          <span
            className={`fmkj-ops-pill ${hasHealthAlert ? 'fmkj-ops-pill-red' : 'fmkj-ops-pill-green'}`}
          >
            {hasHealthAlert ? '需关注' : '运行健康'}
          </span>
        </div>
        <div className="fmkj-ops-kpi-main">
          <span>{health.aiSuccessRatePct !== null ? `${health.aiSuccessRatePct}%` : '—'}</span>
          <span className="fmkj-ops-kpi-unit">
            AI 成功率 · 3D {formatDurationMs(health.median3dLoadMs)}
          </span>
        </div>
        <div className="fmkj-ops-kpi-foot">
          <span>
            近 24h 报错{' '}
            <strong style={{ color: health.errors24h > 0 ? 'var(--ops-red)' : undefined }}>
              {health.errors24h}
            </strong>
          </span>
          <span>
            0 点位卡住{' '}
            <strong style={{ color: health.zeroPointSheets > 0 ? 'var(--ops-amber)' : undefined }}>
              {health.zeroPointSheets} 张
            </strong>
          </span>
        </div>
      </div>
    </div>
  )
}

export function OpsFunnelStrip({ funnel }: { funnel: AdminAnalyticsOverview['funnel'] }) {
  return (
    <div className="fmkj-ops-card">
      <div className="fmkj-ops-card-head">
        <div>
          <h3 className="fmkj-ops-card-title">
            核心客户体验漏斗（传图 → 规范复刻 → 点位 → 3D → 报价 → 分享）
          </h3>
          <p className="fmkj-ops-card-desc">
            融合真实项目库进度与前台体验事件，标红步骤表示当前环节环比流失最高，优先安排产品打磨。
          </p>
        </div>
        {funnel.biggestDrop ? (
          <span className="fmkj-ops-pill fmkj-ops-pill-red">
            重点瓶颈：{funnel.biggestDrop.fromLabel} → {funnel.biggestDrop.toLabel}（流失{' '}
            {funnel.biggestDrop.dropPct}%）
          </span>
        ) : (
          <span className="fmkj-ops-pill fmkj-ops-pill-green">漏斗通畅</span>
        )}
      </div>
      <div className="fmkj-ops-card-body">
        <div className="fmkj-ops-funnel-grid">
          {funnel.stages.map((st, idx) => {
            const isBiggestDrop =
              funnel.biggestDrop !== null && st.label === funnel.biggestDrop.toLabel
            return (
              <div
                key={st.key}
                className="fmkj-ops-funnel-step"
                data-drop={isBiggestDrop ? 'true' : 'false'}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
                  <span style={{ color: 'var(--ops-muted)', fontWeight: 600 }}>
                    0{idx + 1} · {st.label}
                  </span>
                  {idx > 0 ? (
                    <span
                      style={{
                        color: isBiggestDrop ? 'var(--ops-accent)' : 'var(--ops-muted)',
                        fontWeight: 600,
                      }}
                    >
                      {st.stepConversionPct}%
                    </span>
                  ) : null}
                </div>
                <div style={{ fontSize: 22, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                  {st.count}
                </div>
                <div className="fmkj-ops-bar-track">
                  <div
                    className="fmkj-ops-bar-fill"
                    style={{ width: `${Math.max(st.count > 0 ? 6 : 0, st.rateFromStartPct)}%` }}
                  />
                </div>
                <div style={{ fontSize: 11, color: 'var(--ops-muted)' }}>
                  占起点 {st.rateFromStartPct}%{st.dropPct > 0 ? ` · 流失 ${st.dropPct}%` : ''}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

const QUICK_LINKS = [
  {
    title: '成员账号',
    desc: '查看成员、停用或核对积分余额',
    href: '/admin/collections/users',
    tag: '运营与账号',
  },
  {
    title: '积分兑换码',
    desc: '批量签发或核销活动/充值兑换码',
    href: '/admin/collections/redemption-codes',
    tag: '运营与账号',
  },
  {
    title: '产品库',
    desc: '维护设备 SKU、参考价与品牌分类',
    href: '/admin/collections/products',
    tag: '产品与模板',
  },
  {
    title: '方案模板',
    desc: '管理业主提案主题、版式与排序',
    href: '/admin/collections/proposal-templates',
    tag: '产品与模板',
  },
  {
    title: 'AI 模型配置',
    desc: '切换文本/视觉主力模型与渠道连通性',
    href: '/admin/globals/ai-settings',
    tag: '系统与 AI',
  },
] as const

export function OpsQuickActions() {
  return (
    <div className="fmkj-ops-card">
      <div className="fmkj-ops-card-head">
        <div>
          <h3 className="fmkj-ops-card-title">高频运营快捷入口</h3>
          <p className="fmkj-ops-card-desc">
            已隐藏 18 张底层/低频杂表（数据与业务接口 100%
            保留），左侧主菜单与下方卡片仅保留核心高频运营能力。
          </p>
        </div>
      </div>
      <div className="fmkj-ops-card-body">
        <div className="fmkj-ops-quick-grid">
          {QUICK_LINKS.map((item) => (
            <a key={item.href} href={item.href} className="fmkj-ops-quick-card">
              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--ops-accent)' }}>
                {item.tag}
              </span>
              <span style={{ fontSize: 14, fontWeight: 700 }}>{item.title} →</span>
              <span style={{ fontSize: 12, color: 'var(--ops-muted)', lineHeight: 1.45 }}>
                {item.desc}
              </span>
            </a>
          ))}
        </div>
      </div>
    </div>
  )
}
