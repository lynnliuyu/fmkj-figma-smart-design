import {
  ArrowRight,
  ArrowUpRight,
  Box,
  Boxes,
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
import Link from 'next/link'

import { APP_NAME } from '@/lib/brand'
import type { Twin3dDeviceCommand, Twin3dSceneId } from '@/lib/twin3d-payload'
import {
  STANDARD_TWIN3D_SCENES,
  type StandardTwin3dSceneIconKey,
  type StandardTwin3dSceneSpec,
} from '@/lib/twin3d-standard-scenes'

import type { HomeChrome } from './home-hud-tokens'
import type { AutomationScriptSpec } from './proposal-catalog'
import { HERO_MORPH_STAGES, type HeroMorphStageMeta } from './stage-data'
import {
  HOME_DEMOS,
  isVillaActionSelected,
  VILLA_AUTOMATION_SCRIPTS,
  VILLA_QUICK_CONTROLS,
  type HomeDemoId,
  type VillaControls,
} from './villa-stage-data'

export const VILLA_SCRIPT_ICONS = [Car, Zap, ShieldCheck, Snowflake]

const STANDARD_SCENE_ICONS: Record<StandardTwin3dSceneIconKey, typeof Home> = {
  home: Home,
  sparkles: Sparkles,
  film: Film,
  moon: Moon,
  shield: ShieldCheck,
}

export function HomeBrand({ chrome }: { chrome: HomeChrome }) {
  return (
    <Link
      href="/"
      className={`pointer-events-auto inline-flex shrink-0 items-center gap-1.5 text-sm font-bold whitespace-nowrap lg:gap-2 lg:text-lg ${chrome.textPrimary}`}
    >
      <Box aria-hidden="true" className={`size-5 stroke-[1.5] ${chrome.accentText}`} />
      {APP_NAME}
    </Link>
  )
}

export function AssetLabLink({ chrome }: { chrome: HomeChrome }) {
  return (
    <Link
      href="/asset-lab"
      prefetch={false}
      className={`fm-hud-assets inline-flex items-center gap-1.5 text-xs font-medium ${chrome.hud.item}`}
    >
      <Boxes aria-hidden="true" className="size-3.5" />
      3D 资产展台
      <ArrowUpRight aria-hidden="true" className="hidden size-3 xl:block" />
    </Link>
  )
}

export function HomeDemoSwitcher({
  selected,
  onSelect,
  chrome,
}: {
  selected: HomeDemoId
  onSelect: (id: HomeDemoId) => void
  chrome: HomeChrome
}) {
  return (
    <nav
      aria-label="旗舰示例切换"
      className={`fm-hud-demos pointer-events-auto grid w-full max-w-sm grid-cols-2 gap-1 lg:grid-cols-1 ${chrome.hud.group}`}
    >
      {HOME_DEMOS.map(({ id, label, code }) => (
        <button
          key={id}
          type="button"
          data-demo-select={id}
          aria-pressed={id === selected}
          onClick={() => onSelect(id)}
          className={`fm-hud-choice gap-2 text-xs font-medium ${
            id === selected ? chrome.hud.itemActive : chrome.hud.item
          }`}
        >
          <small className="font-mono text-xs tabular-nums">{code}</small> · {label}
        </button>
      ))}
    </nav>
  )
}

export function VillaScriptList({
  selected,
  onSelect,
  chrome,
}: {
  selected: string | null
  onSelect: (script: AutomationScriptSpec) => void
  chrome: HomeChrome
}) {
  return (
    <section className={`pointer-events-auto mt-3.5 border-t pt-3 ${chrome.hairlineBorder}`}>
      <h2 className={`text-[11px] font-medium tracking-[0.04em] ${chrome.accentText}`}>
        人·车·家剧本
      </h2>
      <ul className="mt-2 space-y-1">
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
                className={`fm-hud-choice w-full justify-start gap-2 px-2 text-left text-xs font-medium ${
                  active ? chrome.hud.itemActive : chrome.hud.item
                }`}
              >
                <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="truncate">{script.title}</span>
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
  chrome,
  mobile = false,
}: {
  selectedSceneId: Twin3dSceneId | null
  onSelectScene: (scene: StandardTwin3dSceneSpec) => void
  chrome: HomeChrome
  mobile?: boolean
}) {
  const { hud, textSecondary } = chrome
  const grid = (
    <div
      role="group"
      aria-label={mobile ? '移动端全屋标准场景切换' : '全屋标准场景切换'}
      className={mobile ? 'grid grid-cols-3 gap-1' : 'mt-1.5 grid grid-cols-2 gap-1'}
    >
      {STANDARD_TWIN3D_SCENES.map((scene, index) => {
        const Icon = STANDARD_SCENE_ICONS[scene.iconKey]
        const active = selectedSceneId === scene.sceneId
        const spanTwo = mobile && index === STANDARD_TWIN3D_SCENES.length - 1 ? 'col-span-2' : ''
        return (
          <button
            key={scene.id}
            type="button"
            {...(mobile
              ? { 'data-mobile-standard-scene-btn': scene.sceneId }
              : { 'data-standard-scene-btn': scene.sceneId })}
            aria-pressed={active}
            onClick={() => onSelectScene(scene)}
            className={`fm-hud-choice gap-1.5 text-xs font-medium ${spanTwo} ${active ? hud.itemActive : hud.item}`}
          >
            <Icon aria-hidden="true" className="size-3.5 shrink-0" />
            {scene.label}
          </button>
        )
      })}
    </div>
  )

  if (mobile) return grid
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className={`text-[10.5px] font-medium tracking-[0.04em] ${textSecondary}`}>
          全屋场景
        </span>
        <span className={`text-[10px] tracking-[0.02em] ${textSecondary}`}>5 套标准</span>
      </div>
      {grid}
    </div>
  )
}

export function VillaMobileEvolutionBar({
  currentStage,
  isAutoPlaying,
  showReplayIcon,
  autoPlayLabel,
  chrome,
  onJumpStage,
  onToggleAutoPlay,
  onOpenProposal,
}: {
  currentStage: HeroMorphStageMeta
  isAutoPlaying: boolean
  showReplayIcon: boolean
  autoPlayLabel: string
  chrome: HomeChrome
  onJumpStage: (anchorProgress: number) => void
  onToggleAutoPlay: () => void
  onOpenProposal: () => void
}) {
  const { hud, isDarkChrome, hairlineBorder, textSecondary, accentText } = chrome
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
              className={`fm-hud-item min-h-[24px] px-1.5 font-mono text-[11px] tabular-nums ${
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
          className={`inline-flex min-h-[26px] items-center gap-1 px-1.5 py-0.5 text-[11.5px] font-medium whitespace-nowrap ${hud.item}`}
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
          className={`inline-flex min-h-[26px] items-center gap-0.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium whitespace-nowrap ${hud.cta}`}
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
  controls,
  chrome,
  compact = false,
}: {
  onCommand: (command: Twin3dDeviceCommand, label: string) => void
  controls: VillaControls
  chrome: HomeChrome
  compact?: boolean
}) {
  const { hud, accentText, textSecondary } = chrome
  return (
    <section aria-label="人·车·家快捷控制">
      {!compact && (
        <h2 className={`mb-1.5 text-[10.5px] font-medium tracking-[0.04em] ${accentText}`}>
          人·车·家快捷控制
        </h2>
      )}
      <ul className={compact ? 'grid grid-cols-3 gap-1' : 'space-y-1.5'}>
        {VILLA_QUICK_CONTROLS.map(({ label, actions }) => (
          <li
            key={label}
            aria-label={label}
            className={compact ? 'grid gap-1 text-center' : 'fm-hud-control-row'}
          >
            <p className={`text-[11px] whitespace-nowrap ${textSecondary}`}>{label}</p>
            <fieldset
              aria-label={label}
              className={`fm-hud-segments grid min-w-0 grid-cols-2 ${hud.group}`}
            >
              {actions.map((action) => {
                const selected = isVillaActionSelected(controls, action.command)
                return (
                  <button
                    key={action.label}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onCommand(action.command, `${label} · ${action.label}`)}
                    className={`fm-hud-choice font-medium ${selected ? hud.itemActive : hud.item}`}
                  >
                    {action.label}
                  </button>
                )
              })}
            </fieldset>
          </li>
        ))}
      </ul>
    </section>
  )
}
