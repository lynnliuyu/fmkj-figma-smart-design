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
  lighting: { design: NeedLightingDesign; color: NeedLightingColor }
  level: { tier: NeedTier }
  security: { sensors: string[]; camera: NeedCamera }
  scenes: string[]
  ecosystem: { primary: string }
}

export const DEFAULT_OWNER_ANSWERS: ExpressOwnerAnswers = {
  house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 110, stage: 'rough' },
  lighting: { design: 'main', color: 'tunable' },
  level: { tier: 'full' },
  security: { sensors: ['water', 'smoke'], camera: 'door' },
  scenes: ['lighting', 'curtain', 'lock'],
  ecosystem: { primary: 'mijia' },
}

const PHOTO_TIPS = [
  '优先从微信聊天、开发商宣传册或装修公司图纸导出清晰平面图（比斜拍纸质图识别率更高）',
  '如用手机拍纸质户型图，请正对图纸居中拍摄，关闭闪光灯避免局部反光或阴影遮挡',
  '尽量保持「客厅 / 卧室 / 卫生间」等房间文字清晰可辨，门窗开口完整落在画面内',
] as const

const CARD_ACTIVE = 'border-primary bg-primary/8 ring-1 ring-primary/30'
const CARD_IDLE = 'border-border bg-background hover:bg-muted/40'

function ChoiceCard({
  active,
  label,
  explain,
  onClick,
  compact,
  checkSize = 'size-4',
  className,
}: {
  active: boolean
  label: string
  explain: string
  onClick: () => void
  compact?: boolean
  checkSize?: string
  className?: string
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'rounded-xl border text-left transition-colors',
        compact ? 'p-3' : 'p-3.5',
        active ? CARD_ACTIVE : CARD_IDLE,
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        {active ? <Check className={cn('shrink-0 text-primary', checkSize)} /> : null}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{explain}</p>
    </button>
  )
}

function NumField({
  label,
  min,
  max,
  value,
  placeholder,
  onChange,
}: {
  label: string
  min: number
  max: number
  value: number | string
  placeholder?: string
  onChange: (raw: string) => void
}) {
  return (
    <label className="space-y-1 text-xs text-muted-foreground">
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground tabular-nums outline-none focus:border-primary"
      />
    </label>
  )
}

export function ExpressOwnerGuide({
  value,
  onChange,
}: {
  value: ExpressOwnerAnswers
  onChange: (next: ExpressOwnerAnswers) => void
}) {
  const houseType: NeedHouseType = value.house.type
  const stage: NeedStage = value.house.stage
  const { bedrooms, livingRooms, area } = value.house
  const { design: lightingDesign, color: lightingColor } = value.lighting
  const { tier } = value.level
  const { sensors, camera } = value.security
  const { scenes } = value
  const ecoPrimary = value.ecosystem.primary

  const house: NeedHouse = useMemo(
    () => ({ type: houseType, bedrooms, livingRooms, area, stage }),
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

  const updateHouse = (patch: Partial<NeedHouse>) =>
    onChange({ ...value, house: { ...house, ...patch } })
  const toggleItem = (list: string[], key: string) =>
    list.includes(key) ? list.filter((s) => s !== key) : [...list, key]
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

      <div className="space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Home className="size-4 text-primary" />
          <span>1. 房子基本情况</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {HOUSE_TYPES.map((opt) => (
            <ChoiceCard
              key={opt.value}
              active={houseType === opt.value}
              label={opt.label}
              explain={opt.explain}
              onClick={() => updateHouse({ type: opt.value })}
            />
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {STAGES.map((opt) => (
            <ChoiceCard
              key={opt.value}
              active={stage === opt.value}
              label={opt.label}
              explain={opt.explain}
              onClick={() => updateHouse({ stage: opt.value })}
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <NumField
            label="卧室数量（间）"
            min={1}
            max={10}
            value={bedrooms}
            onChange={(raw) =>
              updateHouse({ bedrooms: Math.max(1, Math.min(10, Number(raw) || 1)) })
            }
          />
          <NumField
            label="客餐厅（个）"
            min={1}
            max={5}
            value={livingRooms}
            onChange={(raw) =>
              updateHouse({ livingRooms: Math.max(1, Math.min(5, Number(raw) || 1)) })
            }
          />
          <NumField
            label="建筑面积（㎡）"
            min={20}
            max={2000}
            value={area ?? ''}
            placeholder={String(estimateArea(house))}
            onChange={(raw) => {
              const trimmed = raw.trim()
              updateHouse({
                area: trimmed ? Math.max(20, Math.min(2000, Number(trimmed) || 0)) : null,
              })
            }}
          />
        </div>
      </div>

      <div className="space-y-4 border-t border-border/70 pt-5">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Lightbulb className="size-4 text-primary" />
          <span>2. 灯光风格与色温对照</span>
        </div>
        <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-2.5">
            {LIGHTING_DESIGNS.map((opt) => (
              <ChoiceCard
                key={opt.value}
                active={lightingDesign === opt.value}
                label={opt.label}
                explain={opt.explain}
                className="w-full"
                onClick={() =>
                  onChange({ ...value, lighting: { ...value.lighting, design: opt.value } })
                }
              />
            ))}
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
            {LIGHTING_COLORS.map((opt) => (
              <ChoiceCard
                key={opt.value}
                compact
                active={lightingColor === opt.value}
                label={opt.label}
                explain={opt.explain}
                onClick={() =>
                  onChange({ ...value, lighting: { ...value.lighting, color: opt.value } })
                }
              />
            ))}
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
          {SCENE_CARDS.map((card) => (
            <ChoiceCard
              key={card.value}
              compact
              checkSize="size-3.5"
              active={scenes.includes(card.value)}
              label={card.label}
              explain={card.explain}
              onClick={() => onChange({ ...value, scenes: toggleItem(scenes, card.value) })}
            />
          ))}
        </div>
      </div>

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
                  onClick={() =>
                    onChange({
                      ...value,
                      security: { ...value.security, sensors: toggleItem(sensors, s.value) },
                    })
                  }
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
                    active ? CARD_ACTIVE : CARD_IDLE,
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
