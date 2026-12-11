import { Car, Home, ShieldCheck, Snowflake, Zap } from 'lucide-react'

import type { Twin3dDeviceCommand } from '@/lib/twin3d-payload'

import type { AutomationScriptSpec } from './proposal-catalog'
import {
  HOME_DEMOS,
  VILLA_AUTOMATION_SCRIPTS,
  VILLA_QUICK_CONTROLS,
  type HomeDemoId,
} from './villa-stage-data'

const VILLA_SCRIPT_ICONS = [Car, Zap, ShieldCheck, Snowflake]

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
      {!compact && <h2 className={`mb-1.5 text-xs font-medium ${accent}`}>人·车·家快捷控制</h2>}
      <ul className={compact ? 'grid grid-cols-3 gap-1' : 'space-y-1'}>
        {VILLA_QUICK_CONTROLS.map(({ label, actions }) => (
          <li
            key={label}
            aria-label={label}
            className={
              compact ? `grid gap-0.5 ${track}` : 'flex items-center justify-between gap-1'
            }
          >
            {!compact && <p className={`text-xs ${idle}`}>{label}</p>}
            <fieldset
              aria-label={label}
              className={`min-w-0 grid grid-cols-2 ${compact ? 'gap-0' : track}`}
            >
              {actions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  onClick={() => onCommand(action.command)}
                  className={`min-h-7 rounded-md px-1 text-xs font-medium whitespace-nowrap lg:px-1.5 ${accent}`}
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
