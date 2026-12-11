'use client'

import {
  Car,
  ChevronDown,
  Film,
  Home,
  Moon,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import type { ProjectAutomationScript } from '@/lib/project-automation-scripts'
import type { Twin3dDeviceCommand, Twin3dSceneId } from '@/lib/twin3d-payload'
import {
  STANDARD_TWIN3D_SCENES,
  buildStandardAutoDemoSteps,
  createStandardAutoDemoOrchestrator,
  isCarHomeAutomationScript,
  type StandardAutoDemoOrchestrator,
  type StandardAutoDemoSnapshot,
  type StandardTwin3dSceneIconKey,
} from '@/lib/twin3d-standard-scenes'

const STEP_INTERVAL_MS = 1200

const SCENE_ICONS: Record<StandardTwin3dSceneIconKey, typeof Home> = {
  home: Home,
  sparkles: Sparkles,
  film: Film,
  moon: Moon,
  shield: ShieldCheck,
}

const INITIAL_AUTO_DEMO_SNAPSHOT: StandardAutoDemoSnapshot = {
  status: 'idle',
  stepIndex: -1,
  totalSteps: 0,
  currentStep: null,
  activeSceneId: null,
}

export function ProjectAutomationPlayer({
  scripts,
  hasGarage = false,
  readOnly = false,
  ready,
  setScene,
  setViewMode,
  sendCommands,
}: {
  scripts: ProjectAutomationScript[]
  hasGarage?: boolean
  readOnly?: boolean
  ready: boolean
  setScene: (sceneId: Twin3dSceneId) => void
  setViewMode: (viewMode: '2d' | '3d', animate?: boolean, durationSec?: number) => void
  sendCommands: (commands: Twin3dDeviceCommand[]) => void
}) {
  const panelId = useId()
  const [expanded, setExpanded] = useState(false)
  const [playback, setPlayback] = useState<{ script: ProjectAutomationScript; index: number }>()
  const [activeSceneId, setActiveSceneId] = useState<Twin3dSceneId | null>(null)
  const [autoDemo, setAutoDemo] = useState<StandardAutoDemoSnapshot>(INITIAL_AUTO_DEMO_SNAPSHOT)

  const readyRef = useRef(ready)
  readyRef.current = ready
  const pendingSceneRef = useRef<Twin3dSceneId | null>(null)
  const orchestratorRef = useRef<StandardAutoDemoOrchestrator | null>(null)

  const carHomeScripts = useMemo(() => scripts.filter(isCarHomeAutomationScript), [scripts])
  const standardScripts = useMemo(
    () => scripts.filter((script) => !isCarHomeAutomationScript(script)),
    [scripts],
  )
  const autoDemoSteps = useMemo(
    () => buildStandardAutoDemoSteps({ scripts, hasGarage }),
    [scripts, hasGarage],
  )

  const step = playback?.script.steps[playback.index]
  const status = !playback ? 'idle' : !step ? 'done' : ready ? 'running' : 'waiting_3d'

  useEffect(() => {
    const orchestrator = createStandardAutoDemoOrchestrator({
      steps: autoDemoSteps,
      isReady: () => readyRef.current,
      handlers: {
        triggerMorphLaser: (durationSec) => {
          setActiveSceneId(null)
          setViewMode('3d', true, durationSec)
        },
        applyScene: (sceneId) => {
          setActiveSceneId(sceneId)
          setScene(sceneId)
        },
        sendCommands,
        onStateChange: (snapshot) => {
          setAutoDemo(snapshot)
        },
      },
    })
    orchestratorRef.current = orchestrator
    setAutoDemo(orchestrator.getSnapshot())
    return () => {
      orchestrator.dispose()
      if (orchestratorRef.current === orchestrator) {
        orchestratorRef.current = null
      }
    }
  }, [autoDemoSteps, sendCommands, setScene, setViewMode])

  useEffect(() => {
    if (!ready) return
    if (pendingSceneRef.current) {
      const queuedScene = pendingSceneRef.current
      pendingSceneRef.current = null
      setScene(queuedScene)
    }
    orchestratorRef.current?.notifyReady()
  }, [ready, setScene])

  useEffect(() => {
    if (!ready || !step || !playback) return
    const sendTimer = window.setTimeout(() => sendCommands(step.commands), 0)
    const advanceTimer = window.setTimeout(() => {
      setPlayback((current) =>
        current === playback ? { ...current, index: current.index + 1 } : current,
      )
    }, STEP_INTERVAL_MS)
    return () => {
      window.clearTimeout(sendTimer)
      window.clearTimeout(advanceTimer)
    }
  }, [playback, ready, sendCommands, step])

  const handleToggleAutoDemo = useCallback(() => {
    setPlayback(undefined)
    pendingSceneRef.current = null
    orchestratorRef.current?.toggle()
  }, [])

  const handleReplayAutoDemo = useCallback(() => {
    setPlayback(undefined)
    pendingSceneRef.current = null
    orchestratorRef.current?.replay()
  }, [])

  const handleSelectScene = useCallback(
    (sceneId: Twin3dSceneId) => {
      orchestratorRef.current?.stop()
      setPlayback(undefined)
      setActiveSceneId(sceneId)
      if (readyRef.current) {
        pendingSceneRef.current = null
        setScene(sceneId)
      } else {
        pendingSceneRef.current = sceneId
      }
    },
    [setScene],
  )

  const handlePlayScript = useCallback((script: ProjectAutomationScript) => {
    orchestratorRef.current?.stop()
    pendingSceneRef.current = null
    setActiveSceneId(null)
    setPlayback({ script, index: 0 })
  }, [])

  const isAutoPlaying = autoDemo.status === 'playing' || autoDemo.status === 'waiting_3d'
  const isAutoPaused = autoDemo.status === 'paused'
  const showAutoDemoMeta = autoDemo.status !== 'idle'
  const autoDemoButtonLabel = isAutoPlaying
    ? '暂停演示'
    : isAutoPaused
      ? '继续演示'
      : autoDemo.status === 'done'
        ? '重播演示'
        : '自动演示'

  const autoDemoStatusText =
    autoDemo.status === 'waiting_3d'
      ? '等待 3D 就绪…'
      : autoDemo.status === 'done'
        ? '自动演示完成'
        : autoDemo.currentStep
          ? `${String(autoDemo.stepIndex + 1).padStart(2, '0')}/${String(autoDemo.totalSteps).padStart(2, '0')} · ${autoDemo.currentStep.label}`
          : ''

  return (
    <section
      data-slot="project-automation-player"
      data-playback-status={status}
      data-autodemo-status={autoDemo.status}
      data-active-scene={activeSceneId ?? ''}
      data-has-garage={hasGarage ? 'true' : 'false'}
      data-readonly={readOnly ? 'true' : 'false'}
      className="shrink-0 border-t border-[#DFC293]/25 bg-[#141311] text-[#F4F1EA]"
    >
      {/* 全平台 3D 生成标准轻奢控制条：一键自动演示（激光扫描 + 场景轮播）+ 5 套标准全屋场景 + 自动化剧本 */}
      <div
        data-slot="project-standard-scenes-bar"
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              data-action="standard-autoplay"
              aria-pressed={isAutoPlaying}
              onClick={handleToggleAutoDemo}
              className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E4BE81] ${
                isAutoPlaying
                  ? 'border border-[#E4BE81]/55 bg-[#E4BE81]/18 text-[#F5E5CA] hover:bg-[#E4BE81]/28'
                  : 'bg-[#E4BE81] text-[#1A140E] hover:bg-[#EED09E]'
              }`}
            >
              {isAutoPlaying ? (
                <Pause aria-hidden="true" className="size-3 shrink-0" />
              ) : autoDemo.status === 'done' ? (
                <RotateCcw aria-hidden="true" className="size-3 shrink-0" />
              ) : (
                <Play aria-hidden="true" className="size-3 shrink-0" />
              )}
              <span>{autoDemoButtonLabel}</span>
            </button>
            {showAutoDemoMeta && autoDemo.status !== 'done' && (
              <button
                type="button"
                data-action="standard-autoplay-replay"
                aria-label="重播自动演示"
                title="从 2D→3D 激光扫描重播"
                onClick={handleReplayAutoDemo}
                className="inline-flex size-[30px] items-center justify-center rounded-full border border-white/15 bg-white/[0.05] text-[#DFD7C8] transition-colors hover:border-[#DFC293]/45 hover:text-[#F4F1EA]"
              >
                <RotateCcw aria-hidden="true" className="size-3" />
              </button>
            )}
          </div>

          <div role="group" aria-label="全屋标准场景" className="flex flex-wrap items-center gap-1">
            {STANDARD_TWIN3D_SCENES.map((scene) => {
              const Icon = SCENE_ICONS[scene.iconKey]
              const active = activeSceneId === scene.sceneId
              return (
                <button
                  key={scene.id}
                  type="button"
                  data-standard-scene={scene.sceneId}
                  aria-pressed={active}
                  title={scene.summary}
                  onClick={() => handleSelectScene(scene.sceneId)}
                  className={`inline-flex min-h-[28px] items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E4BE81] ${
                    active
                      ? 'border-[#E4BE81] bg-[#E4BE81] text-[#1A140E]'
                      : 'border-white/12 bg-white/[0.04] text-[#DFD7C8] hover:border-[#DFC293]/40 hover:bg-white/[0.09] hover:text-[#F4F1EA]'
                  }`}
                >
                  <Icon aria-hidden="true" className="size-3 shrink-0" />
                  <span>{scene.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {showAutoDemoMeta && (
            <span
              data-slot="standard-autoplay-status"
              role="status"
              aria-live="polite"
              className="inline-flex max-w-[240px] items-center gap-1.5 truncate rounded-full border border-[#DFC293]/30 bg-[#DFC293]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#F5E5CA]"
            >
              <span
                aria-hidden="true"
                className={`inline-flex size-1.5 shrink-0 rounded-full ${
                  autoDemo.status === 'done'
                    ? 'bg-emerald-400'
                    : isAutoPlaying
                      ? 'animate-pulse bg-[#E4BE81]'
                      : 'bg-[#C8BEA8]'
                }`}
              />
              <span className="truncate">{autoDemoStatusText}</span>
            </span>
          )}

          {hasGarage && (
            <span
              data-slot="project-car-home-badge"
              className="inline-flex items-center gap-1 rounded-full border border-[#DFC293]/35 bg-[#DFC293]/12 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-[#F2D9AE]"
            >
              <Car aria-hidden="true" className="size-3 shrink-0" />
              <span>人·车·家</span>
            </span>
          )}

          {readOnly && (
            <span className="inline-flex items-center rounded-full border border-white/14 bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-[#D0C7B5]">
              只读预览
            </span>
          )}

          {scripts.length > 0 && (
            <button
              type="button"
              aria-controls={panelId}
              aria-expanded={expanded}
              onClick={() => {
                if (expanded) setPlayback(undefined)
                setExpanded(!expanded)
              }}
              className="inline-flex min-h-[28px] items-center gap-1.5 rounded-full border border-[#DFC293]/35 bg-white/[0.04] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[#F5E5CA] transition-colors hover:bg-white/[0.10] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E4BE81]"
            >
              <Play aria-hidden="true" className="size-3 shrink-0" />
              自动化剧本
              <ChevronDown
                aria-hidden="true"
                className={`size-3.5 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
              />
            </button>
          )}
        </div>
      </div>

      {expanded && scripts.length > 0 && (
        <div
          id={panelId}
          className="grid max-h-[min(240px,35dvh)] gap-3 overflow-auto border-t border-white/10 px-3 py-3 sm:px-4"
        >
          {carHomeScripts.length > 0 && (
            <div data-slot="project-car-home-scripts" className="space-y-1.5">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#E4BE81]">
                <Car aria-hidden="true" className="size-3.5" />
                <span>人·车·家联动剧本</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {carHomeScripts.map((script) => (
                  <button
                    key={script.id}
                    type="button"
                    aria-pressed={playback?.script.id === script.id}
                    onClick={() => handlePlayScript(script)}
                    className="rounded-full border border-[#DFC293]/45 bg-[#DFC293]/10 px-3 py-1 text-xs font-medium text-[#F5E5CA] hover:bg-[#DFC293]/20 aria-pressed:bg-[#E4BE81] aria-pressed:text-[#1A140E]"
                  >
                    {script.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          {standardScripts.length > 0 && (
            <div className="space-y-1.5">
              {carHomeScripts.length > 0 && (
                <p className="text-[11px] font-medium text-[#C8BEA8]">全屋自动化剧本</p>
              )}
              <div className="flex flex-wrap gap-2">
                {standardScripts.map((script) => (
                  <button
                    key={script.id}
                    type="button"
                    aria-pressed={playback?.script.id === script.id}
                    onClick={() => handlePlayScript(script)}
                    className="rounded-full border border-[#bd985a]/40 px-3 py-1 text-xs text-[#F4F1EA] hover:bg-white/10 aria-pressed:bg-[#e4be81] aria-pressed:text-[#201811]"
                  >
                    {script.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          {playback && (
            <>
              <p className="sr-only" aria-live="polite">
                {status === 'waiting_3d' ? '正在等待 3D 空间就绪' : (step?.label ?? '演示完成')}
              </p>
              <ol className="flex flex-wrap gap-2 text-xs">
                {playback.script.steps.map((item, index) => (
                  <li
                    key={index}
                    aria-current={
                      status === 'running' && index === playback.index ? 'step' : undefined
                    }
                    className="rounded px-2 py-1 text-[#D6C7AE] aria-[current=step]:bg-[#e4be81] aria-[current=step]:text-[#201811]"
                  >
                    {item.label}
                  </li>
                ))}
              </ol>
              {status === 'waiting_3d' && (
                <p className="text-xs text-[#D6C7AE]">正在等待 3D 空间就绪…</p>
              )}
              {status === 'done' && <p className="text-xs text-emerald-300">演示完成</p>}
            </>
          )}
        </div>
      )}
    </section>
  )
}
