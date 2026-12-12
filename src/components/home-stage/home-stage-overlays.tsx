'use client'

import type { ReactNode, RefObject } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  ArrowUpRight,
  Aperture,
  Cloud,
  CloudRain,
  Download,
  FileText,
  Film,
  Flame,
  Home,
  Moon,
  Move3d,
  Pause,
  Play,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
} from 'lucide-react'

import { DESKTOP_DOWNLOADS_PATH, type DesktopAsset } from '@/lib/desktop-release-shared'
import type { Twin3dDeviceCommand, Twin3dSceneId } from '@/lib/twin3d-payload'
import type { StandardTwin3dSceneSpec } from '@/lib/twin3d-standard-scenes'

import {
  AssetLabLink,
  HomeBrand,
  VILLA_SCRIPT_ICONS,
  VillaMobileEvolutionBar,
  VillaQuickControls,
  VillaScriptList,
  VillaStandardScenes,
} from './home-demo-controls'
import { HomeControlHints, HomeFramelessProgress } from './home-frameless-hud'
import type { HomeChrome } from './home-hud-tokens'
import {
  AUTOMATION_SCRIPTS,
  HERO_MORPH_LAYERS,
  HERO_MORPH_STAGES,
  REFERENCE_RESIDENCE_META,
  formatCny,
  type AutomationScriptSpec,
  type HeroMorphLayerMeta,
  type HeroMorphStageMeta,
  type HomeWeatherId,
  type HomeWeatherPreset,
  type QuoteEcosystemPlan,
  type TimeOfDayId,
  type TimeOfDayPreset,
} from './stage-data'
import { VILLA_METRICS, type VillaControls } from './villa-stage-data'

export type MobileConsoleTab =
  | 'scene'
  | 'time'
  | 'script'
  | 'weather'
  | 'overlay'
  | 'camera'
  | 'garage'

export interface OverlayToggleItem {
  readonly action: string
  readonly label: string
  readonly active: boolean
  readonly onClick: () => void
}

export interface HomeStageHudModel {
  isVilla: boolean
  isFreeExplore: boolean
  inStage4LightingZone: boolean
  currentStage: HeroMorphStageMeta
  currentLayer: HeroMorphLayerMeta
  progressPct: number
  progressPctRef: RefObject<HTMLSpanElement | null>
  progressLineRef: RefObject<HTMLSpanElement | null>
  isAutoPlaying: boolean
  showReplayIcon: boolean
  autoPlayLabel: string
  timePresets: readonly TimeOfDayPreset[]
  weatherPresets: readonly HomeWeatherPreset[]
  scripts: readonly AutomationScriptSpec[]
  cameraPresets: readonly { id: string; label: string }[]
  timePreset: TimeOfDayPreset
  weatherPreset: HomeWeatherPreset
  activeDeviceSummary: string
  activeTimeOfDay: TimeOfDayId
  activeWeather: HomeWeatherId
  activeVillaScene: Twin3dSceneId
  villaControls: VillaControls
  activeAutomationScriptId: string | null
  focusedRoomId: string | null
  activeCinemaCamera: string
  overlayItems: readonly OverlayToggleItem[]
  activeEcosystemPlan: QuoteEcosystemPlan
  referenceTotal: number
  desktopAllowed: boolean
  desktopLinks: readonly { href: string; label: string }[]
  mobileConsoleTab: MobileConsoleTab
  demoSwitcher: ReactNode
  chrome: HomeChrome
  onSelectMobileTab: (tab: MobileConsoleTab) => void
  onJumpProgress: (p: number) => void
  onToggleAutoPlay: () => void
  onSelectTime: (id: TimeOfDayId) => void
  onSelectWeather: (id: HomeWeatherId) => void
  onSelectVillaScene: (scene: StandardTwin3dSceneSpec) => void
  onVillaCommand: (cmd: Twin3dDeviceCommand, label: string) => void
  onPreviewScript: (script: AutomationScriptSpec) => void
  onSelectCamera: (id: string) => void
  onOpenProposal: () => void
}

const STAGE_METRICS = [
  { value: '113.4 m²', label: '建筑格局', activeFromStage: 0 },
  { value: '10 区', label: '功能分区', activeFromStage: 0 },
  { value: '28 件', label: '定制与软装', activeFromStage: 1 },
  { value: '58 处', label: '智能点位', activeFromStage: 3 },
] as const

const TIME_ICONS: Record<TimeOfDayId, typeof Sun> = {
  day: Sun,
  sunset: Sunset,
  night: Moon,
  dawn: Sunrise,
}
const WEATHER_ICONS: Record<HomeWeatherId, typeof Sun> = {
  clear: Sun,
  cloudy: Cloud,
  rain: CloudRain,
  snow: Snowflake,
}
const SCRIPT_ICONS: Record<string, typeof Home> = {
  'script-welcome-home': Home,
  'script-cinema': Film,
  'script-guest-welcome': Sparkles,
  'script-gentle-night': Moon,
  'script-away-guard': ShieldCheck,
  'script-kitchen-safety': Flame,
}
const MOBILE_TABS_VILLA = [
  { id: 'scene', label: '场景' },
  { id: 'script', label: '剧本' },
  { id: 'garage', label: '车家' },
  { id: 'time', label: '时段' },
  { id: 'weather', label: '天气' },
  { id: 'overlay', label: '透视' },
  { id: 'camera', label: '机位' },
] as const
const MOBILE_TABS_RESIDENCE = [
  { id: 'script', label: '剧本' },
  { id: 'time', label: '时段' },
  { id: 'weather', label: '天气' },
  { id: 'overlay', label: '透视' },
  { id: 'camera', label: '机位' },
] as const

function TimeGrid({ s, mobile = false }: { s: HomeStageHudModel; mobile?: boolean }) {
  const { hud } = s.chrome
  const cols = s.isVilla ? 'grid-cols-4' : 'grid-cols-3'
  return (
    <div
      role={mobile ? undefined : 'group'}
      aria-label={mobile ? undefined : '时段天光切换'}
      className={mobile ? `grid gap-1 ${cols}` : `mt-1.5 grid ${cols} gap-0.5 ${hud.group}`}
    >
      {s.timePresets.map((t) => {
        const Icon = TIME_ICONS[t.id]
        const active = s.activeTimeOfDay === t.id
        return (
          <button
            key={t.id}
            type="button"
            {...(mobile ? {} : { 'data-time-btn': t.id })}
            aria-pressed={active}
            onClick={() => s.onSelectTime(t.id)}
            className={`fm-hud-choice gap-1 font-medium ${active ? hud.itemActive : hud.item}`}
          >
            <Icon aria-hidden="true" className="size-3 shrink-0" />
            {t.label}
          </button>
        )
      })}
    </div>
  )
}

function WeatherGrid({ s, mobile = false }: { s: HomeStageHudModel; mobile?: boolean }) {
  const { hud } = s.chrome
  const cols = s.isVilla ? 'grid-cols-4' : 'grid-cols-3'
  return (
    <div
      role={mobile ? undefined : 'group'}
      aria-label={mobile ? undefined : '独立天气情境切换'}
      className={mobile ? `grid gap-1 ${cols}` : `mt-1.5 grid ${cols} gap-0.5 ${hud.group}`}
    >
      {s.weatherPresets.map((w) => {
        const Icon = WEATHER_ICONS[w.id]
        const active = s.activeWeather === w.id
        return (
          <button
            key={w.id}
            type="button"
            {...(mobile ? {} : { 'data-weather-btn': w.id })}
            aria-pressed={active}
            onClick={() => s.onSelectWeather(w.id)}
            className={`fm-hud-choice gap-1 font-medium tabular-nums ${active ? hud.itemActive : hud.item}`}
          >
            <Icon aria-hidden="true" className="size-3 shrink-0" />
            {w.label}
            {mobile && <span className="opacity-70">{w.outdoorTempC}°</span>}
          </button>
        )
      })}
    </div>
  )
}

function OverlayGrid({ s, mobile = false }: { s: HomeStageHudModel; mobile?: boolean }) {
  const { hud, isDarkChrome, accentDotBg } = s.chrome
  return (
    <div
      role={mobile ? undefined : 'group'}
      aria-label={mobile ? undefined : '空间透视叠加开关'}
      className={mobile ? 'grid grid-cols-3 gap-1' : `mt-1.5 grid grid-cols-3 gap-0.5 ${hud.group}`}
    >
      {s.overlayItems.map((item) => (
        <button
          key={item.action}
          type="button"
          {...(mobile ? {} : { 'data-action': item.action })}
          aria-pressed={item.active}
          onClick={item.onClick}
          className={`fm-hud-choice gap-1.5 font-medium ${item.active ? hud.itemActive : hud.item}`}
        >
          <span
            className={`inline-flex size-1.5 shrink-0 rounded-full transition-colors ${
              item.active
                ? mobile
                  ? accentDotBg
                  : isDarkChrome
                    ? 'bg-[#DFC293] shadow-[0_0_6px_rgba(223,194,147,0.6)]'
                    : 'bg-[#8B6B43]'
                : isDarkChrome
                  ? 'bg-white/[0.18]'
                  : 'bg-black/[0.16]'
            }`}
            aria-hidden="true"
          />
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  )
}

function CameraButtons({ s, mobile = false }: { s: HomeStageHudModel; mobile?: boolean }) {
  const { hud } = s.chrome
  const current = s.focusedRoomId ?? s.activeCinemaCamera
  return (
    <div
      role={mobile ? undefined : 'group'}
      aria-label={mobile ? undefined : '电影级机位切换'}
      className={
        mobile
          ? 'grid grid-cols-4 gap-1'
          : `fm-hud-cameras pointer-events-auto inline-flex items-center gap-1 ${hud.group}`
      }
    >
      {s.cameraPresets.map((preset) => {
        const active = current === preset.id
        return (
          <button
            key={preset.id}
            type="button"
            data-cinema-preset={preset.id}
            aria-pressed={active}
            onClick={() => s.onSelectCamera(preset.id)}
            className={`fm-hud-choice gap-1.5 font-medium tracking-wide lg:px-4 ${active ? hud.itemActive : hud.item}`}
          >
            {!mobile && preset.id === 'overview' && (
              <Aperture aria-hidden="true" className="size-3.5" />
            )}
            {preset.label}
          </button>
        )
      })}
    </div>
  )
}

export function HomeStageChrome({
  s,
  showCameraDock,
}: {
  s: HomeStageHudModel
  showCameraDock: boolean
}) {
  const {
    isDarkChrome,
    hud,
    textPrimary,
    textSecondary,
    textMuted,
    hairlineBorder,
    accentText,
    accentDotBg,
  } = s.chrome
  const mobileTabs = s.isVilla ? MOBILE_TABS_VILLA : MOBILE_TABS_RESIDENCE

  return (
    <>
      {showCameraDock && (
        <div
          data-slot="home-cinema-cameras"
          className={`pointer-events-none fixed inset-x-0 bottom-6 z-30 hidden flex-col items-center gap-2 px-4 pt-3 pb-2 [contain:layout_style_paint] lg:flex ${hud.halo}`}
        >
          <HomeControlHints
            variant="desktop"
            isFreeExplore={s.isFreeExplore}
            isDarkChrome={isDarkChrome}
            hud={hud}
          />
          <CameraButtons s={s} />
        </div>
      )}

      {/* 桌面端左侧栏 */}
      <aside
        aria-label="品牌与空间演进解说"
        data-slot="desktop-left-rail"
        className={`fm-hud-rail pointer-events-none fixed inset-y-0 left-0 z-30 hidden w-[204px] flex-col justify-between px-4 pt-6 pb-10 [contain:layout_style_paint] lg:flex xl:w-[216px] min-[88rem]:w-64 min-[88rem]:px-6 ${hud.halo}`}
      >
        <div className="pointer-events-auto">
          <HomeBrand chrome={s.chrome} />
          <section className="mt-4">{s.demoSwitcher}</section>
          {!s.isVilla && (
            <p className={`mt-2 pl-2 text-xs tracking-tight tabular-nums ${textSecondary}`}>
              {REFERENCE_RESIDENCE_META.name}
            </p>
          )}
        </div>

        <div className="my-auto py-3">
          <h1
            className={`text-lg leading-snug font-bold tracking-tight xl:text-xl min-[88rem]:text-[22px] ${textPrimary}`}
          >
            {s.isVilla ? (
              <>
                人·车·家
                <br />
                双车位独栋别墅
              </>
            ) : (
              <>
                每一套全屋智能，
                <br />
                都始于一张平面图。
              </>
            )}
          </h1>

          {(!s.isVilla || !s.isFreeExplore) && (
            <div className={`mt-3.5 border-t pt-3 ${hairlineBorder}`}>
              <div className="flex items-center justify-between gap-2">
                <p
                  className={`text-[11.5px] font-medium tracking-tight tabular-nums ${accentText}`}
                >
                  {s.currentLayer.code} · {s.currentLayer.shortLabel}
                </p>
                <span className={`font-mono text-[10.5px] tabular-nums ${textMuted}`}>
                  {s.currentStage.code} / 04
                </span>
              </div>
              <p className={`mt-1 min-h-10 text-xs leading-relaxed text-balance ${textSecondary}`}>
                {s.currentLayer.caption}
              </p>
              <div
                data-slot="morph-layer-rail"
                aria-label="2D 到 3D 分层演进进度"
                className="mt-2.5 grid grid-cols-6 gap-1.5"
              >
                {HERO_MORPH_LAYERS.map((layer) => {
                  const active = layer.index === s.currentLayer.index
                  const passed = layer.index < s.currentLayer.index
                  return (
                    <button
                      key={layer.id}
                      type="button"
                      data-layer-btn={layer.id}
                      title={`${layer.code} ${layer.shortLabel}`}
                      aria-current={active ? 'step' : undefined}
                      onClick={() =>
                        s.onJumpProgress(
                          layer.index === HERO_MORPH_LAYERS.length - 1
                            ? 1.0
                            : (layer.scrollRange[0] + layer.scrollRange[1]) * 0.5,
                        )
                      }
                      className={`pointer-events-auto h-[3px] rounded-full transition-all ${
                        active
                          ? accentDotBg
                          : passed
                            ? isDarkChrome
                              ? 'bg-[#F4F1EA]/40'
                              : 'bg-[#18181B]/40'
                            : isDarkChrome
                              ? 'bg-white/[0.10]'
                              : 'bg-black/[0.10]'
                      }`}
                    />
                  )
                })}
              </div>
            </div>
          )}

          <dl
            className={`mt-3.5 grid grid-cols-2 gap-x-3 gap-y-2.5 border-t pt-3 ${hairlineBorder}`}
          >
            {(s.isVilla ? VILLA_METRICS : STAGE_METRICS).map((m) => {
              const lit = s.currentStage.index >= m.activeFromStage
              return (
                <div key={m.label}>
                  <dt
                    className={`text-[10.5px] tracking-[0.02em] transition-colors duration-300 ${lit ? textSecondary : textMuted}`}
                  >
                    {m.label}
                  </dt>
                  <dd
                    className={`mt-0.5 text-base font-medium tracking-tight tabular-nums transition-colors duration-300 ${lit ? textPrimary : textMuted}`}
                  >
                    {m.value}
                  </dd>
                </div>
              )
            })}
          </dl>

          {s.isVilla ? (
            <VillaScriptList
              selected={s.activeAutomationScriptId}
              onSelect={s.onPreviewScript}
              chrome={s.chrome}
            />
          ) : (
            <div
              data-slot="climate-summary-card"
              className={`mt-3.5 border-t pt-3 ${hairlineBorder}`}
            >
              <p
                className={`text-[11.5px] leading-[1.48] font-medium tabular-nums transition-colors duration-300 ${s.inStage4LightingZone ? textPrimary : textSecondary}`}
              >
                {s.timePreset.label} · {s.weatherPreset.climateTitle} · 室外{' '}
                {s.weatherPreset.outdoorTempC}°C →{' '}
                <span className="whitespace-nowrap">
                  室内{' '}
                  <span className={accentText}>{s.weatherPreset.indoorTempC.toFixed(1)}°C</span>
                </span>
              </p>
              <p
                className={`mt-1 text-[11px] leading-[1.5] transition-colors duration-300 ${s.inStage4LightingZone ? textSecondary : textMuted}`}
              >
                湿度 {s.weatherPreset.humidityPct}% · {s.activeDeviceSummary}
              </p>
            </div>
          )}
        </div>

        <div className="pointer-events-auto space-y-2.5">
          <div className="flex flex-col gap-2">
            <Link
              href="/express"
              className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium tracking-wide ${hud.cta}`}
            >
              <span>上传平面图</span>
              <ArrowRight className="size-3.5" />
            </Link>
            <button
              type="button"
              data-action="open-proposal-drawer"
              onClick={s.onOpenProposal}
              className={`inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-[12.5px] font-medium tracking-[0.01em] ${hud.ghost}`}
            >
              <FileText className={`size-3.5 ${accentText}`} />
              <span>查看方案</span>
            </button>
          </div>

          <div
            id="desktop"
            className={`space-y-1.5 border-t pt-2.5 text-[11.5px] ${hairlineBorder} ${textSecondary}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-y-1">
              <Link
                href="/download"
                className={`inline-flex items-center gap-1 transition-colors hover:underline underline-offset-4 ${textSecondary}`}
              >
                <Download className="size-3" />
                <span>下载专业版</span>
              </Link>
              <AssetLabLink chrome={s.chrome} />
              {s.desktopAllowed && (
                <Link
                  href="/projects"
                  className={`inline-flex items-center gap-0.5 font-medium hover:underline underline-offset-4 ${textPrimary}`}
                >
                  <span>进入工作台</span>
                  <ArrowUpRight className="size-3" />
                </Link>
              )}
            </div>
            {s.desktopLinks.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
                {s.desktopLinks.map((dl) => (
                  <a
                    key={dl.label}
                    href={dl.href}
                    className={`hover:underline underline-offset-2 ${accentText}`}
                  >
                    {dl.label}
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* 桌面端右侧栏 */}
      <aside
        aria-label="演进进度与空间互动控制台"
        data-slot="desktop-right-rail"
        className={`fm-hud-rail pointer-events-none fixed inset-y-0 right-0 z-30 hidden w-[204px] flex-col justify-between px-4 pt-6 pb-10 [contain:layout_style_paint] lg:flex xl:w-[216px] min-[88rem]:w-64 min-[88rem]:px-6 ${hud.halo}`}
      >
        <HomeFramelessProgress
          stages={HERO_MORPH_STAGES}
          currentStage={s.currentStage}
          statusLabel={
            s.isFreeExplore
              ? '自由探索中'
              : s.isVilla
                ? s.isAutoPlaying
                  ? '激光演进中'
                  : '别墅演进中'
                : '向下滚动演进'
          }
          statusAccent={s.isFreeExplore}
          progressPct={s.progressPct}
          progressPctRef={s.progressPctRef}
          progressLineRef={s.progressLineRef}
          isAutoPlaying={s.isAutoPlaying}
          showReplayIcon={s.showReplayIcon}
          autoPlayLabel={s.autoPlayLabel}
          accentText={accentText}
          textSecondary={textSecondary}
          hud={hud}
          onJumpStage={s.onJumpProgress}
          onToggleAutoPlay={s.onToggleAutoPlay}
        />

        <div className="fm-hud-console pointer-events-auto my-auto space-y-3 py-3">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <span className={`text-[10.5px] font-medium tracking-[0.04em] ${textSecondary}`}>
                时段天光
              </span>
              <span className={`font-mono text-[10.5px] tabular-nums ${accentText}`}>
                {s.timePreset.timeLabel}
              </span>
            </div>
            <TimeGrid s={s} />
          </div>

          <div className={`border-t pt-3 ${hairlineBorder}`}>
            <div className="flex items-baseline justify-between gap-2">
              <span className={`text-[10.5px] font-medium tracking-[0.04em] ${textSecondary}`}>
                天气情境
              </span>
              <span className={`font-mono text-[10.5px] tabular-nums ${accentText}`}>
                {s.weatherPreset.outdoorTempC}° → {s.weatherPreset.indoorTempC.toFixed(1)}°
              </span>
            </div>
            <WeatherGrid s={s} />
          </div>

          {s.isVilla ? (
            <>
              <div className={`border-t pt-2.5 ${hairlineBorder}`}>
                <VillaStandardScenes
                  selectedSceneId={s.activeVillaScene}
                  onSelectScene={s.onSelectVillaScene}
                  chrome={s.chrome}
                />
              </div>
              <section className={`border-t pt-2.5 ${hairlineBorder}`}>
                <VillaQuickControls
                  controls={s.villaControls}
                  onCommand={s.onVillaCommand}
                  chrome={s.chrome}
                />
              </section>
            </>
          ) : (
            <div className={`border-t pt-3 ${hairlineBorder}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[10.5px] font-medium tracking-[0.04em] ${textSecondary}`}>
                  场景剧本
                </span>
                <span className={`text-[10px] tracking-[0.02em] ${textMuted}`}>6 套联动</span>
              </div>
              <div
                role="group"
                aria-label="自动化剧本逐条演示"
                className="mt-1.5 grid grid-cols-2 gap-1"
              >
                {AUTOMATION_SCRIPTS.map((script) => {
                  const Icon = SCRIPT_ICONS[script.id] ?? Sparkles
                  const active = s.activeAutomationScriptId === script.id
                  return (
                    <button
                      key={script.id}
                      type="button"
                      data-script-btn={script.id}
                      aria-pressed={active}
                      onClick={() => s.onPreviewScript(script)}
                      className={`fm-hud-choice gap-1.5 text-xs font-medium ${
                        active ? hud.itemActive : hud.item
                      }`}
                    >
                      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                      {script.shortTitle}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className={`border-t pt-3 ${hairlineBorder}`}>
            <p className={`text-[10.5px] font-medium tracking-[0.04em] ${textSecondary}`}>
              空间透视
            </p>
            <OverlayGrid s={s} />
            <p
              className={`mt-2.5 flex items-center gap-1.5 text-[10.5px] leading-snug ${textMuted}`}
            >
              <Move3d
                className={`size-3 shrink-0 ${s.isFreeExplore ? accentText : 'opacity-70'}`}
              />
              <span>点画面设备亦可直控</span>
            </p>
          </div>
        </div>

        <div className="pointer-events-auto">
          <button
            type="button"
            data-action="open-proposal-drawer"
            data-slot="home-budget-pill"
            onClick={s.onOpenProposal}
            className={`group ${hud.item} fm-hud-item-start flex w-full flex-col items-start border-t px-0 pt-2.5 pb-1 text-left ${hairlineBorder}`}
          >
            {s.isVilla ? (
              <span className={`text-[11px] font-medium ${textSecondary}`}>
                全屋交付样板 · 按户型定制
              </span>
            ) : (
              <span className={`text-[11px] font-medium ${textSecondary}`}>
                {s.activeEcosystemPlan.shortName} · 参考预算{' '}
                <strong className={`font-mono font-medium tabular-nums ${textPrimary}`}>
                  {formatCny(s.referenceTotal)}
                </strong>
              </span>
            )}
            <span
              className={`mt-1 inline-flex items-center gap-1 text-[12px] font-medium tracking-[0.01em] ${accentText}`}
            >
              <span>查看全屋交付方案书</span>
              <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </button>
        </div>
      </aside>

      {/* 移动端浮标 */}
      <div
        data-slot="mobile-top-mark"
        className={`pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between px-3 pt-3 pb-1 whitespace-nowrap [contain:layout_style_paint] lg:hidden ${hud.halo}`}
      >
        <HomeBrand chrome={s.chrome} />
        <div className="pointer-events-auto flex items-center gap-1.5">
          <AssetLabLink chrome={s.chrome} />
          <button
            type="button"
            data-action="open-proposal-drawer"
            onClick={s.onOpenProposal}
            className={`${hud.ghost} ${hud.halo} rounded-full px-2 py-1.5 text-xs font-medium`}
          >
            查看方案
          </button>
          <Link
            href="/express"
            className={`inline-flex items-center justify-center rounded-full px-3 py-1.5 text-xs font-medium ${hud.cta}`}
          >
            上传平面图
          </Link>
        </div>
      </div>

      <section
        className={`pointer-events-none fixed inset-x-0 top-14 z-30 flex justify-center px-3 lg:hidden ${hud.halo}`}
      >
        {s.demoSwitcher}
      </section>

      <div
        data-slot="mobile-bottom-pill"
        className={`pointer-events-none fixed inset-x-0 bottom-4 z-30 flex flex-col items-center gap-2.5 px-3 py-4 [contain:layout_style_paint] lg:hidden ${hud.halo}`}
      >
        <HomeControlHints
          variant="mobile"
          isFreeExplore={s.isFreeExplore}
          isDarkChrome={isDarkChrome}
          hud={hud}
        />
        {!s.inStage4LightingZone ? (
          <div
            className={`pointer-events-auto flex max-w-[92vw] items-center gap-2 rounded-full px-3.5 py-2 text-[12px] ${hud.veil}`}
          >
            <span className={`shrink-0 font-medium tabular-nums ${accentText}`}>
              {s.currentLayer.code} · {s.currentLayer.shortLabel}
            </span>
            <span className={`truncate font-medium ${textPrimary}`}>{s.currentLayer.caption}</span>
            <button
              type="button"
              onClick={s.onToggleAutoPlay}
              className={`ml-0.5 inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${hud.cta}`}
            >
              {s.isAutoPlaying ? <Pause className="size-2.5" /> : <Play className="size-2.5" />}
              <span>{s.isAutoPlaying ? '暂停' : '演进'}</span>
            </button>
          </div>
        ) : (
          <div
            className={`pointer-events-auto flex w-full max-w-[366px] flex-col gap-2 rounded-2xl px-2.5 py-2 ${hud.veil}`}
          >
            {s.isVilla && (
              <VillaMobileEvolutionBar
                currentStage={s.currentStage}
                isAutoPlaying={s.isAutoPlaying}
                showReplayIcon={s.showReplayIcon}
                autoPlayLabel={s.autoPlayLabel}
                chrome={s.chrome}
                onJumpStage={s.onJumpProgress}
                onToggleAutoPlay={s.onToggleAutoPlay}
                onOpenProposal={s.onOpenProposal}
              />
            )}
            <div className="flex items-center justify-between gap-1">
              <div
                role="tablist"
                aria-label="移动端空间控制分类"
                className={`grid flex-1 ${s.isVilla ? 'grid-cols-7' : 'grid-cols-5'} ${hud.group}`}
              >
                {mobileTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={s.mobileConsoleTab === tab.id}
                    onClick={() => s.onSelectMobileTab(tab.id)}
                    className={`min-h-9 pt-0.5 pb-1.5 text-xs font-medium whitespace-nowrap ${
                      s.mobileConsoleTab === tab.id ? hud.itemActive : hud.item
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              {!s.isVilla && (
                <button
                  type="button"
                  data-action="open-proposal-drawer"
                  onClick={s.onOpenProposal}
                  className={`inline-flex min-h-[26px] shrink-0 items-center gap-0.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${hud.cta}`}
                >
                  <span>方案</span>
                  <ArrowRight className="size-3" />
                </button>
              )}
            </div>

            {s.mobileConsoleTab === 'scene' && s.isVilla && (
              <VillaStandardScenes
                selectedSceneId={s.activeVillaScene}
                onSelectScene={s.onSelectVillaScene}
                chrome={s.chrome}
                mobile
              />
            )}
            {s.mobileConsoleTab === 'script' && (
              <div className={`grid gap-1 ${s.isVilla ? 'grid-cols-2' : 'grid-cols-3'}`}>
                {s.scripts.map((script, index) => {
                  const Icon =
                    (s.isVilla ? VILLA_SCRIPT_ICONS[index] : SCRIPT_ICONS[script.id]) ?? Sparkles
                  return (
                    <button
                      key={script.id}
                      type="button"
                      data-mobile-script-btn={script.id}
                      aria-pressed={s.activeAutomationScriptId === script.id}
                      onClick={() => s.onPreviewScript(script)}
                      className={`fm-hud-choice gap-1.5 font-medium ${
                        s.activeAutomationScriptId === script.id ? hud.itemActive : hud.item
                      }`}
                    >
                      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                      {s.isVilla ? script.title : script.shortTitle}
                    </button>
                  )
                })}
              </div>
            )}
            {s.mobileConsoleTab === 'time' && <TimeGrid s={s} mobile />}
            {s.mobileConsoleTab === 'weather' && <WeatherGrid s={s} mobile />}
            {s.mobileConsoleTab === 'overlay' && <OverlayGrid s={s} mobile />}
            {s.mobileConsoleTab === 'camera' && <CameraButtons s={s} mobile />}
            {s.mobileConsoleTab === 'garage' && s.isVilla && (
              <VillaQuickControls
                compact
                controls={s.villaControls}
                onCommand={s.onVillaCommand}
                chrome={s.chrome}
              />
            )}
          </div>
        )}
      </div>
    </>
  )
}

export function buildDesktopDownloadLinks(assets: {
  winAsset: DesktopAsset | null
  macArmAsset: DesktopAsset | null
  macX64Asset: DesktopAsset | null
  macFallbackAsset: DesktopAsset | null
}): { href: string; label: string }[] {
  return [
    assets.winAsset && { href: `${DESKTOP_DOWNLOADS_PATH}/latest/windows`, label: 'Windows' },
    assets.macArmAsset && {
      href: `${DESKTOP_DOWNLOADS_PATH}/latest/mac-arm64`,
      label: 'Mac (Apple)',
    },
    assets.macX64Asset && {
      href: `${DESKTOP_DOWNLOADS_PATH}/latest/mac-x64`,
      label: 'Mac (Intel)',
    },
    assets.macFallbackAsset && {
      href: `${DESKTOP_DOWNLOADS_PATH}/latest/mac-arm64`,
      label: 'macOS',
    },
  ].filter((x): x is { href: string; label: string } => Boolean(x))
}
