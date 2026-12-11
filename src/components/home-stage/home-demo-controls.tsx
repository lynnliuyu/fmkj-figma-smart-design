import {
  ArrowRight,
  Car,
  Film,
  Home,
  Moon,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Zap,
} from 'lucide-react'

import type { Twin3dDeviceCommand, Twin3dSceneId } from '@/lib/twin3d-payload'
import {
  STANDARD_TWIN3D_SCENES,
  type StandardTwin3dSceneIconKey,
  type StandardTwin3dSceneSpec,
} from '@/lib/twin3d-standard-scenes'

import type { AutomationScriptSpec } from './proposal-catalog'
import { HERO_MORPH_STAGES, type HeroMorphStageMeta } from './stage-data'
import {
  HOME_DEMOS,
  VILLA_AUTOMATION_SCRIPTS,
  VILLA_QUICK_CONTROLS,
  type HomeDemoId,
} from './villa-stage-data'

const VILLA_SCRIPT_ICONS = [Car, Zap, ShieldCheck, Snowflake]

const STANDARD_SCENE_ICONS: Record<StandardTwin3dSceneIconKey, typeof Home> = {
  home: Home,
  sparkles: Sparkles,
  film: Film,
  moon: Moon,
  shield: ShieldCheck,
}

export function HomeDemoSwitcher({
  selected,
  onSelect,
  track,
  active,
  idle,
}: {
  selected: HomeDemoId
  onSelect: (id: HomeDemoId) => void
  track: string
  active: string
  idle: string
}) {
  return (
    <nav
      aria-label="旗舰示例切换"
      className={`pointer-events-auto grid grid-cols-2 gap-0.5 lg:grid-cols-1 ${track}`}
    >
      {HOME_DEMOS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          data-demo-select={id}
          aria-pressed={id === selected}
          onClick={() => onSelect(id)}
          className={`rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap ${id === selected ? active : idle}`}
        >
          {label}
        </button>
      ))}
    </nav>
  )
}

export function VillaScriptList({
  selected,
  onSelect,
  accent,
  idle,
  border,
}: {
  selected: string | null
  onSelect: (script: AutomationScriptSpec) => void
  accent: string
  idle: string
  border: string
}) {
  return (
    <section className={`pointer-events-auto mt-4 border-t pt-3 ${border}`}>
      <h2 className={`text-xs font-medium ${accent}`}>人·车·家剧本</h2>
      <ul className="mt-2 space-y-0.5">
        {VILLA_AUTOMATION_SCRIPTS.map((script, index) => {
          const Icon = VILLA_SCRIPT_ICONS[index] ?? Home
          const active = selected === script.id
          return (
            <li key={script.id}>
              <button
                type="button"
                data-script-btn={script.id}
                aria-pressed={active}
                onClick={() => onSelect(script)}
                className={`flex min-h-8 w-full items-center gap-2 rounded-md px-1.5 text-left text-xs whitespace-nowrap ${active ? accent : idle}`}
              >
                <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                {script.title}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function VillaStandardScenes({
  selectedSceneId,
  onSelectScene,
  isDarkChrome,
  textSecondary,
  accentDotBg,
}: {
  selectedSceneId: Twin3dSceneId | null
  onSelectScene: (scene: StandardTwin3dSceneSpec) => void
  isDarkChrome: boolean
  textSecondary: string
  accentDotBg: string
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className={`text-[10.5px] font-medium tracking-[0.04em] ${textSecondary}`}>
          全屋场景
        </span>
        <span className={`text-[10px] tracking-[0.02em] ${textSecondary}`}>5 套标准</span>
      </div>
      <div role="group" aria-label="全屋标准场景切换" className="mt-1.5 grid grid-cols-2 gap-1">
        {STANDARD_TWIN3D_SCENES.map((scene, index) => {
          const Icon = STANDARD_SCENE_ICONS[scene.iconKey]
          const active = selectedSceneId === scene.sceneId
          const spanFull = index === STANDARD_TWIN3D_SCENES.length - 1
          return (
            <button
              key={scene.id}
              type="button"
              data-standard-scene-btn={scene.sceneId}
              aria-pressed={active}
              onClick={() => onSelectScene(scene)}
              className={`flex min-h-[28px] items-center justify-between gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                spanFull ? 'col-span-2' : ''
              } ${
                active
                  ? isDarkChrome
                    ? 'border-[#DFC293]/40 bg-[#DFC293]/[0.14] text-[#E5CCA3]'
                    : 'border-[#6D502E]/40 bg-[#8B6B43]/[0.12] text-[#523B1F]'
                  : isDarkChrome
                    ? 'border-transparent bg-transparent text-[#D0CDC5] hover:bg-white/[0.06] hover:text-[#F4F1EA]'
                    : 'border-transparent bg-transparent text-[#2C2B28] hover:bg-black/[0.05] hover:text-[#18181B]'
              }`}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <Icon
                  aria-hidden="true"
                  className={`size-3 shrink-0 ${active ? 'opacity-100' : 'opacity-70'}`}
                />
                <span className="truncate">{scene.label}</span>
              </span>
              {active && (
                <span
                  className={`inline-flex size-1.5 shrink-0 rounded-full ${accentDotBg}`}
                  aria-hidden="true"
                />
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function VillaMobileStandardScenes({
  selectedSceneId,
  onSelectScene,
  isDarkChrome,
}: {
  selectedSceneId: Twin3dSceneId | null
  onSelectScene: (scene: StandardTwin3dSceneSpec) => void
  isDarkChrome: boolean
}) {
  return (
    <div role="group" aria-label="移动端全屋标准场景切换" className="grid grid-cols-3 gap-1">
      {STANDARD_TWIN3D_SCENES.map((scene, index) => {
        const active = selectedSceneId === scene.sceneId
        const spanTwo = index === STANDARD_TWIN3D_SCENES.length - 1
        return (
          <button
            key={scene.id}
            type="button"
            data-mobile-standard-scene-btn={scene.sceneId}
            aria-pressed={active}
            onClick={() => onSelectScene(scene)}
            className={`flex min-h-[28px] items-center justify-center rounded-lg border px-1.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
              spanTwo ? 'col-span-2' : ''
            } ${
              active
                ? isDarkChrome
                  ? 'border-[#DFC293]/40 bg-[#DFC293]/[0.16] text-[#E5CCA3]'
                  : 'border-[#6D502E]/40 bg-[#8B6B43]/[0.12] text-[#523B1F]'
                : isDarkChrome
                  ? 'border-white/[0.08] bg-white/[0.04] text-[#D0CDC5]'
                  : 'border-black/[0.08] bg-black/[0.03] text-[#2C2B28]'
            }`}
          >
            {scene.label}
          </button>
        )
      })}
    </div>
  )
}

export function VillaMobileEvolutionBar({
  currentStage,
  isAutoPlaying,
  showReplayIcon,
  autoPlayLabel,
  isDarkChrome,
  hairlineBorder,
  textSecondary,
  accentText,
  onJumpStage,
  onToggleAutoPlay,
  onOpenProposal,
}: {
  currentStage: HeroMorphStageMeta
  isAutoPlaying: boolean
  showReplayIcon: boolean
  autoPlayLabel: string
  isDarkChrome: boolean
  hairlineBorder: string
  textSecondary: string
  accentText: string
  onJumpStage: (anchorProgress: number) => void
  onToggleAutoPlay: () => void
  onOpenProposal: () => void
}) {
  return (
    <div className={`flex items-center justify-between gap-2 border-b pb-1.5 ${hairlineBorder}`}>
      <nav aria-label="移动端空间演进阶段" className="flex items-center gap-0.5">
        {HERO_MORPH_STAGES.map((stage) => {
          const isCurrent = currentStage.id === stage.id
          return (
            <button
              key={stage.id}
              type="button"
              title={`${stage.code} ${stage.shortLabel}`}
              aria-current={isCurrent ? 'step' : undefined}
              onClick={() => onJumpStage(stage.anchorProgress)}
              className={`min-h-[24px] rounded px-1.5 font-mono text-[10.5px] tabular-nums transition-colors ${
                isCurrent
                  ? `font-semibold ${accentText}`
                  : `${textSecondary} ${isDarkChrome ? 'hover:text-[#F4F1EA]' : 'hover:text-[#18181B]'}`
              }`}
            >
              {stage.code}
            </button>
          )
        })}
      </nav>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          data-action="mobile-toggle-autoplay"
          onClick={onToggleAutoPlay}
          className={`inline-flex min-h-[26px] items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
            isDarkChrome
              ? 'border-white/[0.14] bg-white/[0.08] text-[#F4F1EA]'
              : 'border-black/[0.12] bg-black/[0.05] text-[#18181B]'
          }`}
        >
          {isAutoPlaying ? (
            <Pause aria-hidden="true" className="size-2.5" />
          ) : showReplayIcon ? (
            <RotateCcw aria-hidden="true" className="size-2.5" />
          ) : (
            <Play aria-hidden="true" className="size-2.5" />
          )}
          <span>{autoPlayLabel}</span>
        </button>
        <button
          type="button"
          data-action="open-proposal-drawer"
          onClick={onOpenProposal}
          className={`inline-flex min-h-[26px] items-center gap-0.5 rounded-lg border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
            isDarkChrome
              ? 'border-[#DFC293]/35 bg-[#DFC293]/[0.14] text-[#E5CCA3]'
              : 'border-[#6D502E]/35 bg-[#8B6B43]/[0.12] text-[#523B1F]'
          }`}
        >
          <span>方案</span>
          <ArrowRight aria-hidden="true" className="size-3" />
        </button>
      </div>
    </div>
  )
}

export function VillaQuickControls({
  onCommand,
  accent,
  idle,
  track,
  compact = false,
}: {
  onCommand: (command: Twin3dDeviceCommand) => void
  accent: string
  idle: string
  track: string
  compact?: boolean
}) {
  return (
    <section aria-label="人·车·家快捷控制">
      {!compact && (
        <h2 className={`mb-1.5 text-[10.5px] font-medium tracking-[0.04em] ${accent}`}>
          人·车·家快捷控制
        </h2>
      )}
      <ul className={compact ? 'grid grid-cols-3 gap-1' : 'space-y-1'}>
        {VILLA_QUICK_CONTROLS.map(({ label, actions }) => (
          <li
            key={label}
            aria-label={label}
            className={
              compact ? `grid gap-0.5 ${track}` : 'flex items-center justify-between gap-1'
            }
          >
            {!compact && <p className={`text-[11px] whitespace-nowrap ${idle}`}>{label}</p>}
            <fieldset
              aria-label={label}
              className={`min-w-0 grid grid-cols-2 ${compact ? 'gap-0' : track}`}
            >
              {actions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  onClick={() => onCommand(action.command)}
                  className={`min-h-[26px] rounded-md px-1 text-[11px] font-medium whitespace-nowrap lg:px-1.5 ${accent}`}
                >
                  {action.label}
                </button>
              ))}
            </fieldset>
          </li>
        ))}
      </ul>
    </section>
  )
}
