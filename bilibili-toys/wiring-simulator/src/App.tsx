import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'

import {
  CANVAS_H,
  CANVAS_W,
  createInitialNodes,
  detectRoom,
  evaluateWiringSimulation,
  FLOOR_BOUNDS,
  PANELS,
  renderScoreCardPng,
  ROOM_ZONES,
  WALL_RECTS,
  WINDOWS,
  type WiringMode,
  type WiringNode,
  type WiringSystem,
} from './wiring-engine'

type ToolMode = 'select' | 'add-strong' | 'add-weak'

function clientToSvgPoint(
  svg: SVGSVGElement | null,
  clientX: number,
  clientY: number,
): { x: number; y: number } | null {
  if (!svg) return null
  const ctm = svg.getScreenCTM()
  if (!ctm) return null
  const pt = svg.createSVGPoint()
  pt.x = clientX
  pt.y = clientY
  const res = pt.matrixTransform(ctm.inverse())
  return {
    x: Math.max(FLOOR_BOUNDS.x + 14, Math.min(FLOOR_BOUNDS.x + FLOOR_BOUNDS.w - 14, res.x)),
    y: Math.max(FLOOR_BOUNDS.y + 14, Math.min(FLOOR_BOUNDS.y + FLOOR_BOUNDS.h - 14, res.y)),
  }
}

export function App() {
  const [mode, setMode] = useState<WiringMode>('sweep')
  const [tool, setTool] = useState<ToolMode>('select')
  const [nodes, setNodes] = useState<WiringNode[]>(() => createInitialNodes())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showStrong, setShowStrong] = useState(true)
  const [showWeak, setShowWeak] = useState(true)
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null)
  const [scoreModalOpen, setScoreModalOpen] = useState(false)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)

  const svgRef = useRef<SVGSVGElement | null>(null)
  const draggingIdRef = useRef<string | null>(null)
  const nextIdRef = useRef(100)

  const sim = useMemo(() => evaluateWiringSimulation(nodes, mode), [nodes, mode])
  const selectedNode = useMemo(
    () => (selectedId ? (nodes.find((n) => n.id === selectedId) ?? null) : null),
    [nodes, selectedId],
  )
  const selectedConduit = useMemo(
    () => (selectedId ? (sim.active.conduits.find((c) => c.nodeId === selectedId) ?? null) : null),
    [sim.active.conduits, selectedId],
  )

  const addBoxAt = useCallback((system: WiringSystem, x: number, y: number) => {
    const id = `node-${nextIdRef.current++}`
    const room = detectRoom(x, y)
    const label = system === 'strong' ? `${room}强电插座` : `${room}弱电网口`
    setNodes((prev) => [...prev, { id, system, label, room, x: Math.round(x), y: Math.round(y) }])
    setSelectedId(id)
  }, [])

  const handleSvgPointerDown = useCallback(
    (e: ReactPointerEvent<SVGSVGElement>) => {
      if (tool === 'select') {
        if ((e.target as Element).getAttribute('data-hit') !== 'node') {
          setSelectedId(null)
        }
        return
      }
      const pt = clientToSvgPoint(svgRef.current, e.clientX, e.clientY)
      if (!pt) return
      addBoxAt(tool === 'add-strong' ? 'strong' : 'weak', pt.x, pt.y)
    },
    [tool, addBoxAt],
  )

  const handleSvgPointerMove = useCallback(
    (e: ReactPointerEvent<SVGSVGElement>) => {
      const pt = clientToSvgPoint(svgRef.current, e.clientX, e.clientY)
      if (!pt) return
      if (draggingIdRef.current) {
        const dragId = draggingIdRef.current
        const rx = Math.round(pt.x)
        const ry = Math.round(pt.y)
        const room = detectRoom(rx, ry)
        setNodes((prev) => prev.map((n) => (n.id === dragId ? { ...n, x: rx, y: ry, room } : n)))
        return
      }
      if (tool !== 'select') {
        setGhost(pt)
      } else if (ghost) {
        setGhost(null)
      }
    },
    [tool, ghost],
  )

  const handleSvgPointerUp = useCallback(() => {
    draggingIdRef.current = null
  }, [])

  const handleNodePointerDown = useCallback(
    (id: string, e: ReactPointerEvent<SVGGElement>) => {
      e.stopPropagation()
      setSelectedId(id)
      if (tool === 'select') {
        draggingIdRef.current = id
        svgRef.current?.setPointerCapture(e.pointerId)
      }
    },
    [tool],
  )

  const handleDeleteSelected = useCallback(() => {
    if (!selectedId) return
    setNodes((prev) => prev.filter((n) => n.id !== selectedId))
    setSelectedId(null)
  }, [selectedId])

  const handleDownloadScoreCard = useCallback(() => {
    const dataUrl = renderScoreCardPng(sim)
    const a = document.createElement('a')
    a.href = dataUrl
    a.download = `水电避坑成绩单-${sim.challenge.grade}级-${sim.challenge.score}分.png`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setSavedNotice('成绩卡 PNG 已保存到本地！')
    window.setTimeout(() => setSavedNotice(null), 2600)
  }, [sim])

  const visibleConduits = useMemo(
    () =>
      sim.active.conduits.filter(
        (c) => (c.system === 'strong' && showStrong) || (c.system === 'weak' && showWeak),
      ),
    [sim.active.conduits, showStrong, showWeak],
  )

  return (
    <div className="toy-shell" data-testid="wiring-toy-root">
      <header className="toy-topbar">
        <div className="brand-block">
          <div className="brand-badge" aria-hidden="true">
            管
          </div>
          <div>
            <div className="brand-title">水电活线布管避坑模拟器</div>
            <div className="brand-sub">
              110㎡ 三室两厅 · 点选/拖拽强弱电底盒，实时对比工艺省管差价
            </div>
          </div>
        </div>

        <div className="mode-switch" role="tablist" aria-label="布管工艺切换">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'sweep'}
            data-testid="mode-sweep"
            className={`mode-btn ${mode === 'sweep' ? 'active' : ''}`}
            onClick={() => setMode('sweep')}
          >
            活线大弯
            <span className="tag-rec">推荐</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'orthogonal'}
            data-testid="mode-orthogonal"
            className={`mode-btn ${mode === 'orthogonal' ? 'active' : ''}`}
            onClick={() => setMode('orthogonal')}
          >
            横平竖直
          </button>
        </div>

        <div className="topbar-actions">
          <span className="savings-pill" data-testid="savings-pill">
            大弯省 {sim.savedMeters} m · 省 ¥{sim.savedCostYuan.toLocaleString('zh-CN')}
          </span>
          <button
            type="button"
            className="btn-primary"
            data-testid="open-score-card"
            onClick={() => setScoreModalOpen(true)}
          >
            生成避坑成绩卡（{sim.challenge.grade} 级）
          </button>
        </div>
      </header>

      <main className="toy-main">
        <section className="canvas-panel" aria-label="水电布管交互画布">
          <div className="canvas-toolbar">
            <div className="tool-group">
              <button
                type="button"
                className={`tool-btn ${tool === 'select' ? 'active' : ''}`}
                data-testid="tool-select"
                onClick={() => {
                  setTool('select')
                  setGhost(null)
                }}
              >
                移动 / 点选
              </button>
              <button
                type="button"
                className={`tool-btn ${tool === 'add-strong' ? 'active-strong' : ''}`}
                data-testid="tool-add-strong"
                onClick={() => setTool((t) => (t === 'add-strong' ? 'select' : 'add-strong'))}
              >
                <span className="dot-red" />+ 强电红盒
              </button>
              <button
                type="button"
                className={`tool-btn ${tool === 'add-weak' ? 'active-weak' : ''}`}
                data-testid="tool-add-weak"
                onClick={() => setTool((t) => (t === 'add-weak' ? 'select' : 'add-weak'))}
              >
                <span className="dot-blue" />+ 弱电蓝盒
              </button>
            </div>

            <div className="tool-group">
              <button
                type="button"
                className="tool-btn"
                aria-pressed={showStrong}
                onClick={() => setShowStrong((v) => !v)}
              >
                <span className="dot-red" />
                {showStrong ? '强电开' : '强电隐'}
              </button>
              <button
                type="button"
                className="tool-btn"
                aria-pressed={showWeak}
                onClick={() => setShowWeak((v) => !v)}
              >
                <span className="dot-blue" />
                {showWeak ? '弱电开' : '弱电隐'}
              </button>
              <button
                type="button"
                className="tool-btn"
                onClick={() => {
                  setNodes(createInitialNodes())
                  setSelectedId(null)
                  setTool('select')
                }}
              >
                重置样板
              </button>
            </div>
          </div>

          <div className="canvas-stage">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
              className={`wiring-svg ${tool !== 'select' ? 'placing' : ''}`}
              role="img"
              aria-label="三室两厅水电布管平面图"
              onPointerDown={handleSvgPointerDown}
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              onPointerLeave={() => {
                draggingIdRef.current = null
                setGhost(null)
              }}
            >
              {/* 室内底板 */}
              <rect
                x={FLOOR_BOUNDS.x}
                y={FLOOR_BOUNDS.y}
                width={FLOOR_BOUNDS.w}
                height={FLOOR_BOUNDS.h}
                rx={6}
                fill="#ffffff"
              />

              {/* 房间淡色区与名称 */}
              {ROOM_ZONES.map((r) => (
                <g key={r.id}>
                  <rect
                    x={r.x + 1}
                    y={r.y + 1}
                    width={r.w - 2}
                    height={r.h - 2}
                    fill={
                      r.id === 'corridor'
                        ? '#f8fafc'
                        : r.id === 'balcony'
                          ? '#f0f9ff'
                          : r.id.includes('bath')
                            ? '#f8fafc'
                            : '#ffffff'
                    }
                  />
                  <text
                    x={r.x + 11}
                    y={r.y + 19}
                    textAnchor="start"
                    fontSize={11}
                    fontWeight={600}
                    fill="#94a3b8"
                  >
                    {r.name}
                    <tspan dx={5} fontSize={9.5} fontWeight={500} fill="#cbd5e1">
                      {r.sub}
                    </tspan>
                  </text>
                </g>
              ))}

              {/* 简约家具参考轮廓 */}
              <g fill="none" stroke="#e2e8f0" strokeWidth={1.3}>
                {/* 主卧大床 */}
                <rect x={84} y={64} width={128} height={110} rx={6} />
                <rect x={96} y={72} width={44} height={22} rx={4} />
                <rect x={156} y={72} width={44} height={22} rx={4} />
                {/* 客厅沙发 + 茶几 */}
                <rect x={378} y={338} width={144} height={46} rx={8} />
                <rect x={412} y={404} width={76} height={42} rx={6} />
                <rect x={384} y={518} width={156} height={18} rx={3} />
                {/* 餐厅餐桌 */}
                <rect x={636} y={306} width={96} height={56} rx={6} />
                {/* 次卧床 */}
                <rect x={80} y={316} width={96} height={116} rx={6} />
                {/* 书房书桌 */}
                <rect x={76} y={536} width={124} height={38} rx={4} />
              </g>

              {/* 墙体与窗 */}
              {WALL_RECTS.map((w, i) => (
                <rect key={i} x={w.x} y={w.y} width={w.w} height={w.h} fill="#334155" rx={1} />
              ))}
              {WINDOWS.map((win, i) => (
                <line
                  key={i}
                  x1={win.x1}
                  y1={win.y1}
                  x2={win.x2}
                  y2={win.y2}
                  stroke="#38bdf8"
                  strokeWidth={4}
                  strokeLinecap="round"
                />
              ))}

              {/* 布管路径层（白色外描边防交叉粘连 + 红蓝主色） */}
              <g pointerEvents="none">
                {visibleConduits.map((c) => {
                  const isSel = c.nodeId === selectedId
                  const color = c.system === 'strong' ? '#dc2626' : '#2563eb'
                  return (
                    <g key={c.id} opacity={selectedId && !isSel ? 0.32 : 0.92}>
                      <path
                        d={c.svgPath}
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth={isSel ? 7 : 5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d={c.svgPath}
                        fill="none"
                        stroke={color}
                        strokeWidth={isSel ? 3.8 : 2.3}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  )
                })}
              </g>

              {/* 强弱电过近干扰预警连线 */}
              {sim.challenge.warnings.map((w) => (
                <g key={`${w.strongId}-${w.weakId}`} pointerEvents="none">
                  <line
                    x1={w.x1}
                    y1={w.y1}
                    x2={w.x2}
                    y2={w.y2}
                    stroke="#f59e0b"
                    strokeWidth={2.2}
                    strokeDasharray="4 3"
                  />
                  <circle
                    cx={(w.x1 + w.x2) / 2}
                    cy={(w.y1 + w.y2) / 2}
                    r={16}
                    fill="rgba(245, 158, 11, 0.16)"
                    stroke="#d97706"
                    strokeWidth={1.2}
                  />
                  <text
                    x={(w.x1 + w.x2) / 2}
                    y={(w.y1 + w.y2) / 2 - 20}
                    textAnchor="middle"
                    fontSize={10.5}
                    fontWeight={700}
                    fill="#b45309"
                  >
                    仅 {w.distanceCm}cm 易干扰
                  </text>
                </g>
              ))}

              {/* 强/弱电总箱 */}
              {PANELS.map((p) => {
                const isStrong = p.system === 'strong'
                return (
                  <g key={p.id} transform={`translate(${p.x}, ${p.y})`}>
                    <rect
                      x={-18}
                      y={-13}
                      width={36}
                      height={26}
                      rx={5}
                      fill={isStrong ? '#dc2626' : '#2563eb'}
                      stroke="#ffffff"
                      strokeWidth={2}
                    />
                    <text
                      x={0}
                      y={4}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={700}
                      fill="#ffffff"
                    >
                      {isStrong ? '强箱' : '弱箱'}
                    </text>
                  </g>
                )
              })}

              {/* 强/弱电底盒节点 */}
              {nodes.map((n) => {
                if ((n.system === 'strong' && !showStrong) || (n.system === 'weak' && !showWeak)) {
                  return null
                }
                const isSel = n.id === selectedId
                const color = n.system === 'strong' ? '#dc2626' : '#2563eb'
                return (
                  <g
                    key={n.id}
                    data-hit="node"
                    transform={`translate(${n.x}, ${n.y})`}
                    style={{ cursor: tool === 'select' ? 'grab' : 'crosshair' }}
                    onPointerDown={(e) => handleNodePointerDown(n.id, e)}
                  >
                    {isSel ? (
                      <circle r={15} fill="none" stroke={color} strokeWidth={2} opacity={0.45} />
                    ) : null}
                    <rect
                      data-hit="node"
                      x={-8.5}
                      y={-8.5}
                      width={17}
                      height={17}
                      rx={4.5}
                      fill="#ffffff"
                      stroke={color}
                      strokeWidth={isSel ? 2.8 : 2}
                    />
                    <circle data-hit="node" r={3.6} fill={color} />
                    <text
                      y={-12}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={600}
                      fill={isSel ? '#0f172a' : '#475569'}
                      stroke="#ffffff"
                      strokeWidth={3}
                      paintOrder="stroke"
                      pointerEvents="none"
                    >
                      {n.label}
                    </text>
                  </g>
                )
              })}

              {/* 放点十字虚影预览 */}
              {ghost && tool !== 'select' ? (
                <g
                  transform={`translate(${ghost.x}, ${ghost.y})`}
                  pointerEvents="none"
                  opacity={0.7}
                >
                  <line
                    x1={-16}
                    y1={0}
                    x2={16}
                    y2={0}
                    stroke="#0f172a"
                    strokeWidth={1}
                    strokeDasharray="3 2"
                  />
                  <line
                    x1={0}
                    y1={-16}
                    x2={0}
                    y2={16}
                    stroke="#0f172a"
                    strokeWidth={1}
                    strokeDasharray="3 2"
                  />
                  <rect
                    x={-8.5}
                    y={-8.5}
                    width={17}
                    height={17}
                    rx={4.5}
                    fill="#ffffff"
                    stroke={tool === 'add-strong' ? '#dc2626' : '#2563eb'}
                    strokeWidth={2}
                  />
                </g>
              ) : null}
            </svg>
          </div>

          <div className="canvas-footer">
            {selectedNode ? (
              <div className="selected-chip">
                <span className={selectedNode.system === 'strong' ? 'dot-red' : 'dot-blue'} />
                <span>
                  {selectedNode.label}（{selectedNode.room}）
                  {selectedConduit
                    ? ` · 管长 ${selectedConduit.lengthMeters} m · 死弯 ${selectedConduit.deadBends}`
                    : ''}
                </span>
                <button type="button" className="btn-danger-sm" onClick={handleDeleteSelected}>
                  删除此盒
                </button>
              </div>
            ) : (
              <span>
                {tool === 'select'
                  ? '提示：直接拖拽任意红/蓝底盒可实时重算走管与预算；试试把红蓝盒拉近看 30cm 防干扰预警'
                  : `放置模式：在户型图任意位置点击，即可新增${tool === 'add-strong' ? '强电红盒' : '弱电蓝盒'}`}
              </span>
            )}
            <span>
              共 {nodes.length} 个底盒 · 总管 {sim.active.totalMeters} m · 预估穿线{' '}
              {sim.active.wireMeters} m
            </span>
          </div>
        </section>

        <aside className="side-panel" aria-label="工艺对比与避坑评分">
          {/* 双工艺实时对比 */}
          <div className="card">
            <div className="card-head">
              <span className="card-title">双工艺实时对比</span>
              <span className="card-tag">点选上方切换</span>
            </div>
            <div className="compare-grid">
              <button
                type="button"
                className={`compare-box ${mode === 'sweep' ? 'active-sweep' : ''}`}
                onClick={() => setMode('sweep')}
              >
                <div className="compare-label">
                  <span>活线大弯</span>
                  <span style={{ color: '#dc2626' }}>可抽拉</span>
                </div>
                <div className="compare-num" style={{ color: '#dc2626' }}>
                  {sim.sweep.totalMeters} m
                </div>
                <div className="compare-meta">
                  死弯 {sim.sweep.deadBends} 处 · 参考 ¥
                  {sim.sweep.estimatedCostYuan.toLocaleString('zh-CN')}
                </div>
              </button>

              <button
                type="button"
                className={`compare-box ${mode === 'orthogonal' ? 'active-ortho' : ''}`}
                onClick={() => setMode('orthogonal')}
              >
                <div className="compare-label">
                  <span>横平竖直</span>
                  <span>传统工艺</span>
                </div>
                <div className="compare-num">{sim.orthogonal.totalMeters} m</div>
                <div className="compare-meta">
                  死弯 {sim.orthogonal.deadBends} 处 · 参考 ¥
                  {sim.orthogonal.estimatedCostYuan.toLocaleString('zh-CN')}
                </div>
              </button>
            </div>

            <div className={`delta-banner ${mode === 'orthogonal' ? 'warn' : ''}`}>
              {mode === 'sweep'
                ? `活线大弯比横平竖直少绕 ${sim.savedMeters} m（省 ${sim.savedPct}%）、少拐 ${sim.savedBends} 个死弯，参考省预算约 ¥${sim.savedCostYuan.toLocaleString('zh-CN')}！`
                : `当前横平竖直多耗管 ${sim.savedMeters} m、多拐 ${sim.savedBends} 个死弯，多花约 ¥${sim.savedCostYuan.toLocaleString('zh-CN')} 且换线易卡死。`}
            </div>
          </div>

          {/* 装修避坑挑战 */}
          <div className="card">
            <div className="card-head">
              <span className="card-title">装修避坑评分挑战</span>
              <span className="card-tag">满分 100</span>
            </div>
            <div className="grade-row">
              <div className={`grade-badge grade-${sim.challenge.grade}`}>
                <span className="grade-letter">{sim.challenge.grade}</span>
                <span className="grade-pts">{sim.challenge.score}分</span>
              </div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{sim.challenge.title}</div>
                <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>
                  {sim.challenge.subtitle}
                </div>
              </div>
            </div>

            <div className="check-list">
              {sim.challenge.checks.map((c) => (
                <div key={c.id} className={`check-item ${c.passed ? 'ok' : 'miss'}`}>
                  <span className="check-icon" aria-hidden="true">
                    {c.passed ? '✓' : '!'}
                  </span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, color: '#0f172a' }}>
                      {c.title}（{c.points}/{c.maxPoints}）
                    </div>
                    <div style={{ color: '#475569', marginTop: 1 }}>{c.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 分房间管长明细 */}
          <div className="card">
            <div className="card-head">
              <span className="card-title">各空间布管统计</span>
              <span className="card-tag">单位：米（含返高）</span>
            </div>
            <table className="room-table">
              <thead>
                <tr>
                  <th>房间</th>
                  <th className="num-col">底盒</th>
                  <th className="num-col">强电红管</th>
                  <th className="num-col">弱电蓝管</th>
                </tr>
              </thead>
              <tbody>
                {sim.active.byRoom.map((r) => (
                  <tr key={r.room}>
                    <td style={{ fontWeight: 600 }}>{r.room}</td>
                    <td className="num-col">{r.boxes}</td>
                    <td className="num-col" style={{ color: '#dc2626' }}>
                      {r.strongMeters} m
                    </td>
                    <td className="num-col" style={{ color: '#2563eb' }}>
                      {r.weakMeters} m
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </aside>
      </main>

      {scoreModalOpen ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="避坑成绩卡"
          data-testid="score-card-modal"
          onClick={() => setScoreModalOpen(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="card-head" style={{ marginBottom: 0 }}>
              <span className="card-title" style={{ fontSize: 16 }}>
                我的水电避坑成绩单
              </span>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setScoreModalOpen(false)}
              >
                关闭
              </button>
            </div>
            <div className="modal-preview">
              <div className="grade-row" style={{ marginBottom: 0 }}>
                <div className={`grade-badge grade-${sim.challenge.grade}`}>
                  <span className="grade-letter">{sim.challenge.grade}</span>
                  <span className="grade-pts">{sim.challenge.score}分</span>
                </div>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 800 }}>{sim.challenge.title}</div>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                    {sim.challenge.subtitle}
                  </div>
                </div>
              </div>
              <div className="compare-grid">
                <div className="compare-box active-sweep">
                  <div className="compare-label">活线大弯立省</div>
                  <div className="compare-num" style={{ color: '#dc2626' }}>
                    {sim.savedMeters} m
                  </div>
                  <div className="compare-meta">
                    参考少花 ¥{sim.savedCostYuan.toLocaleString('zh-CN')}
                  </div>
                </div>
                <div className="compare-box">
                  <div className="compare-label">活线可抽拉率</div>
                  <div className="compare-num" style={{ color: '#059669' }}>
                    {sim.active.pullabilityPct}%
                  </div>
                  <div className="compare-meta">减少 {sim.savedBends} 处 90° 死弯</div>
                </div>
              </div>
            </div>
            {savedNotice ? (
              <div className="delta-banner" style={{ marginTop: 0 }}>
                {savedNotice}
              </div>
            ) : null}
            <div className="modal-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setScoreModalOpen(false)}
              >
                继续优化布管
              </button>
              <button
                type="button"
                className="btn-primary"
                data-testid="download-score-png"
                onClick={handleDownloadScoreCard}
              >
                一键保存成绩卡 PNG
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
