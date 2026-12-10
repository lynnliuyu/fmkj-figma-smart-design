'use client'

import { ChevronDown, Play } from 'lucide-react'
import { useEffect, useId, useState } from 'react'

import type { ProjectAutomationScript } from '@/lib/project-automation-scripts'
import type { Twin3dDeviceCommand } from '@/lib/twin3d-payload'

const STEP_INTERVAL_MS = 1200

export function ProjectAutomationPlayer({
  scripts,
  ready,
  sendCommands,
}: {
  scripts: ProjectAutomationScript[]
  ready: boolean
  sendCommands: (commands: Twin3dDeviceCommand[]) => void
}) {
  const panelId = useId()
  const [expanded, setExpanded] = useState(false)
  const [playback, setPlayback] = useState<{ script: ProjectAutomationScript; index: number }>()
  const step = playback?.script.steps[playback.index]
  const status = !playback ? 'idle' : !step ? 'done' : ready ? 'running' : 'waiting_3d'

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

  if (!scripts.length) return null

  return (
    <section
      data-slot="project-automation-player"
      data-playback-status={status}
      className="shrink-0 bg-[#161412] text-[#f5e5ca]"
    >
      <button
        type="button"
        aria-controls={panelId}
        aria-expanded={expanded}
        onClick={() => {
          if (expanded) setPlayback(undefined)
          setExpanded(!expanded)
        }}
        className="flex h-[42px] w-full items-center justify-between gap-2 border-t border-[#bd985a]/30 px-4 text-left text-sm hover:bg-white/5 focus-visible:outline focus-visible:outline-inset focus-visible:outline-[#e4be81]"
      >
        <span className="flex items-center gap-2">
          <Play aria-hidden="true" className="size-3.5" />
          自动化剧本
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 transition-transform ${expanded ? 'rotate-180' : ''}`}
        />
      </button>
      {expanded && (
        <div id={panelId} className="grid max-h-[min(240px,35dvh)] gap-3 overflow-auto px-4 pb-3">
          <div className="flex flex-wrap gap-2">
            {scripts.map((script) => (
              <button
                key={script.id}
                type="button"
                aria-pressed={playback?.script.id === script.id}
                onClick={() => setPlayback({ script, index: 0 })}
                className="rounded-full border border-[#bd985a]/40 px-3 py-1 text-xs hover:bg-white/10 aria-pressed:bg-[#e4be81] aria-pressed:text-[#201811]"
              >
                {script.title}
              </button>
            ))}
          </div>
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
                    className="rounded px-2 py-1 text-[#cbbda7] aria-[current=step]:bg-[#e4be81] aria-[current=step]:text-[#201811]"
                  >
                    {item.label}
                  </li>
                ))}
              </ol>
              {status === 'waiting_3d' && <p className="text-xs">正在等待 3D 空间就绪…</p>}
              {status === 'done' && <p className="text-xs">演示完成</p>}
            </>
          )}
        </div>
      )}
    </section>
  )
}
