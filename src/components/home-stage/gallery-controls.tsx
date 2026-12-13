import {
  ArrowDownToLine,
  ArrowUpRight,
  Box,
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
  return (
    <label className="gallery-select">
      <value.icon aria-hidden className="size-5" strokeWidth={1.5} />
      <small>{label}</small>
      <strong>{value.label}</strong>
      <ChevronDown aria-hidden className="size-3.5 opacity-60" />
      <select
        aria-label={label}
        value={value.id}
        onChange={(event) => {
          const next = options.find((option) => option.id === event.target.value)
          if (next) onSelect(next)
        }}
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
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
          <nav id="gallery-installers" popover="auto" aria-label="选择安装包">
            {platforms.map(({ target, name }) => (
              <a key={target} href={`${DESKTOP_DOWNLOADS_PATH}/latest/${target}`}>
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
