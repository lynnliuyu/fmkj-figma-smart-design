'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

import type { Twin3dIframeHandle } from '@/components/twin-3d/Twin3dIframeViewport'
import type { Twin3dOutboundLoadingProgress } from '@/lib/twin3d-payload'

/** 载入幕布淡出时长（ms）：与 CSS `duration-300` 对齐，柔和露出底层 4K 2D 平面图 */
export const OPENING_CURTAIN_FADE_MS = 280
/** 幕布淡出后短暂停留 2D 平面图的时长（ms），让用户一眼看清原始 2D 底图 */
export const OPENING_PLAN_HOLD_MS = 400
/** 若 iframe 仅发 twin:ready 未发 loading_progress（零外部 GLB / 单测模拟），短宽限后自动启幕 */
export const OPENING_LOAD_FALLBACK_GRACE_MS = 240
/** 极端弱网下防止幕布无限滞留的安全封顶时长（ms）：外壳与光图就绪即揭幕，尾部家具 GLB 走 260ms 渐入 */
export const OPENING_LOAD_SAFETY_MAX_MS = 3500

/** 点播重播时从完整 3D 丝滑回落到俯视 2D 图纸的时长 */
export const RETURN_TO_PLAN_MS = 720

/**
 * 首屏自动开场 2D→3D 升维曲线（约 3.5s 丝滑走完 0→1）：
 * 压缩纯 2D 滞留区（0→0.17 仅 160ms 立刻起势），随后墙体错落拔起、门窗落位、软装跃出、全屋暖光点亮，
 * 完整落入 3D 自由探索态，绝不跳过 2D、绝不在 2D 久停。
 */
export const OPENING_MORPH_KEYFRAMES: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [160, 0.17],
  [1050, 0.38],
  [1600, 0.5],
  [2550, 0.72],
  [3500, 1],
]
export const OPENING_MORPH_MS = OPENING_MORPH_KEYFRAMES[OPENING_MORPH_KEYFRAMES.length - 1][0]

/**
 * 手动「自动播放」电影级升维五个高光时刻（时间 ms → heroProgress），对齐 twin-3d `applyHeroProgress` 阶段边界：
 * 2D 校准 → 承重墙/隔墙错落拔起 → 门窗玻璃落位 → 定制柜与软装波浪浮现 → 全屋暖光依次点亮。
 */
export const GROWTH_KEYFRAMES: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [900, 0.17],
  [2300, 0.38],
  [3200, 0.5],
  [4700, 0.72],
  [6200, 1],
]
export const GROWTH_MS = GROWTH_KEYFRAMES[GROWTH_KEYFRAMES.length - 1][0]

/** 单调三次 Hermite（Fritsch–Carlson 调和斜率）：严格单调、零过冲、中段连续不停顿 */
function createMonotoneHermiteSampler(
  keyframes: ReadonlyArray<readonly [number, number]>,
): (elapsedMs: number) => number {
  const n = keyframes.length
  const totalMs = keyframes[n - 1][0]
  const slopes = keyframes
    .slice(1)
    .map(([t, p], i) => (p - keyframes[i][1]) / (t - keyframes[i][0]))
  const tangents = keyframes.map((_, i) => {
    if (i === 0 || i === n - 1) return 0
    const a = slopes[i - 1]
    const b = slopes[i]
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
  })

  return (elapsedMs: number): number => {
    if (!(elapsedMs > 0)) return 0
    if (elapsedMs >= totalMs) return 1
    let i = 0
    while (elapsedMs > keyframes[i + 1][0]) i++
    const [t0, p0] = keyframes[i]
    const [t1, p1] = keyframes[i + 1]
    const h = t1 - t0
    const s = (elapsedMs - t0) / h
    const s2 = s * s
    const s3 = s2 * s
    const value =
      (2 * s3 - 3 * s2 + 1) * p0 +
      (s3 - 2 * s2 + s) * h * tangents[i] +
      (-2 * s3 + 3 * s2) * p1 +
      (s3 - s2) * h * tangents[i + 1]
    return Math.min(1, Math.max(0, value))
  }
}

/** 首屏自动开场 2D→3D 第 `elapsedMs` 毫秒的 heroProgress（0→1，总长 3500ms） */
export const openingMorphProgressAt = createMonotoneHermiteSampler(OPENING_MORPH_KEYFRAMES)

/** 手动重播升维第 `elapsedMs` 毫秒的 heroProgress（单调、分段电影缓动） */
export const growthProgressAt = createMonotoneHermiteSampler(GROWTH_KEYFRAMES)

/** 点播回落：从完整 3D（1）以 easeInOutCubic 优雅回到俯视 2D（0） */
export function returnProgressAt(elapsedMs: number): number {
  const t = Math.min(1, Math.max(0, elapsedMs / RETURN_TO_PLAN_MS))
  const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
  return 1 - eased
}

export type HeroCurtainState = 'visible' | 'fading' | 'hidden'
export type HeroIntroPhase = 'loading' | 'hold_2d' | 'morphing' | 'settled'

export interface UseHeroPacemakerOptions {
  demoKey: string
  engineRef: RefObject<Twin3dIframeHandle | null>
  engineReady: boolean
  loadingProgress: Twin3dOutboundLoadingProgress | null
  visible: boolean
  skipOpening?: boolean
  onViewModeSync: (mode: '2d' | '3d') => void
  onOpeningMorphDone?: (durationMs: number) => void
}

export interface UseHeroPacemakerResult {
  curtainState: HeroCurtainState
  introPhase: HeroIntroPhase
  visualProgressRef: RefObject<number>
  interruptIntro: () => void
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/**
 * 统一管理 110㎡ 与 180㎡ 首屏开场节拍：
 * 1. 加载幕布下以 `initialViewMode='2d'`、`visualProgress=0` 就绪；
 * 2. 等待 `engineReady && loadingProgress.done`（或零外部资产宽限期）；
 * 3. 幕布淡出（280ms）露出清晰 2D 底图并短暂停留（400ms）；
 * 4. 自动丝滑执行 3.5s 2D→3D 升维演进直至进入 3D 自由探索态；
 * 5. 任意时刻用户滚动/点击/拖拽立即接管，绝不抢手；`prefers-reduced-motion` 下直达稳态 3D。
 */
export function useHeroPacemaker({
  demoKey,
  engineRef,
  engineReady,
  loadingProgress,
  visible,
  skipOpening = false,
  onViewModeSync,
  onOpeningMorphDone,
}: UseHeroPacemakerOptions): UseHeroPacemakerResult {
  const [curtainState, setCurtainState] = useState<HeroCurtainState>('visible')
  const [introPhase, setIntroPhase] = useState<HeroIntroPhase>('loading')
  const [loadCompleted, setLoadCompleted] = useState(false)

  const visualProgressRef = useRef(0)
  const interruptedRef = useRef(false)
  const activeRunIdRef = useRef(0)
  const engineReadyAtRef = useRef<number | null>(null)
  const timersRef = useRef<number[]>([])
  const rafRef = useRef<number | undefined>(undefined)
  const onViewModeSyncRef = useRef(onViewModeSync)
  onViewModeSyncRef.current = onViewModeSync
  const onOpeningMorphDoneRef = useRef(onOpeningMorphDone)
  onOpeningMorphDoneRef.current = onOpeningMorphDone

  const clearScheduled = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id)
    timersRef.current = []
    if (rafRef.current !== undefined) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = undefined
    }
  }, [])

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((entry) => entry !== id)
      fn()
    }, ms)
    timersRef.current.push(id)
    return id
  }, [])

  // 切换示例户型时完整复位开场节拍，确保 110㎡ ↔ 180㎡ 双向切换都重新走「加载 → 短暂 2D → 丝滑 2D→3D」
  useEffect(() => {
    activeRunIdRef.current += 1
    clearScheduled()
    interruptedRef.current = false
    engineReadyAtRef.current = null
    visualProgressRef.current = 0
    setLoadCompleted(false)
    setCurtainState('visible')
    setIntroPhase('loading')
    onViewModeSyncRef.current('2d')
    return clearScheduled
  }, [demoKey, clearScheduled])

  // 检测载入进度完成（engineReady && loadingProgress.done），兼顾零外部资产宽限期
  useEffect(() => {
    if (!engineReady || loadCompleted) return
    if (loadingProgress?.done) {
      setLoadCompleted(true)
      return
    }
    if (loadingProgress !== null) return
    const id = window.setTimeout(() => setLoadCompleted(true), OPENING_LOAD_FALLBACK_GRACE_MS)
    return () => window.clearTimeout(id)
  }, [engineReady, loadingProgress, loadCompleted])

  // 墙钟安全封顶：自 engineReady 起严格计时 OPENING_LOAD_SAFETY_MAX_MS，不被 done:false 进度 tick 重置
  useEffect(() => {
    if (!engineReady || loadCompleted) {
      engineReadyAtRef.current = null
      return
    }
    const now = Date.now()
    if (engineReadyAtRef.current === null) {
      engineReadyAtRef.current = now
    }
    const remainingMs = Math.max(0, OPENING_LOAD_SAFETY_MAX_MS - (now - engineReadyAtRef.current))
    const id = window.setTimeout(() => setLoadCompleted(true), remainingMs)
    return () => window.clearTimeout(id)
  }, [demoKey, engineReady, loadCompleted])

  const interruptIntro = useCallback(() => {
    if (introPhase === 'settled') return
    interruptedRef.current = true
    activeRunIdRef.current += 1
    clearScheduled()
    visualProgressRef.current = 1
    if (engineRef.current?.isReady()) {
      engineRef.current.setHeroProgress(1)
      setCurtainState('hidden')
    }
    onViewModeSyncRef.current('3d')
    setIntroPhase('settled')
  }, [clearScheduled, engineRef, introPhase])

  // 页面切到后台时直接落稳 3D，避免切回时停在半途
  useEffect(() => {
    if (!visible && (introPhase === 'hold_2d' || introPhase === 'morphing')) {
      interruptIntro()
    }
  }, [visible, introPhase, interruptIntro])

  // 加载完成后启动「幕布淡出 → 短暂 2D 停留 → 3.5s 丝滑 2D→3D 升维」
  useEffect(() => {
    if (!engineReady || !loadCompleted) return
    const viewport = engineRef.current
    if (!viewport) return

    const runId = ++activeRunIdRef.current
    clearScheduled()

    if (interruptedRef.current) {
      setIntroPhase('settled')
      setCurtainState('hidden')
      return
    }

    if (skipOpening || prefersReducedMotion()) {
      visualProgressRef.current = 1
      viewport.setHeroProgress(1)
      onViewModeSyncRef.current('3d')
      setIntroPhase('settled')
      setCurtainState('hidden')
      return
    }

    // 幕布下锁定清晰 2D 平面图，然后淡出幕布
    visualProgressRef.current = 0
    viewport.setHeroProgress(0)
    onViewModeSyncRef.current('2d')
    setCurtainState('fading')
    setIntroPhase('hold_2d')

    scheduleTimer(() => {
      if (activeRunIdRef.current !== runId || interruptedRef.current) return
      setCurtainState('hidden')
    }, OPENING_CURTAIN_FADE_MS)

    scheduleTimer(() => {
      if (activeRunIdRef.current !== runId || interruptedRef.current) return
      setIntroPhase('morphing')
      const morphStart = performance.now()
      let switchedTo3d = false

      const step = (now: number) => {
        if (activeRunIdRef.current !== runId || interruptedRef.current) return
        const elapsed = Math.max(0, now - morphStart)
        const progress = openingMorphProgressAt(elapsed)
        visualProgressRef.current = progress
        viewport.setHeroProgress(progress)

        if (!switchedTo3d && progress >= 0.18) {
          switchedTo3d = true
          onViewModeSyncRef.current('3d')
        }

        if (elapsed < OPENING_MORPH_MS) {
          rafRef.current = requestAnimationFrame(step)
        } else {
          rafRef.current = undefined
          visualProgressRef.current = 1
          viewport.setHeroProgress(1)
          if (!switchedTo3d) onViewModeSyncRef.current('3d')
          setIntroPhase('settled')
          onOpeningMorphDoneRef.current?.(elapsed)
        }
      }

      rafRef.current = requestAnimationFrame(step)
    }, OPENING_CURTAIN_FADE_MS + OPENING_PLAN_HOLD_MS)

    return clearScheduled
  }, [engineReady, loadCompleted, skipOpening, engineRef, clearScheduled, scheduleTimer])

  return {
    curtainState,
    introPhase,
    visualProgressRef,
    interruptIntro,
  }
}
