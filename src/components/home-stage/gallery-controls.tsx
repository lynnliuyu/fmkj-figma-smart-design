import {
  ArrowDownToLine,
  ArrowUpRight,
  Box,
  Check,
  ChevronDown,
  Cloud,
  CloudRain,
  CloudSnow,
  Film,
  House,
  Moon,
  MoonStar,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { APP_NAME } from '@/lib/brand'
import {
  DESKTOP_DOWNLOADS_PATH,
  pickDesktopAsset,
  type DesktopReleaseManifest,
} from '@/lib/desktop-release-shared'
import { STANDARD_TWIN3D_SCENES } from '@/lib/twin3d-standard-scenes'

import { HOME_DEMOS, type HomeDemoId } from './villa-stage-data'

export const TIMES = [
  { id: 'day', label: '日间', icon: Sun, theme: 'sunny', solarHour: 11.2 },
  { id: 'sunset', label: '黄昏', icon: Sunset, theme: 'sunset', solarHour: 17.6 },
  { id: 'night', label: '夜晚', icon: Moon, theme: 'night', solarHour: 21.3 },
  { id: 'dawn', label: '晨曦', icon: Sunrise, theme: 'sunny', solarHour: 6.4 },
] as const

export const WEATHER = [
  { id: 'clear', label: '晴', icon: Sun },
  { id: 'cloudy', label: '阴', icon: Cloud },
  { id: 'rain', label: '雨', icon: CloudRain },
  { id: 'snow', label: '雪', icon: CloudSnow },
] as const

const sceneIcons = {
  home: House,
  sparkles: Sparkles,
  film: Film,
  moon: MoonStar,
  shield: ShieldCheck,
}
export const SCENES = STANDARD_TWIN3D_SCENES.map((scene) => ({
  ...scene,
  icon: sceneIcons[scene.iconKey],
}))

export function GallerySelect<Option extends { id: string; label: string; icon: LucideIcon }>({
  label,
  options,
  value,
  onSelect,
}: {
  label: string
  options: readonly Option[]
  value: Option
  onSelect: (option: Option) => void
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const listId = useId()

  useEffect(() => {
    if (!open) return
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
    const outside = (event: Event) => {
      const path = event.composedPath()
      if (!path.includes(trigger.current!) && !path.includes(list.current!)) setOpen(false)
    }
    const frame = trigger.current?.closest('main')?.querySelector('iframe')?.contentDocument
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    frame?.addEventListener('pointerdown', outside, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      frame?.removeEventListener('pointerdown', outside, true)
    }
  }, [open])

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  return (
    <section className="gallery-picker">
      <button
        ref={trigger}
        type="button"
        className="gallery-select"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        <value.icon aria-hidden className="size-5" strokeWidth={1.5} />
        <small>{label}</small>
        <strong>{value.label}</strong>
        <ChevronDown aria-hidden className="size-3.5 opacity-60" />
      </button>
      {open && (
        <ul ref={list} id={listId} className="gallery-menu" role="listbox" aria-label={label}>
          {options.map((option, index) => (
            <li
              role="option"
              tabIndex={-1}
              key={option.id}
              data-value={option.id}
              aria-selected={option.id === value.id}
              onClick={() => {
                close()
                onSelect(option)
              }}
              onKeyDown={(event) => {
                const { key } = event
                if (key === 'Escape') close()
                else if (key === 'Enter' || key === ' ') event.currentTarget.click()
                else if (key === 'ArrowUp' || key === 'ArrowDown') {
                  const step = key === 'ArrowUp' ? -1 : 1
                  const next = (index + step + options.length) % options.length
                  list.current?.querySelectorAll<HTMLElement>('[role="option"]')[next]?.focus()
                } else return
                event.preventDefault()
              }}
            >
              <option.icon aria-hidden size={17} strokeWidth={1.5} />
              {option.label}
              {option.id === value.id && <Check aria-hidden size={15} strokeWidth={1.6} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function PlaybackButton({ playing, onToggle }: { playing: boolean; onToggle: () => void }) {
  const Icon = playing ? Pause : Play
  const label = playing ? '暂停播放' : '自动播放'
  return (
    <button
      type="button"
      className="gallery-play"
      aria-label={label}
      title={label}
      aria-pressed={playing}
      onClick={onToggle}
    >
      <Icon className="size-4" fill="currentColor" aria-hidden />
    </button>
  )
}

function DownloadLink({ releases }: { releases: DesktopReleaseManifest }) {
  const platforms = [
    { asset: pickDesktopAsset(releases.windows, 'x64'), target: 'windows', name: 'Windows' },
    {
      asset: pickDesktopAsset(releases.mac, 'arm64', true),
      target: 'mac-arm64',
      name: 'Mac · Apple',
    },
    { asset: pickDesktopAsset(releases.mac, 'x64', true), target: 'mac-x64', name: 'Mac · Intel' },
  ].filter(({ asset }) => asset)
  return (
    <section id="desktop" aria-label="桌面客户端" className="gallery-download">
      <a href="/download">
        <ArrowDownToLine className="size-4" aria-hidden />
        下载桌面端
      </a>
      {platforms.length > 0 && (
        <>
          <button type="button" aria-label="选择安装包" popoverTarget="gallery-installers">
            <ChevronDown className="size-4" aria-hidden />
          </button>
          <nav
            id="gallery-installers"
            className="gallery-menu"
            popover="auto"
            aria-label="选择安装包"
          >
            {platforms.map(({ target, name }) => (
              <a key={target} href={`${DESKTOP_DOWNLOADS_PATH}/latest/${target}`}>
                <ArrowDownToLine aria-hidden size={16} strokeWidth={1.5} />
                {name}
              </a>
            ))}
          </nav>
        </>
      )}
    </section>
  )
}

export function GalleryHeader({
  demo,
  onDemo,
  onProposal,
  desktopAllowed,
  desktopReleases,
}: {
  demo: HomeDemoId
  onDemo: (demo: HomeDemoId) => void
  onProposal: () => void
  desktopAllowed: boolean
  desktopReleases: DesktopReleaseManifest
}) {
  return (
    <header className="gallery-header">
      <h1 className="flex items-center gap-2 text-base font-semibold tracking-widest sm:text-xl">
        <Box aria-hidden className="size-6" strokeWidth={1.4} />
        {APP_NAME}
      </h1>
      <nav aria-label="切换样板" className="gallery-demos">
        {HOME_DEMOS.map(({ id, label }) => (
          <button
            type="button"
            key={id}
            data-demo-select={id}
            aria-pressed={demo === id}
            onClick={() => onDemo(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      <button
        type="button"
        className="gallery-proposal"
        aria-haspopup="dialog"
        onClick={onProposal}
      >
        报价 / 方案 <ArrowUpRight aria-hidden className="size-4" />
      </button>
      {desktopAllowed ? (
        <a className="gallery-download" href="/projects">
          进入工作台
        </a>
      ) : (
        <DownloadLink releases={desktopReleases} />
      )}
    </header>
  )
}
