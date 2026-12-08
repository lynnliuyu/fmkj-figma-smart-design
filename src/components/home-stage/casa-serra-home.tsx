'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Box,
  Check,
  Download,
  FileSpreadsheet,
  Flame,
  Layers,
  Moon,
  Move3d,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react'

import { Twin3dIframeHost, type Twin3dIframeHandle } from '@/components/twin-3d/Twin3dIframeHost'
import { APP_NAME, COMPANY_NAME } from '@/lib/brand'
import {
  DESKTOP_DOWNLOADS_PATH,
  formatBytes,
  pickDesktopAsset,
  type DesktopReleaseManifest,
} from '@/lib/desktop-release-shared'

import { ReferenceFallbackStage } from './reference-fallback-stage'
import {
  REFERENCE_RESIDENCE_META,
  REFERENCE_RESIDENCE_PLAN_ID,
  REFERENCE_RESIDENCE_QUOTE_ITEMS,
  REFERENCE_RESIDENCE_ROOMS,
  SMART_SUBSYSTEMS,
  STAGE_CHAPTERS,
  computeReferenceQuoteTotal,
  formatCny,
  resolveHeroStageForChapter,
  resolveStageFromProgress,
  type QuoteViewMode,
  type Stage3dVisualMode,
  type StageIndex,
} from './stage-data'

const SUBSYSTEM_MAP = new Map(SMART_SUBSYSTEMS.map((s) => [s.id, s]))

function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
    if (!gl) return false
    const ext = gl.getExtension('WEBGL_lose_context')
    ext?.loseContext()
    return true
  } catch {
    return false
  }
}

export interface CasaSerraHomeProps {
  desktopAllowed: boolean
  desktopReleases: DesktopReleaseManifest
  wechatQrUrl: string
  wechatQrCaption: string
}

/**
 * 繁梦空间官网首页 —— Casa Serra 暖白建筑图纸视觉 + 真实 `twin-3d` 引擎（`embed=hero`）全屏演进展厅。
 *
 * 架构原则：
 * 1. 全屏底层直接嵌入真正的 `twin-3d` 引擎，默认加载老板 55 轮调优的 `REFERENCE_RESIDENCE_PLAN`（10.7m×10.6m 改善三居）；
 * 2. SSR 首屏、引擎启动前、`prefers-reduced-motion` 或无 WebGL 环境自动呈现同款暖白底真实平面布置图（`ReferenceFallbackStage`），零白屏、零报错；
 * 3. 浮层卡片保持极简克制（左置窄幅卡片），让出绝大部分画布空间展示真 2D/3D 空间，且 Stage 04 支持直接鼠标拖拽旋转真 3D；
 * 4. 严格守住 `e2e/smoke.mjs` 与桌面端发布门禁契约。
 */
export function CasaSerraHome({
  desktopAllowed,
  desktopReleases,
  wechatQrUrl,
  wechatQrCaption,
}: CasaSerraHomeProps) {
  const twinHostRef = useRef<Twin3dIframeHandle>(null)
  const [activeStage, setActiveStage] = useState<StageIndex>(0)
  const [visualMode3d, setVisualMode3d] = useState<Stage3dVisualMode>('day')
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null)
  const [quoteMode, setQuoteMode] = useState<QuoteViewMode>('owner')
  const [quoteDrawerOpen, setQuoteDrawerOpen] = useState<boolean>(false)
  const [quoteDismissed, setQuoteDismissed] = useState<boolean>(false)
  const [mounted, setMounted] = useState<boolean>(false)
  const [reducedMotion, setReducedMotion] = useState<boolean>(false)
  const [webglSupported, setWebglSupported] = useState<boolean>(false)
  const [engineReady, setEngineReady] = useState<boolean>(false)

  const sectionRefs = useRef<Array<HTMLElement | null>>([])
  const hasPlayed3dMorphRef = useRef<boolean>(false)
  const lastDispatchedHeroStageRef = useRef<string | null>(null)

  // 客户端初始化：检测 prefers-reduced-motion 与 WebGL 能力
  useEffect(() => {
    setMounted(true)
    setWebglSupported(detectWebGLSupport())
    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null
    if (mq) {
      setReducedMotion(mq.matches)
      const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches)
      mq.addEventListener?.('change', onChange)
      return () => mq.removeEventListener?.('change', onChange)
    }
    return undefined
  }, [])

  // 滚动进度监听 -> 基于各章节真实 DOM 位置精准判定当前阶段 00..06（桌面与手机均零偏差）
  useEffect(() => {
    let raf = 0
    const syncScroll = () => {
      raf = 0
      const doc = document.documentElement
      const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight)

      let nextStage: StageIndex
      if (maxScroll - window.scrollY <= 48) {
        nextStage = 6
      } else {
        const anchorY = window.innerHeight * 0.42
        let matched: StageIndex | null = null
        for (let i = STAGE_CHAPTERS.length - 1; i >= 0; i--) {
          const el = sectionRefs.current[i]
          if (!el) continue
          const rect = el.getBoundingClientRect()
          if (rect.top <= anchorY) {
            matched = i as StageIndex
            break
          }
        }
        if (matched !== null) {
          nextStage = matched
        } else {
          const p = Math.max(0, Math.min(1, window.scrollY / maxScroll))
          nextStage = resolveStageFromProgress(p)
        }
      }

      setActiveStage((prev) => (prev === nextStage ? prev : nextStage))
    }

    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(syncScroll)
    }

    syncScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    return () => {
      if (raf) window.cancelAnimationFrame(raf)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [])

  // 将当前阶段与 3D 光影/地暖子模式同步至真实 twin-3d 引擎
  useEffect(() => {
    if (!engineReady || !twinHostRef.current) return
    const heroStage = resolveHeroStageForChapter(activeStage, visualMode3d)
    const isEntering3dFirstTime =
      (heroStage === '3d_day' || heroStage === '3d_night' || heroStage === '3d_heating') &&
      !hasPlayed3dMorphRef.current
    const dispatchKey = `${heroStage}:${isEntering3dFirstTime ? 'morph' : 'steady'}`
    if (lastDispatchedHeroStageRef.current === dispatchKey) return
    lastDispatchedHeroStageRef.current = dispatchKey

    if (isEntering3dFirstTime) {
      hasPlayed3dMorphRef.current = true
    } else if (heroStage === 'plan_2d') {
      // 滚回 2D 开篇后允许再次滚入 Stage 04 时重放真实 2D→3D 扫光生长动画
      hasPlayed3dMorphRef.current = false
    }

    twinHostRef.current.setHeroStage(heroStage, {
      animateMorph: isEntering3dFirstTime,
      durationSec: isEntering3dFirstTime ? 1.85 : undefined,
    })
  }, [engineReady, activeStage, visualMode3d])

  // 滚入 Stage 05 自动展开右侧 10.7m×10.6m 改善三居报价抽屉（桌面端）
  useEffect(() => {
    if (activeStage === 5) {
      if (!quoteDismissed && typeof window !== 'undefined' && window.innerWidth >= 1024) {
        setQuoteDrawerOpen(true)
      }
    } else {
      setQuoteDrawerOpen(false)
      if (quoteDismissed) {
        setQuoteDismissed(false)
      }
    }
  }, [activeStage, quoteDismissed])

  const scrollToStage = useCallback(
    (idx: StageIndex) => {
      const el = sectionRefs.current[idx]
      if (!el) return
      el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' })
    },
    [reducedMotion],
  )

  const handleSelectRoom = useCallback((roomId: string) => {
    setSelectedRoomId((prev) => {
      const next = prev === roomId ? null : roomId
      if (next) {
        twinHostRef.current?.focusRoom(next)
      }
      return next
    })
    setQuoteDrawerOpen(false)
  }, [])

  const handleHeroWheel = useCallback((deltaY: number) => {
    if (typeof window === 'undefined') return
    window.scrollBy({ top: deltaY, behavior: 'auto' })
  }, [])

  const selectedRoom = useMemo(
    () => REFERENCE_RESIDENCE_ROOMS.find((r) => r.id === selectedRoomId) ?? null,
    [selectedRoomId],
  )

  const currentChapter = STAGE_CHAPTERS[activeStage]
  const referenceTotal = useMemo(
    () => computeReferenceQuoteTotal(REFERENCE_RESIDENCE_QUOTE_ITEMS),
    [],
  )
  const isDarkStage = activeStage >= 4 && visualMode3d !== 'day'
  const mountRealEngine = mounted && !reducedMotion && webglSupported
  // Stage 04 与 Stage 05 允许直接鼠标拖拽旋转真 3D，同时滚轮通过 onHeroWheel 无缝透传给页面滚动
  const allowDirect3dDrag =
    mountRealEngine && engineReady && (activeStage === 4 || activeStage === 5)

  // 桌面端发布包解析（与 /download 页保持完全一致的发布契约）
  const winRelease = desktopReleases.windows
  const macRelease = desktopReleases.mac
  const winAsset = pickDesktopAsset(winRelease, 'x64')
  const macArmAsset = pickDesktopAsset(macRelease, 'arm64', true)
  const macX64Asset = pickDesktopAsset(macRelease, 'x64', true)
  const macFallbackAsset =
    !macArmAsset && !macX64Asset ? pickDesktopAsset(macRelease, 'arm64') : null
  const hasDesktopRelease = Boolean(winAsset || macArmAsset || macX64Asset || macFallbackAsset)
  const desktopVersion = winRelease?.version ?? macRelease?.version ?? null

  // Casa Serra 暖棉白 / 暗夜曜石炭黑双态色板
  const textPrimary = isDarkStage ? 'text-[#F2EFE8]' : 'text-[#1D1D1F]'
  const textSecondary = isDarkStage ? 'text-[#B8B2A6]' : 'text-[#5C5850]'
  const borderHairline = isDarkStage ? 'border-[#EAE6DD]/18' : 'border-[#1D1D1F]/16'
  const cardSurface = isDarkStage
    ? 'bg-[#17171B]/84 border-[#EAE6DD]/18 text-[#F2EFE8]'
    : 'bg-[#EFEBE2]/86 border-[#1D1D1F]/16 text-[#1D1D1F]'

  return (
    <div
      data-landing
      data-casa-serra-home
      data-stage={activeStage}
      data-visual-mode={visualMode3d}
      data-engine-ready={engineReady ? 'true' : 'false'}
      className={`relative min-h-svh overflow-x-clip transition-colors duration-700 ${
        isDarkStage ? 'bg-[#141418] text-[#F2EFE8]' : 'bg-[#EFEBE2] text-[#1D1D1F]'
      }`}
    >
      {/* ── 静态真实平面图兜底层（SSR 首屏 / 引擎加载暖场 / reduced-motion / 无 WebGL） ── */}
      {(!mountRealEngine || !engineReady) && (
        <ReferenceFallbackStage
          activeStage={activeStage}
          visualMode3d={visualMode3d}
          isFallback={mounted && (!webglSupported || reducedMotion)}
        />
      )}

      {/* ── 真 twin-3d 全屏 2D→3D 建筑交互舞台（加载老板 55 轮调优的 reference_residence_110） ── */}
      {mountRealEngine && (
        <div
          data-slot="hero-real-twin3d-stage"
          className={`fixed inset-0 z-0 transition-opacity duration-500 ${
            engineReady ? 'opacity-100' : 'opacity-0'
          } ${allowDirect3dDrag ? 'pointer-events-auto' : 'pointer-events-none'}`}
        >
          <Twin3dIframeHost
            ref={twinHostRef}
            mode="hero"
            plan={REFERENCE_RESIDENCE_PLAN_ID}
            initialViewMode="2d"
            initialTheme="sunny"
            intro={false}
            payload={null}
            shareTitle={REFERENCE_RESIDENCE_META.fullTitle}
            className="h-full w-full rounded-none border-0 bg-transparent"
            iframeClassName="h-full min-h-full lg:h-full"
            onReady={() => setEngineReady(true)}
            onHeroWheel={handleHeroWheel}
          />
        </div>
      )}

      {/* ── 顶部建筑制图导航条（极简细线） ── */}
      <header
        className={`fixed inset-x-0 top-0 z-30 border-b backdrop-blur-md transition-colors duration-500 ${borderHairline} ${
          isDarkStage ? 'bg-[#141418]/80' : 'bg-[#EFEBE2]/84'
        }`}
      >
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-8">
          <Link
            href="/"
            className={`flex items-center gap-2.5 text-sm font-semibold tracking-[0.12em] ${textPrimary}`}
          >
            <span className="inline-block size-2.5 bg-[#B8452A]" aria-hidden="true" />
            <span>{APP_NAME}</span>
            <span
              className={`hidden font-mono text-[10px] tracking-[0.18em] uppercase sm:inline ${textSecondary}`}
            >
              / FMKJ ARCHITECTURAL STUDIO
            </span>
          </Link>

          <nav aria-label="主导航" className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/demo"
              className={`hidden items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium transition-colors sm:inline-flex ${textSecondary} hover:text-[#B8452A]`}
            >
              <Box className="size-3.5" />
              示例 3D 空间
            </Link>
            <Link
              href="/express"
              className="inline-flex items-center gap-1.5 border border-[#B8452A] bg-[#B8452A] px-3 py-1.5 text-xs font-medium text-[#FAF7F2] transition-opacity hover:opacity-90 sm:px-3.5"
            >
              <span className="sm:hidden">极速体验</span>
              <span className="hidden sm:inline">网页极速出方案</span>
              <ArrowUpRight className="size-3.5" />
            </Link>
            {desktopAllowed ? (
              <Link
                href="/projects"
                className={`inline-flex items-center gap-1 border px-3 py-1.5 text-xs font-medium transition-colors ${borderHairline} ${textPrimary} hover:border-[#B8452A] hover:text-[#B8452A]`}
              >
                进入工作台
              </Link>
            ) : (
              <Link
                href="/download"
                className={`inline-flex items-center gap-1 border px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3 ${borderHairline} ${textPrimary} hover:border-[#B8452A] hover:text-[#B8452A]`}
              >
                <Download className="size-3.5" />
                <span className="hidden sm:inline">下载专业版</span>
                <span className="sm:hidden">下载</span>
              </Link>
            )}
          </nav>
        </div>
      </header>

      {/* ── 右侧固定建筑比例尺进度轴（桌面端） ── */}
      <aside
        aria-label="流程阶段标尺"
        className="fixed top-1/2 right-5 z-20 hidden -translate-y-1/2 flex-col items-end gap-1 lg:flex"
      >
        <div className={`mb-2 font-mono text-[10px] tracking-[0.2em] uppercase ${textSecondary}`}>
          WORKFLOW
        </div>
        <ol className="flex flex-col items-end gap-2">
          {STAGE_CHAPTERS.map((chapter) => {
            const active = chapter.index === activeStage
            return (
              <li key={chapter.code}>
                <button
                  type="button"
                  onClick={() => scrollToStage(chapter.index)}
                  aria-current={active ? 'step' : undefined}
                  className="group flex items-center gap-2.5 py-0.5 text-right transition-all"
                >
                  <span
                    className={`text-[11px] tracking-wide transition-colors ${
                      active
                        ? 'font-semibold text-[#B8452A]'
                        : `${textSecondary} group-hover:${textPrimary}`
                    }`}
                  >
                    {chapter.shortLabel}
                  </span>
                  <span
                    className={`font-mono text-[10px] ${
                      active ? 'font-bold text-[#B8452A]' : textSecondary
                    }`}
                  >
                    {chapter.code}
                  </span>
                  <span
                    className={`block h-[1.5px] transition-all ${
                      active
                        ? 'w-7 bg-[#B8452A]'
                        : isDarkStage
                          ? 'w-3 bg-[#EAE6DD]/35 group-hover:w-5'
                          : 'w-3 bg-[#1D1D1F]/35 group-hover:w-5'
                    }`}
                  />
                </button>
              </li>
            )
          })}
        </ol>
      </aside>

      {/* ── 左下角建筑图签栏（Title Block） ── */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed bottom-4 left-4 z-20 hidden border px-3.5 py-2 font-mono text-[10px] tracking-[0.14em] backdrop-blur-sm sm:block ${cardSurface}`}
      >
        <div className="flex items-center gap-3.5">
          <span>DWG · {currentChapter.drawingNo}</span>
          <span className="opacity-45">|</span>
          <span>STAGE {currentChapter.code} / 06</span>
          <span className="opacity-45">|</span>
          <span>{REFERENCE_RESIDENCE_META.name}</span>
          <span className="opacity-45">|</span>
          <span>{REFERENCE_RESIDENCE_META.areaSqm.toFixed(1)} m²</span>
        </div>
      </div>

      {/* ── 移动端底部轻量阶段切换胶囊（零横向溢出） ── */}
      <div
        className={`fixed inset-x-3 bottom-3 z-20 flex items-center justify-between border px-3 py-2 backdrop-blur-md lg:hidden ${cardSurface}`}
      >
        <div className="min-w-0 font-mono text-[11px]">
          <span className="font-semibold text-[#B8452A]">{currentChapter.code}</span>
          <span className="mx-1.5 opacity-40">/</span>
          <span className="truncate">{currentChapter.shortLabel}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {STAGE_CHAPTERS.map((chapter) => (
            <button
              key={chapter.code}
              type="button"
              onClick={() => scrollToStage(chapter.index)}
              aria-label={`跳至第 ${chapter.code} 步：${chapter.shortLabel}`}
              className={`h-2 transition-all ${
                chapter.index === activeStage
                  ? 'w-5 bg-[#B8452A]'
                  : isDarkStage
                    ? 'w-2 bg-[#EAE6DD]/30'
                    : 'w-2 bg-[#1D1D1F]/28'
              }`}
            />
          ))}
        </div>
      </div>

      {/* ── 右侧房间配置档案抽屉（点击 10.7m×10.6m 改善三居房间按钮展开并聚焦真 3D 视角） ── */}
      {selectedRoom && (
        <aside
          role="dialog"
          aria-label={`${selectedRoom.name}全屋智能配置档案`}
          className={`fixed top-16 right-4 bottom-16 z-30 flex w-[calc(100vw-2rem)] max-w-sm flex-col border shadow-2xl backdrop-blur-xl sm:right-6 sm:bottom-6 ${cardSurface}`}
        >
          <div className={`flex items-start justify-between border-b px-5 py-4 ${borderHairline}`}>
            <div>
              <p className="font-mono text-[10px] tracking-[0.2em] text-[#B8452A] uppercase">
                ROOM DOSSIER · {selectedRoom.enName}
              </p>
              <h3 className={`mt-1 text-lg font-semibold tracking-tight ${textPrimary}`}>
                {selectedRoom.name}{' '}
                <span className={`font-mono text-xs font-normal ${textSecondary}`}>
                  {selectedRoom.areaSqm.toFixed(1)} m²
                </span>
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setSelectedRoomId(null)}
              aria-label="关闭房间配置面板"
              className={`border p-1.5 transition-colors ${borderHairline} hover:border-[#B8452A] hover:text-[#B8452A]`}
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <div className={`border p-3 ${borderHairline}`}>
              <p className={`font-mono text-[10px] tracking-[0.16em] uppercase ${textSecondary}`}>
                场景联动 · SCENES
              </p>
              <p className="mt-1 text-xs font-semibold text-[#B8452A]">{selectedRoom.sceneLabel}</p>
              <p className={`mt-1.5 text-xs leading-relaxed ${textSecondary}`}>
                {selectedRoom.sceneSummary}
              </p>
            </div>

            <div>
              <p
                className={`mb-2 font-mono text-[10px] tracking-[0.16em] uppercase ${textSecondary}`}
              >
                已落位智能点位 · DEVICES
              </p>
              <ul className={`divide-y border-y ${borderHairline}`}>
                {selectedRoom.devices.map((dev, i) => {
                  const sub = SUBSYSTEM_MAP.get(dev.subsystem)
                  return (
                    <li
                      key={`${dev.subsystem}-${i}`}
                      className="flex items-center justify-between gap-3 py-2.5 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: sub?.colorHex ?? '#B8452A' }}
                        />
                        <span className="truncate">{dev.label}</span>
                      </div>
                      <span className={`shrink-0 font-mono ${textSecondary}`}>×{dev.qty}</span>
                    </li>
                  )
                })}
              </ul>
            </div>
          </div>

          <div className={`border-t px-5 py-3.5 ${borderHairline}`}>
            <Link
              href="/demo"
              className="flex w-full items-center justify-center gap-1.5 bg-[#B8452A] px-4 py-2 text-xs font-medium text-[#FAF7F2] transition-opacity hover:opacity-90"
            >
              进入 /demo 全屏漫游此 10.7m×10.6m 三居
              <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </aside>
      )}

      {/* ── 右侧实时报价单抽屉（10.7m×10.6m 改善三居 · 业主参考价 / 集成商留白报价双模式） ── */}
      {quoteDrawerOpen && !selectedRoom && (
        <aside
          data-slot="casa-serra-quote-drawer"
          role="dialog"
          aria-label="10.7m×10.6m 改善三居单源报价清单"
          className={`fixed top-16 right-4 bottom-16 z-30 flex w-[calc(100vw-2rem)] max-w-md flex-col border shadow-2xl backdrop-blur-xl sm:right-6 sm:bottom-6 ${cardSurface}`}
        >
          <div className={`flex items-start justify-between border-b px-5 py-4 ${borderHairline}`}>
            <div>
              <p className="font-mono text-[10px] tracking-[0.2em] text-[#B8452A] uppercase">
                LIVE SPECIFICATION · {REFERENCE_RESIDENCE_META.name}
              </p>
              <h3 className={`mt-1 text-base font-semibold ${textPrimary}`}>
                改善三居点位汇总报价清单（{REFERENCE_RESIDENCE_META.areaSqm.toFixed(1)} m²）
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setQuoteDrawerOpen(false)
                setQuoteDismissed(true)
              }}
              aria-label="收起报价清单"
              className={`border p-1.5 transition-colors ${borderHairline} hover:border-[#B8452A] hover:text-[#B8452A]`}
            >
              <X className="size-4" />
            </button>
          </div>

          <div className={`border-b px-5 py-3 ${borderHairline}`}>
            <div className={`grid grid-cols-2 border p-0.5 text-xs ${borderHairline}`}>
              <button
                type="button"
                onClick={() => setQuoteMode('owner')}
                className={`py-1.5 font-medium transition-colors ${
                  quoteMode === 'owner'
                    ? 'bg-[#B8452A] text-[#FAF7F2]'
                    : `${textSecondary} hover:${textPrimary}`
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
                    : `${textSecondary} hover:${textPrimary}`
                }`}
              >
                集成商留白报价
              </button>
            </div>
            <p className={`mt-2 text-[11px] leading-relaxed ${textSecondary}`}>
              {quoteMode === 'owner'
                ? '按 10 间功能区实景智能点位自动汇总参考预算；点击条目可在左侧真 3D 中聚焦对应房间。'
                : '全量价格自动留白为「待定价」，零电商比价外链，集成商可直接发给客户或填入自有报价。'}
            </p>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-3">
            <ul className={`divide-y ${borderHairline}`}>
              {REFERENCE_RESIDENCE_QUOTE_ITEMS.map((item) => {
                const sub = SUBSYSTEM_MAP.get(item.subsystem)
                const subtotal = item.qty * item.referenceUnitPrice
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => twinHostRef.current?.focusRoom(item.primaryRoomId)}
                      className="flex w-full items-start justify-between gap-3 py-2.5 text-left text-xs transition-colors hover:text-[#B8452A]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="size-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: sub?.colorHex ?? '#B8452A' }}
                          />
                          <span className="truncate font-medium">{item.productName}</span>
                        </div>
                        <p className={`mt-0.5 text-[11px] ${textSecondary}`}>
                          {item.systemName} · {item.spec}
                        </p>
                      </div>
                      <div className="shrink-0 text-right font-mono">
                        <div>
                          ×{item.qty} {item.unit}
                        </div>
                        <div
                          className={`mt-0.5 text-[11px] ${
                            quoteMode === 'owner' ? 'font-semibold text-[#B8452A]' : textSecondary
                          }`}
                        >
                          {quoteMode === 'owner' ? formatCny(subtotal) : '待定价'}
                        </div>
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>

          <div className={`border-t px-5 py-4 ${borderHairline}`}>
            <div className="flex items-baseline justify-between">
              <span className={`text-xs ${textSecondary}`}>
                {quoteMode === 'owner' ? '10.7m×10.6m 改善三居参考合计' : '集成商留白报价单状态'}
              </span>
              <span className="font-mono text-lg font-semibold text-[#B8452A]">
                {quoteMode === 'owner' ? formatCny(referenceTotal) : '待填入报价'}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Link
                href="/demo"
                className={`flex items-center justify-center gap-1 border px-3 py-2 text-xs font-medium transition-colors ${borderHairline} hover:border-[#B8452A] hover:text-[#B8452A]`}
              >
                打开全屏 3D 示例
              </Link>
              <Link
                href="/express"
                className="flex items-center justify-center gap-1 bg-[#B8452A] px-3 py-2 text-xs font-medium text-[#FAF7F2] transition-opacity hover:opacity-90"
              >
                上传我的户型图
                <ArrowRight className="size-3.5" />
              </Link>
            </div>
          </div>
        </aside>
      )}

      {/* ── 主滚动叙事层（pointer-events-none 外壳 + pointer-events-auto 窄卡片，确保不遮挡真 3D 拖拽旋转） ── */}
      <main className="pointer-events-none relative z-10">
        {/* ══ STAGE 00 · 开篇卷首（左置克制卡片，右侧完整露出 10.7m×10.6m 真实平面布置图） ══ */}
        <section
          id="stage-00"
          ref={(el) => {
            sectionRefs.current[0] = el
          }}
          aria-labelledby="hero-title"
          className="mx-auto flex min-h-[92svh] max-w-[1440px] flex-col justify-between px-4 pt-20 pb-16 sm:px-8 sm:pt-24 lg:pr-44"
        >
          <div
            className={`pointer-events-auto max-w-[440px] border p-5 backdrop-blur-md sm:p-7 ${cardSurface}`}
          >
            <p className="font-mono text-[10px] tracking-[0.22em] text-[#B8452A] uppercase">
              {STAGE_CHAPTERS[0].eyebrow}
            </p>
            <h1
              id="hero-title"
              className={`mt-2.5 text-3xl leading-[1.16] font-semibold tracking-tight sm:text-4xl ${textPrimary}`}
            >
              {STAGE_CHAPTERS[0].title}
            </h1>
            <p className={`mt-3 text-sm leading-relaxed ${textSecondary}`}>
              {STAGE_CHAPTERS[0].description}
            </p>

            <ol
              aria-label="六步工作流"
              className={`mt-4 flex flex-wrap items-center gap-1.5 border-y py-2.5 font-mono text-[11px] ${borderHairline} ${textSecondary}`}
            >
              {STAGE_CHAPTERS.slice(1).map((step, i) => (
                <li key={step.code} className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => scrollToStage(step.index)}
                    className="transition-colors hover:text-[#B8452A]"
                  >
                    <span className="text-[#B8452A]">{step.code}</span> {step.shortLabel}
                  </button>
                  {i < 5 && <span className="opacity-35">→</span>}
                </li>
              ))}
            </ol>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <Link
                href="/demo"
                className="inline-flex items-center gap-2 bg-[#B8452A] px-4 py-2.5 text-xs font-medium text-[#FAF7F2] transition-opacity hover:opacity-90 sm:text-sm"
              >
                <Box className="size-4" />
                进入示例项目（3D 空间）
              </Link>
              <Link
                href="/express"
                className={`inline-flex items-center gap-2 border px-4 py-2.5 text-xs font-medium transition-colors sm:text-sm ${borderHairline} ${textPrimary} hover:border-[#B8452A] hover:text-[#B8452A]`}
              >
                <Upload className="size-4" />
                上传平面图
              </Link>
            </div>
          </div>

          <div className="mt-6 flex items-center">
            <button
              type="button"
              onClick={() => scrollToStage(1)}
              className={`pointer-events-auto inline-flex items-center gap-2 border px-3.5 py-2 font-mono text-xs tracking-wider backdrop-blur-sm transition-colors ${cardSurface} hover:border-[#B8452A] hover:text-[#B8452A]`}
            >
              <span>向下滚动 · 展开 2D → 3D 实时演进</span>
              <ArrowDown className="size-3.5" />
            </button>
          </div>
        </section>

        {/* ══ STAGE 01 · 2D 户型图输入 ══ */}
        <section
          id="stage-01"
          ref={(el) => {
            sectionRefs.current[1] = el
          }}
          aria-labelledby="stage-01-title"
          className="mx-auto flex min-h-[78svh] max-w-[1440px] items-center px-4 py-14 sm:px-8 lg:pr-44"
        >
          <div
            className={`pointer-events-auto max-w-[380px] border p-5 backdrop-blur-md sm:p-6 ${cardSurface}`}
          >
            <p className="font-mono text-[10px] tracking-[0.2em] text-[#B8452A] uppercase">
              {STAGE_CHAPTERS[1].eyebrow}
            </p>
            <h2
              id="stage-01-title"
              className={`mt-2 text-2xl font-semibold tracking-tight ${textPrimary}`}
            >
              {STAGE_CHAPTERS[1].title}
            </h2>
            <p className={`mt-2.5 text-sm leading-relaxed ${textSecondary}`}>
              {STAGE_CHAPTERS[1].description}
            </p>
            <ul
              className={`mt-4 space-y-1.5 border-t pt-3.5 text-xs ${borderHairline} ${textSecondary}`}
            >
              <li className="flex items-center gap-2">
                <Check className="size-3.5 shrink-0 text-[#B8452A]" />
                支持手机翻拍、PDF、PNG / JPG 与原始 CAD 截图
              </li>
              <li className="flex items-center gap-2">
                <Check className="size-3.5 shrink-0 text-[#B8452A]" />
                示例户型：{REFERENCE_RESIDENCE_META.name}（
                {REFERENCE_RESIDENCE_META.dimensionsLabel}）
              </li>
            </ul>
          </div>
        </section>

        {/* ══ STAGE 02 · 智能规范复刻 ══ */}
        <section
          id="stage-02"
          ref={(el) => {
            sectionRefs.current[2] = el
          }}
          aria-labelledby="stage-02-title"
          className="mx-auto flex min-h-[78svh] max-w-[1440px] items-center px-4 py-14 sm:px-8 lg:pr-44"
        >
          <div
            className={`pointer-events-auto max-w-[380px] border p-5 backdrop-blur-md sm:p-6 ${cardSurface}`}
          >
            <p className="font-mono text-[10px] tracking-[0.2em] text-[#B8452A] uppercase">
              {STAGE_CHAPTERS[2].eyebrow}
            </p>
            <h2
              id="stage-02-title"
              className={`mt-2 text-2xl font-semibold tracking-tight ${textPrimary}`}
            >
              {STAGE_CHAPTERS[2].title}
            </h2>
            <p className={`mt-2.5 text-sm leading-relaxed ${textSecondary}`}>
              {STAGE_CHAPTERS[2].description}
            </p>
            <div
              className={`mt-4 grid grid-cols-3 gap-2 border-t pt-3.5 font-mono text-[11px] ${borderHairline}`}
            >
              <div>
                <div className="text-base font-semibold text-[#B8452A]">10 间</div>
                <div className={textSecondary}>闭合功能区</div>
              </div>
              <div>
                <div className="text-base font-semibold">10.7×10.6m</div>
                <div className={textSecondary}>毫米级尺标</div>
              </div>
              <div>
                <div className="text-base font-semibold">2.80 m</div>
                <div className={textSecondary}>标准层高</div>
              </div>
            </div>
          </div>
        </section>

        {/* ══ STAGE 03 · 全屋强弱电与智能点位布局 ══ */}
        <section
          id="stage-03"
          ref={(el) => {
            sectionRefs.current[3] = el
          }}
          aria-labelledby="stage-03-title"
          className="mx-auto flex min-h-[82svh] max-w-[1440px] items-center px-4 py-14 sm:px-8 lg:pr-44"
        >
          <div
            className={`pointer-events-auto max-w-[390px] border p-5 backdrop-blur-md sm:p-6 ${cardSurface}`}
          >
            <p className="font-mono text-[10px] tracking-[0.2em] text-[#B8452A] uppercase">
              {STAGE_CHAPTERS[3].eyebrow}
            </p>
            <h2
              id="stage-03-title"
              className={`mt-2 text-2xl font-semibold tracking-tight ${textPrimary}`}
            >
              {STAGE_CHAPTERS[3].title}
            </h2>
            <p className={`mt-2.5 text-sm leading-relaxed ${textSecondary}`}>
              {STAGE_CHAPTERS[3].description}
            </p>

            <div className={`mt-3.5 flex flex-wrap gap-1.5 border-t pt-3.5 ${borderHairline}`}>
              {SMART_SUBSYSTEMS.map((sub) => (
                <span
                  key={sub.id}
                  className={`inline-flex items-center gap-1.5 border px-2 py-0.5 text-[11px] ${borderHairline}`}
                >
                  <span
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: sub.colorHex }}
                  />
                  {sub.name}
                </span>
              ))}
            </div>

            <div className={`mt-3.5 border-t pt-3 ${borderHairline}`}>
              <p
                className={`mb-2 font-mono text-[10px] tracking-[0.16em] uppercase ${textSecondary}`}
              >
                点击房间查看配置档案
              </p>
              <div className="flex flex-wrap gap-1.5">
                {REFERENCE_RESIDENCE_ROOMS.slice(0, 6).map((room) => (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => handleSelectRoom(room.id)}
                    className={`border px-2 py-1 text-xs transition-colors ${
                      selectedRoomId === room.id
                        ? 'border-[#B8452A] bg-[#B8452A] text-[#FAF7F2]'
                        : `${borderHairline} hover:border-[#B8452A] hover:text-[#B8452A]`
                    }`}
                  >
                    [ + ] {room.name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ══ STAGE 04 · 真实 twin-3d 2D→3D 升维空间（白天 / 夜间 / 暖居水地暖透视 + 鼠标拖拽 360° 旋转） ══ */}
        <section
          id="stage-04"
          ref={(el) => {
            sectionRefs.current[4] = el
          }}
          aria-labelledby="stage-04-title"
          className="mx-auto flex min-h-[92svh] max-w-[1440px] items-center px-4 py-14 sm:px-8 lg:pr-44"
        >
          <div
            className={`pointer-events-auto max-w-[390px] border p-5 backdrop-blur-md sm:p-6 ${cardSurface}`}
          >
            <p className="font-mono text-[10px] tracking-[0.2em] text-[#B8452A] uppercase">
              {STAGE_CHAPTERS[4].eyebrow}
            </p>
            <h2
              id="stage-04-title"
              className={`mt-2 text-2xl font-semibold tracking-tight ${textPrimary}`}
            >
              {STAGE_CHAPTERS[4].title}
            </h2>
            <p className={`mt-2.5 text-sm leading-relaxed ${textSecondary}`}>
              {STAGE_CHAPTERS[4].description}
            </p>

            {/* 真实 twin-3d 三态光影与地暖透视一键切换 */}
            <div className={`mt-4 border-t pt-3.5 ${borderHairline}`}>
              <p
                className={`mb-2 font-mono text-[10px] tracking-[0.16em] uppercase ${textSecondary}`}
              >
                实时 3D 光影与暖居透视
              </p>
              <div className={`grid grid-cols-3 border p-0.5 text-[11px] ${borderHairline}`}>
                <button
                  type="button"
                  onClick={() => setVisualMode3d('day')}
                  aria-pressed={visualMode3d === 'day'}
                  className={`inline-flex items-center justify-center gap-1 py-2 font-medium transition-colors ${
                    visualMode3d === 'day'
                      ? 'bg-[#B8452A] text-[#FAF7F2]'
                      : `${textSecondary} hover:${textPrimary}`
                  }`}
                >
                  <Sun className="size-3.5" />
                  白天自然光
                </button>
                <button
                  type="button"
                  onClick={() => setVisualMode3d('night')}
                  aria-pressed={visualMode3d === 'night'}
                  className={`inline-flex items-center justify-center gap-1 py-2 font-medium transition-colors ${
                    visualMode3d === 'night'
                      ? 'bg-[#F2EFE8] text-[#141418]'
                      : `${textSecondary} hover:${textPrimary}`
                  }`}
                >
                  <Moon className="size-3.5" />
                  夜间暖光
                </button>
                <button
                  type="button"
                  onClick={() => setVisualMode3d('heating')}
                  aria-pressed={visualMode3d === 'heating'}
                  className={`inline-flex items-center justify-center gap-1 py-2 font-medium transition-colors ${
                    visualMode3d === 'heating'
                      ? 'bg-[#C95A2B] text-[#FAF7F2]'
                      : `${textSecondary} hover:${textPrimary}`
                  }`}
                >
                  <Flame className="size-3.5" />
                  地暖透视
                </button>
              </div>

              <div
                className={`mt-2.5 flex items-center justify-between gap-2 text-[11px] ${textSecondary}`}
              >
                <span className="inline-flex items-center gap-1">
                  <Move3d className="size-3.5 text-[#B8452A]" />
                  右侧画面可直接鼠标拖拽旋转 3D
                </span>
                <Link
                  href="/demo"
                  className="shrink-0 font-medium text-[#B8452A] underline underline-offset-4"
                >
                  全屏控制 →
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* ══ STAGE 05 · 点位单源实时报价 ══ */}
        <section
          id="stage-05"
          ref={(el) => {
            sectionRefs.current[5] = el
          }}
          aria-labelledby="stage-05-title"
          className="mx-auto flex min-h-[84svh] max-w-[1440px] items-center px-4 py-14 sm:px-8 lg:pr-44"
        >
          <div
            className={`pointer-events-auto max-w-[390px] border p-5 backdrop-blur-md sm:p-6 ${cardSurface}`}
          >
            <p className="font-mono text-[10px] tracking-[0.2em] text-[#B8452A] uppercase">
              {STAGE_CHAPTERS[5].eyebrow}
            </p>
            <h2
              id="stage-05-title"
              className={`mt-2 text-2xl font-semibold tracking-tight ${textPrimary}`}
            >
              {STAGE_CHAPTERS[5].title}
            </h2>
            <p className={`mt-2.5 text-sm leading-relaxed ${textSecondary}`}>
              {STAGE_CHAPTERS[5].description}
            </p>

            <div className={`mt-4 space-y-2.5 border-t pt-3.5 ${borderHairline}`}>
              <div className={`grid grid-cols-2 border p-0.5 text-xs ${borderHairline}`}>
                <button
                  type="button"
                  onClick={() => {
                    setQuoteMode('owner')
                    setQuoteDrawerOpen(true)
                    setSelectedRoomId(null)
                  }}
                  className={`py-1.5 font-medium transition-colors ${
                    quoteMode === 'owner'
                      ? 'bg-[#B8452A] text-[#FAF7F2]'
                      : `${textSecondary} hover:${textPrimary}`
                  }`}
                >
                  业主参考价 · {formatCny(referenceTotal)}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuoteMode('integrator')
                    setQuoteDrawerOpen(true)
                    setSelectedRoomId(null)
                  }}
                  className={`py-1.5 font-medium transition-colors ${
                    quoteMode === 'integrator'
                      ? 'bg-[#1D1D1F] text-[#FAF7F2]'
                      : `${textSecondary} hover:${textPrimary}`
                  }`}
                >
                  集成商留白报价
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setQuoteDrawerOpen((v) => !v)
                  setSelectedRoomId(null)
                  setQuoteDismissed(false)
                }}
                className={`flex w-full items-center justify-center gap-2 border px-4 py-2 text-xs font-medium transition-colors ${borderHairline} hover:border-[#B8452A] hover:text-[#B8452A]`}
              >
                <FileSpreadsheet className="size-3.5" />
                {quoteDrawerOpen
                  ? '收起 10.7m×10.6m 改善三居完整报价清单'
                  : '展开 10.7m×10.6m 改善三居完整报价清单'}
              </button>
            </div>
          </div>
        </section>

        {/* ══ STAGE 06 · 尾页总览：两大核心选择 + #desktop 专业版桌面端 ══ */}
        <section
          id="stage-06"
          ref={(el) => {
            sectionRefs.current[6] = el
          }}
          aria-labelledby="closing-title"
          className="mx-auto max-w-[1160px] px-4 pt-16 pb-24 sm:px-8 sm:pt-24"
        >
          <div
            className={`pointer-events-auto border p-6 backdrop-blur-xl sm:p-10 lg:p-12 ${cardSurface}`}
          >
            <div className="max-w-2xl">
              <p className="font-mono text-[11px] tracking-[0.22em] text-[#B8452A] uppercase">
                {STAGE_CHAPTERS[6].eyebrow}
              </p>
              <h2
                id="closing-title"
                className={`mt-3 text-3xl leading-[1.18] font-semibold tracking-tight sm:text-4xl ${textPrimary}`}
              >
                {STAGE_CHAPTERS[6].title}
              </h2>
              <p className={`mt-3.5 text-sm leading-relaxed sm:text-base ${textSecondary}`}>
                {STAGE_CHAPTERS[6].description}
              </p>
            </div>

            {/* 两大核心选择：进入示例项目（3D 空间） vs 开始创建我的项目（上传平面图） */}
            <div className="mt-7 grid gap-4 md:grid-cols-2">
              <Link
                href="/demo"
                className={`group flex flex-col justify-between border p-6 transition-all hover:border-[#B8452A] ${borderHairline} ${
                  isDarkStage ? 'bg-[#1F2026]/90' : 'bg-[#F8F5EE]/92'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] tracking-[0.18em] text-[#B8452A] uppercase">
                      OPTION 01 · LIVE 3D DEMO
                    </span>
                    <Box className="size-5 text-[#B8452A]" />
                  </div>
                  <h3 className={`mt-3 text-xl font-semibold tracking-tight ${textPrimary}`}>
                    进入示例项目（3D 空间）
                  </h3>
                  <p className={`mt-2 text-xs leading-relaxed sm:text-sm ${textSecondary}`}>
                    免登录直接全屏漫游 10.7m×10.6m 改善三居真 3D
                    空间，自由控制全屋灯光、昼夜天气、水地暖透视、2D 点位与报价清单。
                  </p>
                </div>
                <div className="mt-6 inline-flex items-center gap-2 text-sm font-medium text-[#B8452A]">
                  <span>立即漫游真 3D 空间</span>
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                </div>
              </Link>

              <Link
                href="/express"
                className="group flex flex-col justify-between border border-[#B8452A] bg-[#B8452A] p-6 text-[#FAF7F2] transition-opacity hover:opacity-95"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] tracking-[0.18em] text-[#FAF7F2]/80 uppercase">
                      OPTION 02 · START YOUR PLAN
                    </span>
                    <Sparkles className="size-5 text-[#FAF7F2]" />
                  </div>
                  <h3 className="mt-3 text-xl font-semibold tracking-tight text-[#FAF7F2]">
                    开始创建我的项目（上传平面图）
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#FAF7F2]/85 sm:text-sm">
                    上传你手头的户型图或 CAD 截图，浏览器内自动规范化、布点位、生成 3D
                    空间与业主/集成商双版报价单。
                  </p>
                </div>
                <div className="mt-6 inline-flex items-center gap-2 text-sm font-medium text-[#FAF7F2]">
                  <span>上传平面图 · 网页极速出方案</span>
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                </div>
              </Link>
            </div>

            {desktopAllowed && (
              <div className="mt-4">
                <Link
                  href="/projects"
                  className={`inline-flex items-center gap-2 border px-5 py-2.5 text-sm font-medium transition-colors ${borderHairline} hover:border-[#B8452A] hover:text-[#B8452A]`}
                >
                  <Layers className="size-4" />
                  进入工作台
                  <ArrowRight className="size-4" />
                </Link>
              </div>
            )}

            {/* ── #desktop 专业版桌面端下载区块（严格保持 e2e/smoke.mjs 发布状态契约） ── */}
            <div id="desktop" className={`mt-9 border-t pt-7 ${borderHairline}`}>
              <div className="grid items-center gap-6 lg:grid-cols-[1fr_auto]">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] tracking-[0.18em] text-[#B8452A] uppercase">
                      FMKJ PRO DESKTOP
                    </span>
                    {desktopVersion && (
                      <span
                        className={`border px-1.5 py-0.5 font-mono text-[10px] ${borderHairline} ${textSecondary}`}
                      >
                        v{desktopVersion}
                      </span>
                    )}
                  </div>
                  <h3 className={`text-lg font-semibold tracking-tight ${textPrimary}`}>
                    面向专业设计师与全屋智能集成商的桌面工作台
                  </h3>
                  <p className={`max-w-2xl text-xs leading-relaxed sm:text-sm ${textSecondary}`}>
                    完整支持多楼层大宅点位、8 章横版客户提案、6
                    种报价版式、施工合同与水电交底打包导出，并享独立桌面性能与私有产品库管理。
                  </p>

                  <div className="flex flex-wrap items-center gap-2.5 pt-2">
                    {hasDesktopRelease ? (
                      <>
                        {winAsset && (
                          <a
                            href={`${DESKTOP_DOWNLOADS_PATH}/latest/windows`}
                            className={`inline-flex items-center gap-2 border px-4 py-2 text-xs font-medium transition-colors ${borderHairline} hover:border-[#B8452A] hover:text-[#B8452A]`}
                          >
                            <Download className="size-3.5" />
                            <span>Windows 安装包</span>
                            <span className={`font-mono text-[10px] ${textSecondary}`}>
                              {formatBytes(winAsset.size)}
                            </span>
                          </a>
                        )}
                        {macArmAsset && (
                          <a
                            href={`${DESKTOP_DOWNLOADS_PATH}/latest/mac-arm64`}
                            className={`inline-flex items-center gap-2 border px-4 py-2 text-xs font-medium transition-colors ${borderHairline} hover:border-[#B8452A] hover:text-[#B8452A]`}
                          >
                            <Download className="size-3.5" />
                            <span>macOS (Apple 芯片)</span>
                            <span className={`font-mono text-[10px] ${textSecondary}`}>
                              {formatBytes(macArmAsset.size)}
                            </span>
                          </a>
                        )}
                        {macX64Asset && (
                          <a
                            href={`${DESKTOP_DOWNLOADS_PATH}/latest/mac-x64`}
                            className={`inline-flex items-center gap-2 border px-4 py-2 text-xs font-medium transition-colors ${borderHairline} hover:border-[#B8452A] hover:text-[#B8452A]`}
                          >
                            <Download className="size-3.5" />
                            <span>macOS (Intel)</span>
                            <span className={`font-mono text-[10px] ${textSecondary}`}>
                              {formatBytes(macX64Asset.size)}
                            </span>
                          </a>
                        )}
                        {macFallbackAsset && (
                          <a
                            href={`${DESKTOP_DOWNLOADS_PATH}/latest/mac-arm64`}
                            className={`inline-flex items-center gap-2 border px-4 py-2 text-xs font-medium transition-colors ${borderHairline} hover:border-[#B8452A] hover:text-[#B8452A]`}
                          >
                            <Download className="size-3.5" />
                            <span>macOS 安装包</span>
                            <span className={`font-mono text-[10px] ${textSecondary}`}>
                              {formatBytes(macFallbackAsset.size)}
                            </span>
                          </a>
                        )}
                        <Link
                          href="/download"
                          className={`inline-flex items-center gap-1 px-2 py-2 text-xs font-medium ${textSecondary} hover:text-[#B8452A]`}
                        >
                          全部版本与安装说明
                          <ArrowRight className="size-3.5" />
                        </Link>
                      </>
                    ) : (
                      <Link
                        href="/download"
                        className={`inline-flex items-center gap-2 border px-4 py-2 text-xs font-medium transition-colors ${borderHairline} hover:border-[#B8452A] hover:text-[#B8452A]`}
                      >
                        <Download className="size-3.5" />
                        查看桌面端下载页
                        <ArrowRight className="size-3.5" />
                      </Link>
                    )}
                  </div>
                </div>

                <div className={`flex items-center gap-3.5 border p-3 ${borderHairline}`}>
                  <div className="shrink-0 bg-white p-1.5">
                    <Image
                      src={wechatQrUrl}
                      alt={wechatQrCaption}
                      width={76}
                      height={76}
                      unoptimized
                      className="size-[76px] object-contain"
                    />
                  </div>
                  <div className="space-y-1 text-xs">
                    <p className="font-semibold">{wechatQrCaption}</p>
                    <p className={`text-[11px] leading-relaxed ${textSecondary}`}>
                      领专业版体验码
                      <br />
                      部署与团队合作咨询
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* 建筑图签式极简页脚 */}
            <footer
              className={`mt-7 flex flex-wrap items-center justify-between gap-4 border-t pt-5 text-xs ${borderHairline} ${textSecondary}`}
            >
              <div className="flex items-center gap-2">
                <span className="inline-block size-2 bg-[#B8452A]" aria-hidden="true" />
                <span className={`font-medium ${textPrimary}`}>{APP_NAME}</span>
                <span>· {COMPANY_NAME}</span>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <Link href="/demo" className="hover:text-[#B8452A]">
                  3D 示例空间
                </Link>
                <Link href="/express" className="hover:text-[#B8452A]">
                  极速出方案
                </Link>
                <Link href="/download" className="hover:text-[#B8452A]">
                  桌面专业版
                </Link>
                <Link href="/catalog" className="hover:text-[#B8452A]">
                  产品库
                </Link>
              </div>
            </footer>
          </div>
        </section>
      </main>
    </div>
  )
}
