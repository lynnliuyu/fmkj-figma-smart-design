'use client'

import { useMemo } from 'react'
import Image from 'next/image'
import { Check, Home, Lightbulb, Shield, Sparkles, Sun, Users } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { computeDefaults, estimateArea, type NeedHouse } from '@/lib/need-defaults'
import {
  CAMERA_CHOICES,
  ECOSYSTEMS,
  HOUSE_TYPES,
  LIGHTING_COLORS,
  LIGHTING_DESIGNS,
  SCENE_CARDS,
  SENSORS,
  STAGES,
  TIERS,
  type NeedCamera,
  type NeedHouseType,
  type NeedLightingColor,
  type NeedLightingDesign,
  type NeedStage,
  type NeedTier,
} from '@/lib/need-flow'
import { cn } from '@/lib/utils'

export type ExpressOwnerAnswers = {
  house: NeedHouse
  lighting: {
    design: NeedLightingDesign
    color: NeedLightingColor
  }
  level: {
    tier: NeedTier
  }
  security: {
    sensors: string[]
    camera: NeedCamera
  }
  scenes: string[]
  ecosystem: {
    primary: string
  }
}

export const DEFAULT_OWNER_ANSWERS: ExpressOwnerAnswers = {
  house: {
    type: 'flat',
    bedrooms: 3,
    livingRooms: 2,
    area: 110,
    stage: 'rough',
  },
  lighting: {
    design: 'main',
    color: 'tunable',
  },
  level: {
    tier: 'full',
  },
  security: {
    sensors: ['water', 'smoke'],
    camera: 'door',
  },
  scenes: ['lighting', 'curtain', 'lock'],
  ecosystem: {
    primary: 'mijia',
  },
}

const PHOTO_TIPS = [
  '优先从微信聊天、开发商宣传册或装修公司图纸导出清晰平面图（比斜拍纸质图识别率更高）',
  '如用手机拍纸质户型图，请正对图纸居中拍摄，关闭闪光灯避免局部反光或阴影遮挡',
  '尽量保持「客厅 / 卧室 / 卫生间」等房间文字清晰可辨，门窗开口完整落在画面内',
] as const

export function ExpressOwnerGuide({
  value,
  onChange,
}: {
  value: ExpressOwnerAnswers
  onChange: (next: ExpressOwnerAnswers) => void
}) {
  const houseType: NeedHouseType = value.house.type
  const stage: NeedStage = value.house.stage
  const bedrooms = value.house.bedrooms
  const livingRooms = value.house.livingRooms
  const area = value.house.area
  const lightingDesign: NeedLightingDesign = value.lighting.design
  const lightingColor: NeedLightingColor = value.lighting.color
  const tier: NeedTier = value.level.tier
  const sensors = value.security.sensors
  const camera: NeedCamera = value.security.camera
  const scenes = value.scenes
  const ecoPrimary = value.ecosystem.primary

  const house: NeedHouse = useMemo(
    () => ({
      type: houseType,
      bedrooms,
      livingRooms,
      area,
      stage,
    }),
    [area, bedrooms, houseType, livingRooms, stage],
  )

  const defaults = useMemo(
    () =>
      computeDefaults({
        house,
        lighting: lightingDesign,
        tier,
        sensors,
        camera,
        wantsCurtain: scenes.includes('curtain'),
      }),
    [camera, house, lightingDesign, scenes, sensors, tier],
  )

  const updateHouse = (patch: Partial<NeedHouse>) => {
    onChange({
      ...value,
      house: { ...house, ...patch },
    })
  }

  const toggleSensor = (sensorKey: string) => {
    const next = sensors.includes(sensorKey)
      ? sensors.filter((s) => s !== sensorKey)
      : [...sensors, sensorKey]
    onChange({
      ...value,
      security: { ...value.security, sensors: next },
    })
  }

  const toggleScene = (sceneKey: string) => {
    const next = scenes.includes(sceneKey)
      ? scenes.filter((s) => s !== sceneKey)
      : [...scenes, sceneKey]
    onChange({ ...value, scenes: next })
  }

  const activeColorOption =
    LIGHTING_COLORS.find((c) => c.value === lightingColor) ?? LIGHTING_COLORS[1]!

  return (
    <div
      data-slot="express-owner-guide"
      className="space-y-6 rounded-2xl border border-border bg-card p-5 text-card-foreground sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="info" className="shrink-0" label="小程序同款引导" />
            <span className="text-xs text-muted-foreground">边看图解边选，不懂术语也能配好家</span>
          </div>
          <h3 className="text-base font-semibold">告诉我们你家怎么住，AI 自动按习惯布点选型</h3>
        </div>
        <div className="rounded-lg bg-muted/60 px-3 py-1.5 text-xs text-muted-foreground">
          估算面积{' '}
          <span className="font-semibold text-foreground tabular-nums">
            {area ?? estimateArea(house)}㎡
          </span>
        </div>
      </div>

      {/* 拍图清晰度引导 */}
      <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
        <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <Sparkles className="size-4 text-primary" />
          清晰拍图 / 选图 3 个小贴士
        </p>
        <ul className="mt-2 space-y-1 text-xs leading-relaxed text-muted-foreground">
          {PHOTO_TIPS.map((tip) => (
            <li key={tip} className="flex items-start gap-1.5">
              <Check className="mt-0.5 size-3.5 shrink-0 text-primary" />
              <span>{tip}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* 1. 户型与装修阶段 */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Home className="size-4 text-primary" />
          <span>1. 房子基本情况</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {HOUSE_TYPES.map((opt) => {
            const active = houseType === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => updateHouse({ type: opt.value })}
                className={cn(
                  'rounded-xl border p-3.5 text-left transition-colors',
                  active
                    ? 'border-primary bg-primary/8 ring-1 ring-primary/30'
                    : 'border-border bg-background hover:bg-muted/40',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">{opt.label}</span>
                  {active ? <Check className="size-4 text-primary" /> : null}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{opt.explain}</p>
              </button>
            )
          })}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {STAGES.map((opt) => {
            const active = stage === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => updateHouse({ stage: opt.value })}
                className={cn(
                  'rounded-xl border p-3.5 text-left transition-colors',
                  active
                    ? 'border-primary bg-primary/8 ring-1 ring-primary/30'
                    : 'border-border bg-background hover:bg-muted/40',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">{opt.label}</span>
                  {active ? <Check className="size-4 text-primary" /> : null}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{opt.explain}</p>
              </button>
            )
          })}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-xs text-muted-foreground">
            <span>卧室数量（间）</span>
            <input
              type="number"
              min={1}
              max={10}
              value={bedrooms}
              onChange={(e) =>
                updateHouse({ bedrooms: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })
              }
              className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground tabular-nums outline-none focus:border-primary"
            />
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            <span>客餐厅（个）</span>
            <input
              type="number"
              min={1}
              max={5}
              value={livingRooms}
              onChange={(e) =>
                updateHouse({ livingRooms: Math.max(1, Math.min(5, Number(e.target.value) || 1)) })
              }
              className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground tabular-nums outline-none focus:border-primary"
            />
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            <span>建筑面积（㎡）</span>
            <input
              type="number"
              min={20}
              max={2000}
              value={area ?? ''}
              placeholder={String(estimateArea(house))}
              onChange={(e) => {
                const raw = e.target.value.trim()
                updateHouse({
                  area: raw ? Math.max(20, Math.min(2000, Number(raw) || 0)) : null,
                })
              }}
              className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground tabular-nums outline-none focus:border-primary"
            />
          </label>
        </div>
      </div>

      {/* 2. 灯光设计与色温图解 */}
      <div className="space-y-4 border-t border-border/70 pt-5">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Lightbulb className="size-4 text-primary" />
          <span>2. 灯光风格与色温对照</span>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-2.5">
            {LIGHTING_DESIGNS.map((opt) => {
              const active = lightingDesign === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onChange({ ...value, lighting: { ...value.lighting, design: opt.value } })
                  }
                  className={cn(
                    'flex w-full items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors',
                    active
                      ? 'border-primary bg-primary/8 ring-1 ring-primary/30'
                      : 'border-border bg-background hover:bg-muted/40',
                  )}
                >
                  <div>
                    <div className="text-sm font-medium">{opt.label}</div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{opt.explain}</p>
                  </div>
                  {active ? <Check className="mt-0.5 size-4 shrink-0 text-primary" /> : null}
                </button>
              )
            })}
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-muted/25">
            <div className="bg-white p-2">
              <Image
                src="/need-assets/lighting-main-vs-none.png"
                alt="传统主灯与无主灯效果对比"
                width={640}
                height={400}
                loading="eager"
                unoptimized
                className="aspect-16/10 w-full rounded-lg object-cover"
              />
            </div>
            <p className="px-3 py-2 text-xs text-muted-foreground">
              实景效果对比：传统主灯性价比高、施工简单；无主灯通过筒射灯+灯带打造柔和分层氛围。
            </p>
          </div>
        </div>

        <div className="space-y-3 pt-1">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Sun className="size-3.5" />
            <span>灯光色温偏好（点击切换下方效果图）</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {LIGHTING_COLORS.map((opt) => {
              const active = lightingColor === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onChange({ ...value, lighting: { ...value.lighting, color: opt.value } })
                  }
                  className={cn(
                    'rounded-xl border p-3 text-left transition-colors',
                    active
                      ? 'border-primary bg-primary/8 ring-1 ring-primary/30'
                      : 'border-border bg-background hover:bg-muted/40',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{opt.label}</span>
                    {active ? <Check className="size-4 text-primary" /> : null}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{opt.explain}</p>
                </button>
              )
            })}
          </div>
          {activeColorOption.asset ? (
            <div className="overflow-hidden rounded-xl border border-border bg-muted/25">
              <div className="grid items-center gap-3 sm:grid-cols-[240px_1fr]">
                <div className="bg-white p-2">
                  <Image
                    src={activeColorOption.asset}
                    alt={activeColorOption.alt || activeColorOption.label}
                    width={480}
                    height={300}
                    loading="eager"
                    unoptimized
                    className="aspect-16/10 w-full rounded-lg object-cover"
                  />
                </div>
                <div className="px-3 pb-3 sm:py-3 sm:pr-4">
                  <p className="text-xs font-medium text-foreground">
                    {activeColorOption.label}色温参考
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {activeColorOption.caption || activeColorOption.explain}
                  </p>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* 3. 核心场景 + 智能程度 */}
      <div className="space-y-4 border-t border-border/70 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold">3. 最想实现的智能场景（可多选）</span>
          <div className="flex flex-wrap gap-1.5">
            {TIERS.map((t) => {
              const active = tier === t.value
              return (
                <button
                  key={t.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ ...value, level: { tier: t.value } })}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t.label}
                </button>
              )
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {SCENE_CARDS.map((card) => {
            const active = scenes.includes(card.value)
            return (
              <button
                key={card.value}
                type="button"
                aria-pressed={active}
                onClick={() => toggleScene(card.value)}
                className={cn(
                  'rounded-xl border p-3 text-left transition-colors',
                  active
                    ? 'border-primary bg-primary/8 ring-1 ring-primary/30'
                    : 'border-border bg-background hover:bg-muted/40',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">{card.label}</span>
                  {active ? <Check className="size-3.5 text-primary" /> : null}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{card.explain}</p>
              </button>
            )
          })}
        </div>
      </div>

      {/* 4. 安防与生态偏好 */}
      <div className="grid gap-5 border-t border-border/70 pt-5 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Shield className="size-4 text-primary" />
            <span>4. 安防传感与看护</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {SENSORS.map((s) => {
              const active = sensors.includes(s.value)
              return (
                <button
                  key={s.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleSensor(s.value)}
                  className={cn(
                    'rounded-full border px-3 py-1.5 text-xs transition-colors',
                    active
                      ? 'border-primary bg-primary/10 font-medium text-primary'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground',
                  )}
                >
                  {s.label}
                </button>
              )
            })}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {CAMERA_CHOICES.map((c) => {
              const active = camera === c.value
              return (
                <button
                  key={c.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onChange({ ...value, security: { ...value.security, camera: c.value } })
                  }
                  className={cn(
                    'rounded-lg border px-2.5 py-2 text-center text-xs transition-colors',
                    active
                      ? 'border-primary bg-primary/10 font-medium text-primary'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground',
                  )}
                >
                  {c.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Users className="size-4 text-primary" />
            <span>5. 习惯的智能生态</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ECOSYSTEMS.map((eco) => {
              const active = ecoPrimary === eco.value
              return (
                <button
                  key={eco.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onChange({ ...value, ecosystem: { ...value.ecosystem, primary: eco.value } })
                  }
                  className={cn(
                    'rounded-lg border p-2.5 text-left transition-colors',
                    active
                      ? 'border-primary bg-primary/8 ring-1 ring-primary/30'
                      : 'border-border bg-background hover:bg-muted/40',
                  )}
                >
                  <div className="text-xs font-medium">{eco.label}</div>
                  <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                    {eco.explain}
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {defaults.hints.length > 0 ? (
        <div className="rounded-xl border border-border/80 bg-muted/35 p-3.5">
          <p className="text-xs font-medium text-foreground">已为您自动匹配规则建议：</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {defaults.hints.map((hint) => (
              <Badge key={hint} variant="neutral" label={hint} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
