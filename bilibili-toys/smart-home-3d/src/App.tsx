import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

type PlanId = 'reference_residence_110' | 'villa_garage_180'
type EcoStyle = 'mihome' | 'applehome' | 'ha'
type MoodTheme = 'sunny' | 'sunset' | 'night'
type QuestId = 'home' | 'cinema' | 'corridor' | 'sleep'

interface QuestDef {
  id: QuestId
  title: string
  subtitle: string
  badge: string
}

const PLAN_OPTIONS: ReadonlyArray<{ id: PlanId; label: string; desc: string }> = [
  { id: 'reference_residence_110', label: '110㎡ 现代三居', desc: '全屋无主灯 · 岛台客餐' },
  { id: 'villa_garage_180', label: '180㎡ 独栋别墅', desc: '双车位车库 · 人车家联动' },
]

const ECO_OPTIONS: ReadonlyArray<{ id: EcoStyle; label: string }> = [
  { id: 'mihome', label: '米家' },
  { id: 'applehome', label: 'Apple Home' },
  { id: 'ha', label: 'HA' },
]

const MOOD_OPTIONS: ReadonlyArray<{ id: MoodTheme; label: string }> = [
  { id: 'sunny', label: '日间' },
  { id: 'sunset', label: '黄昏' },
  { id: 'night', label: '夜色' },
]

const QUESTS: readonly QuestDef[] = [
  {
    id: 'home',
    title: '归家欢迎模式',
    subtitle: '门锁开启 · 客餐暖光与窗帘联动打开',
    badge: '归家迎宾',
  },
  {
    id: 'cinema',
    title: '家庭影院模式',
    subtitle: '主灯柔灭 · 窗帘闭拢 · 巨幕与灯带亮起',
    badge: '影院沉浸',
  },
  {
    id: 'corridor',
    title: '过道微光感应',
    subtitle: '人来灯亮 · 踢脚线柔光夜间引路',
    badge: '感应守护',
  },
  {
    id: 'sleep',
    title: '一键睡眠节能',
    subtitle: '全屋熄灯节能 · 居家安防自动布防',
    badge: '节能安眠',
  },
]

const STORAGE_ECO_KEY = 'eevee_smart_panel_style'

function renderTrophyPosterPng(opts: {
  planLabel: string
  ecoLabel: string
  completedCount: number
  elapsedSec: number
}): string {
  const w = 880
  const h = 1040
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!

  const bg = ctx.createLinearGradient(0, 0, w, h)
  bg.addColorStop(0, '#090d16')
  bg.addColorStop(1, '#172033')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)

  // 光晕
  const glow = ctx.createRadialGradient(w / 2, 260, 20, w / 2, 260, 340)
  glow.addColorStop(0, 'rgba(245, 158, 11, 0.3)')
  glow.addColorStop(1, 'rgba(245, 158, 11, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, w, h)

  // 外框卡片
  ctx.strokeStyle = 'rgba(252, 211, 77, 0.35)'
  ctx.lineWidth = 2
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)'
  ctx.beginPath()
  ctx.roundRect(54, 54, w - 108, h - 108, 30)
  ctx.fill()
  ctx.stroke()

  // 徽章
  ctx.fillStyle = '#f59e0b'
  ctx.beginPath()
  ctx.roundRect(w / 2 - 58, 120, 116, 116, 28)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.font = '800 54px "PingFang SC", sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('智', w / 2, 196)

  ctx.fillStyle = '#fcd34d'
  ctx.font = '600 22px "PingFang SC", sans-serif'
  ctx.fillText('全屋智能 3D 样板间 · 全任务通关', w / 2, 294)

  ctx.fillStyle = '#ffffff'
  ctx.font = '800 48px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText('全屋智能生活家', w / 2, 362)

  ctx.fillStyle = '#94a3b8'
  ctx.font = '400 22px "PingFang SC", sans-serif'
  ctx.fillText(
    `探索户型：${opts.planLabel} · 控制生态：${opts.ecoLabel} · 用时 ${opts.elapsedSec}s`,
    w / 2,
    414,
  )

  // 四项打卡清单
  QUESTS.forEach((q, idx) => {
    const y = 480 + idx * 96
    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)'
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.38)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.roundRect(114, y, w - 228, 74, 16)
    ctx.fill()
    ctx.stroke()

    ctx.textAlign = 'left'
    ctx.fillStyle = '#34d399'
    ctx.font = '800 24px system-ui, sans-serif'
    ctx.fillText('✓', 142, y + 46)

    ctx.fillStyle = '#f8fafc'
    ctx.font = '700 24px "PingFang SC", sans-serif'
    ctx.fillText(q.title, 184, y + 36)

    ctx.fillStyle = '#94a3b8'
    ctx.font = '400 18px "PingFang SC", sans-serif'
    ctx.fillText(q.subtitle, 184, y + 61)
  })

  ctx.textAlign = 'center'
  ctx.fillStyle = '#64748b'
  ctx.font = '400 19px "PingFang SC", sans-serif'
  ctx.fillText(`离线 3D 样板间互动模拟器 · 已点亮 ${opts.completedCount}/4 项智能场景`, w / 2, 938)
  return canvas.toDataURL('image/png')
}

export function App() {
  const [planId, setPlanId] = useState<PlanId>('reference_residence_110')
  const [ecoStyle, setEcoStyle] = useState<EcoStyle>('mihome')
  const [mood, setMood] = useState<MoodTheme>('night')
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d')
  const [smartPanelOpen, setSmartPanelOpen] = useState(true)
  const [tourActive, setTourActive] = useState(false)
  const [tourActTitle, setTourActTitle] = useState<string>('')
  const [questOpen, setQuestOpen] = useState(true)
  const [completed, setCompleted] = useState<Set<QuestId>>(() => new Set())
  const [trophyOpen, setTrophyOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const startTimeRef = useRef<number>(Date.now())
  const toastTimerRef = useRef<number | null>(null)
  const trophyShownRef = useRef(false)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800)
  }, [])

  const postToEngine = useCallback((payload: Record<string, unknown>) => {
    iframeRef.current?.contentWindow?.postMessage({ protocol: '1.0', ...payload }, '*')
  }, [])

  const completeQuest = useCallback(
    (id: QuestId, customToast?: string) => {
      setCompleted((prev) => {
        if (prev.has(id)) return prev
        const next = new Set(prev)
        next.add(id)
        if (next.size === QUESTS.length && !trophyShownRef.current) {
          trophyShownRef.current = true
          window.setTimeout(() => setTrophyOpen(true), 450)
        }
        return next
      })
      if (customToast) showToast(customToast)
    },
    [showToast],
  )

  const syncEcoIntoIframe = useCallback(
    (nextEco: EcoStyle) => {
      try {
        window.localStorage.setItem(STORAGE_ECO_KEY, nextEco)
      } catch {}
      setEcoStyle(nextEco)
      postToEngine({ kind: 'eevee:set_smart_panel_open', open: true })
      setSmartPanelOpen(true)
      try {
        const doc = iframeRef.current?.contentDocument
        const btn = doc?.querySelector<HTMLButtonElement>(`button[data-eco-option="${nextEco}"]`)
        btn?.click()
      } catch {}
    },
    [postToEngine],
  )

  // 监听来自 twin-3d 引擎的实时事件（6 幕漫游进度 + 面板开关）
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data as Record<string, unknown> | null
      if (!data || typeof data !== 'object' || typeof data.kind !== 'string') return
      if (data.kind === 'twin:ready') {
        syncEcoIntoIframe(ecoStyle)
      } else if (data.kind === 'eevee:smart_panel_state' && typeof data.open === 'boolean') {
        setSmartPanelOpen(data.open)
      } else if (data.kind === 'twin:first_person_tour_state') {
        const active = Boolean(data.active)
        setTourActive(active)
        if (active && typeof data.actTitle === 'string') {
          setTourActTitle(data.actTitle)
        } else if (!active) {
          setTourActTitle('')
        }
        const actIndex = typeof data.actIndex === 'number' ? data.actIndex : -1
        if (active && actIndex === 1) completeQuest('home', '打卡 1/4：归家欢迎已触发')
        if (active && actIndex === 2) completeQuest('cinema', '打卡 2/4：家庭影院已开启')
        if (active && actIndex === 3) completeQuest('corridor', '打卡 3/4：过道微光感应已点亮')
        if (active && actIndex === 5) completeQuest('sleep', '打卡 4/4：睡眠节能已启动')
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [completeQuest, ecoStyle, syncEcoIntoIframe])

  const handleTriggerQuest = useCallback(
    (q: QuestDef) => {
      if (q.id === 'home') {
        setMood('sunset')
        postToEngine({ kind: 'eevee:set_theme', theme: 'sunset', solarHour: 18.2 })
        postToEngine({ kind: 'eevee:apply_scene', sceneId: 'home' })
        completeQuest('home', '已触发「归家欢迎」：客餐暖光与窗帘同步开启')
      } else if (q.id === 'cinema') {
        setMood('night')
        postToEngine({ kind: 'eevee:set_theme', theme: 'night', solarHour: 21.5 })
        postToEngine({ kind: 'eevee:apply_scene', sceneId: 'cinema' })
        completeQuest('cinema', '已触发「家庭影院」：主灯柔灭 · 巨幕与背墙灯带点亮')
      } else if (q.id === 'corridor') {
        setMood('night')
        postToEngine({ kind: 'eevee:set_theme', theme: 'night', solarHour: 22.5 })
        postToEngine({ kind: 'eevee:apply_scene', sceneId: 'soft_glow' })
        postToEngine({
          kind: 'eevee:state_patch',
          commands: [{ type: 'baseboard', on: true, brightness: 78 }],
        })
        completeQuest('corridor', '已触发「过道感应」：踢脚线柔光自动点亮引路')
      } else if (q.id === 'sleep') {
        setMood('night')
        postToEngine({ kind: 'eevee:set_theme', theme: 'night', solarHour: 23.5 })
        postToEngine({ kind: 'eevee:apply_scene', sceneId: 'night' })
        postToEngine({
          kind: 'eevee:state_patch',
          commands: [{ type: 'security.arm', armMode: 'home_armed' }],
        })
        completeQuest('sleep', '已触发「睡眠节能」：全屋熄灯节能 + 居家安防布防')
      }
    },
    [completeQuest, postToEngine],
  )

  const handleToggleTour = useCallback(() => {
    if (tourActive) {
      postToEngine({ kind: 'eevee:first_person_tour', action: 'stop' })
      setTourActive(false)
      setTourActTitle('')
      showToast('已退出第一人称漫游，恢复自由视角')
    } else {
      postToEngine({ kind: 'eevee:first_person_tour', action: 'start' })
      setTourActive(true)
      showToast('启动第一人称 6 幕实景漫游…')
    }
  }, [tourActive, postToEngine, showToast])

  const handleSwitchMood = useCallback(
    (next: MoodTheme) => {
      setMood(next)
      const hour = next === 'sunny' ? 11.5 : next === 'sunset' ? 17.8 : 21.5
      postToEngine({ kind: 'eevee:set_theme', theme: next, solarHour: hour })
    },
    [postToEngine],
  )

  const handleToggleViewMode = useCallback(() => {
    const next = viewMode === '3d' ? '2d' : '3d'
    setViewMode(next)
    postToEngine({ kind: 'eevee:set_view_mode', viewMode: next, animate: true })
  }, [viewMode, postToEngine])

  const handleDownloadTrophy = useCallback(() => {
    const planLabel = PLAN_OPTIONS.find((p) => p.id === planId)?.label ?? '110㎡ 现代三居'
    const ecoLabel = ECO_OPTIONS.find((e) => e.id === ecoStyle)?.label ?? '米家'
    const elapsedSec = Math.max(5, Math.round((Date.now() - startTimeRef.current) / 1000))
    const dataUrl = renderTrophyPosterPng({
      planLabel,
      ecoLabel,
      completedCount: completed.size,
      elapsedSec,
    })
    const a = document.createElement('a')
    a.href = dataUrl
    a.download = `全屋智能生活家称号卡-${completed.size}of4.png`
    document.body.appendChild(a)
    a.click()
    a.remove()
    showToast('称号卡 PNG 已保存到本地！')
  }, [planId, ecoStyle, completed.size, showToast])

  const iframeSrc = useMemo(
    () => `./engine/index.html?plan=${planId}&embed=share&hud=frameless&intro=0`,
    [planId],
  )

  const allDone = completed.size === QUESTS.length

  return (
    <div className="stage-root" data-testid="smart-home-3d-toy-root">
      <iframe
        key={planId}
        ref={iframeRef}
        src={iframeSrc}
        title="全屋智能 3D 样板间"
        className="engine-frame"
        allow="fullscreen"
      />

      {/* 顶部极简控制栏 */}
      <header className="top-dock">
        <div className="dock-cluster">
          <div className="glass-pill title-pill">
            <span className="title-dot" aria-hidden="true" />
            <span>全屋智能 3D 样板间</span>
          </div>

          <div className="glass-pill" role="tablist" aria-label="户型切换">
            {PLAN_OPTIONS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={planId === p.id}
                data-testid={`plan-${p.id}`}
                className={`seg-btn ${planId === p.id ? 'active' : ''}`}
                onClick={() => {
                  setPlanId(p.id)
                  setTourActive(false)
                  setTourActTitle('')
                  setViewMode('3d')
                  showToast(`已切换至「${p.label}」· ${p.desc}`)
                }}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="glass-pill" role="tablist" aria-label="智控生态切换">
            {ECO_OPTIONS.map((eco) => (
              <button
                key={eco.id}
                type="button"
                role="tab"
                aria-selected={ecoStyle === eco.id}
                data-testid={`eco-${eco.id}`}
                className={`seg-btn ${ecoStyle === eco.id ? 'active' : ''}`}
                onClick={() => {
                  syncEcoIntoIframe(eco.id)
                  showToast(`手机实控已切至「${eco.label}」生态`)
                }}
              >
                {eco.label}
              </button>
            ))}
          </div>
        </div>

        <div className="dock-cluster">
          <div className="glass-pill" role="group" aria-label="光影时段">
            {MOOD_OPTIONS.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`seg-btn ${mood === m.id ? 'active' : ''}`}
                onClick={() => handleSwitchMood(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button type="button" className="action-btn" onClick={handleToggleViewMode}>
            {viewMode === '3d' ? '切 2D 平面' : '切 3D 立体'}
          </button>

          <button
            type="button"
            className="action-btn"
            onClick={() => {
              const next = !smartPanelOpen
              setSmartPanelOpen(next)
              postToEngine({ kind: 'eevee:set_smart_panel_open', open: next })
            }}
          >
            {smartPanelOpen ? '收起手机面板' : '展开手机面板'}
          </button>

          <button
            type="button"
            className="action-btn primary"
            data-testid="toggle-tour-btn"
            onClick={handleToggleTour}
          >
            {tourActive ? '退出 6 幕漫游' : '第一人称 6 幕漫游'}
          </button>
        </div>
      </header>

      {toast || tourActTitle ? (
        <div className="live-toast" role="status">
          {toast ?? `漫游进行中 · ${tourActTitle}`}
        </div>
      ) : null}

      {/* 左下角轻量智能打卡任务卡 */}
      <aside className="quest-dock" aria-label="全屋智能打卡任务">
        <div className="quest-head">
          <div className="quest-head-title">
            <span>智能生活打卡任务</span>
            <span
              className={`quest-progress-pill ${allDone ? 'done' : ''}`}
              data-testid="quest-progress"
            >
              {completed.size}/{QUESTS.length}
            </span>
          </div>
          <button
            type="button"
            className="quest-toggle-btn"
            onClick={() => setQuestOpen((v) => !v)}
          >
            {questOpen ? '收起' : '展开'}
          </button>
        </div>

        {questOpen ? (
          <div className="quest-list">
            {QUESTS.map((q) => {
              const done = completed.has(q.id)
              return (
                <button
                  key={q.id}
                  type="button"
                  data-testid={`quest-${q.id}`}
                  className={`quest-item ${done ? 'done' : ''}`}
                  onClick={() => handleTriggerQuest(q)}
                >
                  <span className="quest-check" aria-hidden="true">
                    {done ? '✓' : ''}
                  </span>
                  <div>
                    <div className="quest-text-title">{q.title}</div>
                    <div className="quest-text-sub">{q.subtitle}</div>
                  </div>
                </button>
              )
            })}
            {allDone ? (
              <button
                type="button"
                className="quest-cta"
                data-testid="open-trophy-btn"
                onClick={() => setTrophyOpen(true)}
              >
                查看「全屋智能生活家」称号卡
              </button>
            ) : null}
          </div>
        ) : null}
      </aside>

      {/* 全任务通关称号卡弹窗 */}
      {trophyOpen ? (
        <div
          className="trophy-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="全屋智能生活家称号卡"
          data-testid="trophy-modal"
          onClick={() => setTrophyOpen(false)}
        >
          <div className="trophy-card" onClick={(e) => e.stopPropagation()}>
            <div className="trophy-emblem" aria-hidden="true">
              智
            </div>
            <div className="trophy-title">全屋智能生活家 · 完美通关</div>
            <div className="trophy-sub">
              你已在 3D 样板间亲手点亮全部 4 幕智能生活场景！自由旋转视角或切换 180㎡
              独栋别墅继续探索人车家联动。
            </div>
            <div className="trophy-tags">
              {QUESTS.map((q) => (
                <span key={q.id} className="trophy-tag">
                  ✓ {q.badge}
                </span>
              ))}
            </div>
            <div className="trophy-actions">
              <button type="button" className="action-btn" onClick={() => setTrophyOpen(false)}>
                继续漫游
              </button>
              <button
                type="button"
                className="action-btn primary"
                data-testid="download-trophy-png"
                onClick={handleDownloadTrophy}
              >
                保存称号卡 PNG
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
