'use client'

import { Badge } from '@astryxdesign/core/Badge'
import { Divider } from '@astryxdesign/core/Divider'
import { Heading } from '@astryxdesign/core/Heading'
import { Slider } from '@astryxdesign/core/Slider'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import {
  ArrowDownToLine,
  ArrowUpRight,
  Box,
  Building2,
  Check,
  ChevronDown,
  Circle,
  Cloud,
  CloudRain,
  CloudSnow,
  Film,
  House,
  MessageCircle,
  MoonStar,
  Pause,
  Play,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trees,
  VolumeX,
  X,
} from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

import { APP_NAME } from '@/lib/brand'
import {
  DESKTOP_DOWNLOADS_PATH,
  pickDesktopAsset,
  type DesktopReleaseManifest,
} from '@/lib/desktop-release-shared'
import { STANDARD_TWIN3D_SCENES } from '@/lib/twin3d-standard-scenes'
import type { Twin3dBackdropStyle } from '@/lib/twin3d-payload'

import {
  SOLAR_MAX_HOUR,
  SOLAR_MIN_HOUR,
  SOLAR_STEP,
  TIMES,
  formatSolarHour,
  isDarkSolarTheme,
  resolveSolarPeriod,
  type SolarTimePreset,
} from './solar-time'
import { HOME_DEMOS, type HomeDemoId } from './villa-stage-data'

export { TIMES }

export const WEATHER = [
  { id: 'clear', label: '晴', detail: '澄澈天光 · 物理日影清晰投射', icon: Sun },
  { id: 'cloudy', label: '阴', detail: '柔光漫射 · 建筑质感柔和舒展', icon: Cloud },
  { id: 'rain', label: '雨', detail: '雨幕微光 · 室外湿度与天光联动', icon: CloudRain },
  { id: 'snow', label: '雪', detail: '飘雪冬境 · 室内暖意对比升温', icon: CloudSnow },
] as const

export type WeatherOption = (typeof WEATHER)[number]

/** 天气一键循环：晴 → 阴 → 雨 → 雪 → 晴 */
export function nextWeather(current: WeatherOption): WeatherOption {
  const index = WEATHER.findIndex((option) => option.id === current.id)
  return WEATHER[(index + 1) % WEATHER.length]
}

export const HOME_BACKDROP_STORAGE_KEY = 'eevee_home_backdrop_style'

export const BACKDROPS = [
  { id: 'city', label: '城市', detail: '摄影级柔焦都市天际线 · 平视接地融入', icon: Building2 },
  { id: 'garden', label: '园林', detail: '摄影级静谧庭院绿意 · 柔和地面衔接', icon: Trees },
  { id: 'pure', label: '纯净', detail: '极简建筑展厅穹顶 · 纯粹空间质感', icon: Circle },
] as const

export type BackdropOption = (typeof BACKDROPS)[number]

export function defaultBackdropForDemo(demo: HomeDemoId): Twin3dBackdropStyle {
  return demo === 'villa_garage_180' ? 'garden' : 'city'
}

export function resolveBackdropOption(id: Twin3dBackdropStyle): BackdropOption {
  return BACKDROPS.find((option) => option.id === id) ?? BACKDROPS[0]
}

export function parseHomeBackdropStyle(raw: unknown): Twin3dBackdropStyle | null {
  if (raw === 'pure' || raw === 'city' || raw === 'garden') return raw
  return null
}

/** 背景一键循环：城市 → 园林 → 纯净 → 城市 */
export function nextBackdropStyle(current: Twin3dBackdropStyle): BackdropOption {
  const index = BACKDROPS.findIndex((option) => option.id === current)
  return BACKDROPS[(index + 1) % BACKDROPS.length]
}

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

const SOLAR_MARKS = [
  { value: 6, label: '06:00' },
  { value: 12, label: '12:00' },
  { value: 18, label: '18:00' },
  { value: 23.5, label: '23:30' },
]

function useOutsideDismiss(
  open: boolean,
  setOpen: (next: boolean) => void,
  triggerRef: React.RefObject<HTMLElement | null>,
  panelRef: React.RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      const path = event.composedPath()
      if (!path.includes(triggerRef.current!) && !path.includes(panelRef.current!)) {
        setOpen(false)
      }
    }
    const frame = triggerRef.current?.closest('main')?.querySelector('iframe')?.contentDocument
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    frame?.addEventListener('pointerdown', outside, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      frame?.removeEventListener('pointerdown', outside, true)
    }
  }, [open, panelRef, setOpen, triggerRef])
}

export function SmartControlRailButton({
  open,
  onToggle,
}: {
  open: boolean
  onToggle: () => void
}) {
  return (
    <section className="gallery-picker" data-picker="smart">
      <button
        type="button"
        className="gallery-select"
        data-action="smart-control-toggle"
        aria-expanded={open}
        aria-label={open ? '收起智控面板' : '展开智控面板'}
        onClick={onToggle}
      >
        <small>全屋</small>
        <Smartphone aria-hidden className="size-3.5" strokeWidth={1.6} data-icon="smartphone" />
        <strong>智控</strong>
        <ChevronDown aria-hidden className="size-3" strokeWidth={1.5} />
      </button>
    </section>
  )
}

export function SolarTimePicker({
  solarHour,
  onPresetSelect,
  onSolarChange,
  onSolarChangeEnd,
  open: controlledOpen,
  onOpenChange,
}: {
  solarHour: number
  onPresetSelect: (preset: SolarTimePreset) => void
  onSolarChange: (hour: number) => void
  onSolarChangeEnd: (hour: number) => void
  open?: boolean
  onOpenChange?: (next: boolean) => void
}) {
  const [internalOpen, setInternalOpen] = useState(false)
  const open = controlledOpen ?? internalOpen
  const setOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(open) : next
    if (controlledOpen === undefined) setInternalOpen(resolved)
    onOpenChange?.(resolved)
  }
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const listId = useId()
  const period = resolveSolarPeriod(solarHour)
  const isDark = isDarkSolarTheme(period.theme)
  const timeText = formatSolarHour(solarHour)
  const PeriodIcon = period.icon

  useOutsideDismiss(open, setOpen, trigger, panel)

  useEffect(() => {
    if (!open) return
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
  }, [open])

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  return (
    <section className="gallery-picker" data-picker="time">
      <button
        ref={trigger}
        type="button"
        className="gallery-select"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        <small>时间</small>
        <PeriodIcon aria-hidden className="size-3.5" strokeWidth={1.5} />
        <strong className="tabular-nums">
          {timeText}
          <em>{period.label}</em>
        </strong>
        <ChevronDown aria-hidden className="size-3" strokeWidth={1.5} />
      </button>

      {open && (
        <section
          ref={panel}
          data-slot="solar-time-popover"
          className="gallery-menu gallery-solar-popover"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              close()
            }
          }}
        >
          <VStack gap={3} padding={1.5}>
            <HStack vAlign="center" hAlign="between" gap={2}>
              <VStack gap={0.5}>
                <Text type="supporting" color="secondary" weight="medium">
                  24h 日照轨迹
                </Text>
                <Text type="large" weight="semibold" hasTabularNumbers>
                  {timeText}
                </Text>
              </VStack>
              <Badge variant={isDark ? 'blue' : 'orange'} label={period.label} />
            </HStack>

            <VStack gap={1.5} className="pb-3">
              <i aria-hidden className="gallery-solar-spectrum" />
              <Slider
                label="日照时间"
                isLabelHidden
                value={solarHour}
                min={SOLAR_MIN_HOUR}
                max={SOLAR_MAX_HOUR}
                step={SOLAR_STEP}
                formatValue={formatSolarHour}
                valueDisplay="none"
                marks={SOLAR_MARKS}
                onChange={(val: number) => {
                  onSolarChange(val)
                }}
                onChangeEnd={(val: number) => {
                  onSolarChangeEnd(val)
                }}
              />
            </VStack>
          </VStack>

          <Divider />

          <ul
            ref={list}
            id={listId}
            className="gallery-solar-presets"
            role="listbox"
            aria-label="时间"
          >
            {TIMES.map((option, index) => (
              <li
                role="option"
                tabIndex={-1}
                key={option.id}
                data-value={option.id}
                aria-selected={option.id === period.id}
                onClick={() => {
                  close()
                  onPresetSelect(option)
                }}
                onKeyDown={(event) => {
                  const { key } = event
                  if (key === 'Escape') close()
                  else if (key === 'Enter' || key === ' ') event.currentTarget.click()
                  else if (key === 'ArrowUp' || key === 'ArrowDown') {
                    const step = key === 'ArrowUp' ? -1 : 1
                    const next = (index + step + TIMES.length) % TIMES.length
                    list.current?.querySelectorAll<HTMLElement>('[role="option"]')[next]?.focus()
                  } else return
                  event.preventDefault()
                }}
              >
                <option.icon aria-hidden size={16} strokeWidth={1.6} />
                <Text type="label" color="inherit">
                  {option.label}
                </Text>
                <Text
                  type="code"
                  size="sm"
                  color="secondary"
                  hasTabularNumbers
                  className="ms-auto text-[11px]"
                >
                  {formatSolarHour(option.solarHour)}
                </Text>
                {option.id === period.id && <Check aria-hidden size={14} strokeWidth={2} />}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  )
}

export type SceneOption = (typeof SCENES)[number]

/**
 * 右侧常驻无框「场景」列表（#595）：取消折叠与下拉浮层，直接纵排展示全部标准全屋场景。
 * 桌面端右对齐呼应上方「智控 / 时间」，以 1.5px 极细竖向指示线标示激活项；
 * 窄屏端自适应为一行紧凑无框横条（可横向平滑滚动且隐藏滚动条，零溢出）。
 */
export function SceneRailList({
  options,
  value,
  onSelect,
}: {
  options: readonly SceneOption[]
  value: SceneOption
  onSelect: (option: SceneOption) => void
}) {
  return (
    <section className="gallery-scenes" data-picker="scene" data-slot="scene-rail">
      <i aria-hidden className="gallery-scenes-rule" />
      <small className="gallery-scenes-heading" aria-hidden="true">
        场景
      </small>
      <nav aria-label="全屋场景" className="gallery-scene-list" data-slot="scene-list">
        {options.map((option) => {
          const active = option.id === value.id
          return (
            <button
              key={option.id}
              type="button"
              className="gallery-scene-btn"
              data-value={option.id}
              data-scene-id={option.sceneId}
              aria-pressed={active}
              title={option.summary}
              onClick={() => onSelect(option)}
            >
              <strong>{option.label}</strong>
            </button>
          )
        })}
      </nav>
    </section>
  )
}

/**
 * 顶栏无框「天气」：点击即按 晴 → 阴 → 雨 → 雪 循环切换，不再弹出下拉菜单。
 * 纯细线图标 + 文字，无展开箭头。
 */
export function WeatherCycleButton({
  weather,
  onCycle,
}: {
  weather: WeatherOption
  onCycle: () => void
}) {
  const Icon = weather.icon
  const next = nextWeather(weather)
  return (
    <button
      type="button"
      className="gallery-weather"
      data-weather-cycle={weather.id}
      aria-label={`天气：${weather.label}，点击切换为${next.label}`}
      title="点击切换天气"
      onClick={onCycle}
    >
      <small aria-hidden>天气</small>
      <Icon aria-hidden className="size-3.5" strokeWidth={1.5} />
      <strong aria-hidden>{weather.label}</strong>
    </button>
  )
}

/** 顶栏无框「背景」：点击按 城市 → 园林 → 纯净 循环切换摄影级接地背景板（#636） */
export function BackdropCycleButton({
  backdrop,
  onCycle,
}: {
  backdrop: BackdropOption
  onCycle: () => void
}) {
  const Icon = backdrop.icon
  const next = nextBackdropStyle(backdrop.id)
  return (
    <button
      type="button"
      className="gallery-weather gallery-backdrop"
      data-backdrop-cycle={backdrop.id}
      aria-label={`背景：${backdrop.label}，点击切换为${next.label}`}
      title="点击切换背景氛围"
      onClick={onCycle}
    >
      <small aria-hidden>背景</small>
      <Icon aria-hidden className="size-3.5" strokeWidth={1.5} />
      <strong aria-hidden>{backdrop.label}</strong>
    </button>
  )
}

/** 顶栏一线无框「演示」：纯图标 + 文字，播放中以主色与呼吸点提示（#579） */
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
      {playing ? (
        <i aria-hidden className="gallery-play-pulse" />
      ) : (
        <Icon aria-hidden className="size-3" fill="currentColor" strokeWidth={1.5} />
      )}
      <strong aria-hidden>{playing ? '暂停' : '演示'}</strong>
    </button>
  )
}

/** 顶栏极简无框氛围背景音乐开关（#626）：播放态呈现 3 条极柔和微动声波条，静音/待机态呈现简约静音细线图标 */
export function AmbientAudioButton({
  playing,
  muted,
  onToggle,
}: {
  playing: boolean
  muted: boolean
  onToggle: () => void
}) {
  const label = playing ? '静音背景音乐' : '开启背景音乐'
  const state = playing ? 'playing' : muted ? 'muted' : 'standby'
  return (
    <button
      type="button"
      className="gallery-audio"
      data-ambient-audio-toggle="true"
      data-audio-state={state}
      aria-label={label}
      title={label}
      aria-pressed={playing}
      onClick={onToggle}
    >
      {playing ? (
        <i aria-hidden className="gallery-audio-bars">
          <i className="gallery-audio-bar" />
          <i className="gallery-audio-bar" />
          <i className="gallery-audio-bar" />
        </i>
      ) : (
        <VolumeX aria-hidden className="size-3.5" strokeWidth={1.5} />
      )}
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
    <section id="desktop" aria-label="桌面客户端" className="gallery-download-group">
      <Link href="/download" className="gallery-link" data-tone="accent">
        <ArrowDownToLine aria-hidden className="size-3.5" strokeWidth={1.5} />
        下载桌面端
      </Link>
      {platforms.length > 0 && (
        <>
          <button
            type="button"
            aria-label="选择安装包"
            title="选择安装包"
            className="gallery-link gallery-download-caret"
            data-tone="accent"
            onClick={() => {
              const el = document.getElementById('gallery-installers') as
                | (HTMLElement & { togglePopover?: () => void })
                | null
              el?.togglePopover?.()
            }}
          >
            <ChevronDown aria-hidden className="size-3" strokeWidth={1.5} />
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

export const WECHAT_CONTACT_QR_URL = '/brand/wechat-contact-qr.jpg'
export const WECHAT_CONTACT_TITLE = '微信咨询 · 智能玩家-L宇'
export const WECHAT_CONTACT_SUBTITLE = '扫码加微信 · 方案演示 / 定制合作 / 客户端体验'

/**
 * 顶栏右侧无框「微信」入口与轻弹窗（#600）：
 * 默认态与「报价 / 方案」「下载桌面端」共用 `.gallery-link`（零底框、零边框、昼夜光晕自适应），
 * 点击展开磨砂轻卡片，支持点外部 / 点 3D iframe / 按 Esc 关闭，且与报价抽屉、时间浮层、智控互斥。
 */
export function WechatContactPopover({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const popoverId = useId()

  useOutsideDismiss(open, onOpenChange, trigger, panel)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onOpenChange(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  function close() {
    onOpenChange(false)
    trigger.current?.focus()
  }

  return (
    <section className="gallery-wechat-picker" data-picker="wechat">
      <button
        ref={trigger}
        type="button"
        className="gallery-link gallery-wechat-trigger"
        data-action="wechat-contact-toggle"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-label="微信咨询"
        title={WECHAT_CONTACT_TITLE}
        onClick={() => onOpenChange(!open)}
      >
        <MessageCircle aria-hidden className="size-3.5" strokeWidth={1.5} />
        微信
      </button>

      {open && (
        <section
          ref={panel}
          id={popoverId}
          role="dialog"
          aria-label={WECHAT_CONTACT_TITLE}
          data-slot="wechat-contact-popover"
          className="gallery-menu gallery-wechat-popover"
        >
          <header className="gallery-wechat-head">
            <VStack gap={0.5} className="min-w-0 flex-1">
              <Text type="label" weight="semibold" color="primary">
                {WECHAT_CONTACT_TITLE}
              </Text>
              <Text type="supporting" color="secondary">
                {WECHAT_CONTACT_SUBTITLE}
              </Text>
            </VStack>
            <button
              type="button"
              className="gallery-wechat-close"
              aria-label="关闭微信二维码"
              onClick={close}
            >
              <X aria-hidden className="size-3.5" strokeWidth={1.75} />
            </button>
          </header>
          <figure className="gallery-wechat-qr-frame">
            <Image
              src={WECHAT_CONTACT_QR_URL}
              alt={WECHAT_CONTACT_TITLE}
              width={888}
              height={1131}
              priority
              unoptimized
              className="gallery-wechat-qr-img"
            />
          </figure>
        </section>
      )}
    </section>
  )
}

/**
 * 方案 B · 顶栏一线无框直显（#579）：左段品牌 + 户型，中段天气（点击即切）/ 演示，
 * 右段报价、微信轻弹窗与下载；时间与场景移至视口右侧无框竖列（GalleryRail）。
 * 全部为浮于画布之上的纯文字 + 细线图标，零边框、零底板、零实心按钮。
 */
export function GalleryHeader({
  demo,
  onDemo,
  onProposal,
  wechatOpen = false,
  onWechatOpenChange,
  desktopAllowed,
  desktopReleases,
  children,
}: {
  demo: HomeDemoId
  onDemo: (demo: HomeDemoId) => void
  onProposal: () => void
  wechatOpen?: boolean
  onWechatOpenChange?: (next: boolean) => void
  desktopAllowed: boolean
  desktopReleases: DesktopReleaseManifest
  /** 顶栏中段：天气 / 演示 */
  children?: ReactNode
}) {
  return (
    <header className="gallery-header" data-slot="gallery-topbar">
      <section className="gallery-topbar-start">
        <HStack vAlign="center" gap={1.5} className="gallery-brand">
          <Box aria-hidden className="gallery-brand-mark size-4" strokeWidth={1.5} />
          <Heading level={1} weight="semibold" className="gallery-brand-title">
            {APP_NAME}
          </Heading>
        </HStack>

        <nav aria-label="切换样板" className="gallery-demos">
          {HOME_DEMOS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className="gallery-demo"
              aria-pressed={id === demo}
              data-demo-select={id}
              onClick={() => onDemo(id)}
            >
              {label}
            </button>
          ))}
        </nav>
      </section>

      {children}

      <HStack vAlign="center" gap={0} className="gallery-header-actions">
        <button type="button" className="gallery-link" aria-haspopup="dialog" onClick={onProposal}>
          报价 / 方案
          <ArrowUpRight aria-hidden className="size-3.5" strokeWidth={1.5} />
        </button>
        {onWechatOpenChange && (
          <WechatContactPopover open={wechatOpen} onOpenChange={onWechatOpenChange} />
        )}
        {desktopAllowed ? (
          <Link href="/projects" className="gallery-link" data-tone="accent">
            进入工作台
          </Link>
        ) : (
          <DownloadLink releases={desktopReleases} />
        )}
      </HStack>
    </header>
  )
}
