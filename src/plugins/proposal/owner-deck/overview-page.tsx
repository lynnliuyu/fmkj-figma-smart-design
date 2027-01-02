/**
 * Slide 02 · 全屋架构总览（Issue #900 · 贯彻「一页只说好一件事」）：
 * - 本页只回答一个问题：「你家的全屋智能由哪几大系统构成，它们分别解决什么生活事」。
 * - 左侧 56% 冷调雪花石膏 `#f6f7f8` 展板装裱降饱和 2D 平面总图（点位外环按大系统统一着色），
 *   底部 22 项碎图标图例收束为干净单行 1–4 个大系统色标汇总，与右侧色点一一对应。
 * - 右侧 44% 纯白画廊叙事区（彻底砍掉无关客厅图与 22 行微缩 SKU 流水账，型号清单收拢于报价页）：
 *   轻眉标 + 大字主标题 + 简练导语 + 1–4 条发丝线分隔的「系统级大白话总览」。
 */
import { OwnerSlide } from './chrome'
import { OWNER_ANCHORS } from './label-utils'
import {
  classifyOwnerSubsystem,
  OWNER_SUBSYSTEM_DEFS,
  type OwnerDeckModel,
  type OwnerDeckPoint,
  type OwnerOverviewSheet,
  type OwnerSubsystemKey,
} from './model'
import { OwnerPlanSvg } from './plan-svg'

/** 方向 C 克制画廊系统色阶（与平面图外环、单行色标图例、右侧列表色点严格一一对应） */
const SYSTEM_COLORS: Readonly<Record<OwnerSubsystemKey, string>> = {
  'switch-lighting': '#2c3d39', // 矿石松绿：灯光与开关
  'wifi-security': '#3e627a', // 冷岩蓝灰：网络与看护
  'sensor-lock-curtain': '#7a8b7e', // 灰松雾绿：传感、门锁与窗帘
  'gateway-climate-other': '#141414', // 深石墨：中枢、中控与拓展
}

const SYSTEM_COUNT_HEADLINE: Readonly<Record<number, readonly [string, string?]>> = {
  0: ['本层尚未布置设备点位。'],
  1: ['专注一套核心系统，', '把日常体验做到利落。'],
  2: ['两大系统配合，', '先解决最核心的居家体验。'],
  3: ['三大系统协同，', '把关键日常打理顺手。'],
  4: ['四大系统协同，', '把全屋日常化繁为简。'],
}

const MAIN_LIGHT_TYPES = new Set([
  'downlight',
  'spotlight',
  'ceiling-light',
  'pendant-light',
  'track-light',
  'wall-light',
  'panel-light',
  'other-light',
])
const SWITCH_TYPES = new Set(['switch-1', 'switch-2', 'switch-3', 'switch-4'])
const WIRELESS_NET_TYPES = new Set(['ac-router', 'ap-node', 'ceiling-ap'])
const HUB_SET = new Set(['gateway', 'touch-panel', 'speaker', 'vrf-controller'])

const hasAny = (points: readonly OwnerDeckPoint[], set: ReadonlySet<string>): boolean =>
  points.some((p) => set.has(p.deviceType))

const hasType = (points: readonly OwnerDeckPoint[], type: string): boolean =>
  points.some((p) => p.deviceType === type)

export type OverviewSystemItem = {
  key: OwnerSubsystemKey
  title: string
  legendLabel: string
  color: string
  count: number
  summary: string
}

/** 严格按本层真实点位聚合出 1–4 大系统摘要（零虚报未配设备、零具体 SKU 型号堆砌）。 */
export function buildOverviewSystems(points: readonly OwnerDeckPoint[]): OverviewSystemItem[] {
  const buckets = new Map<OwnerSubsystemKey, OwnerDeckPoint[]>()
  for (const p of points) {
    const key = classifyOwnerSubsystem(p.deviceType)
    const list = buckets.get(key)
    if (list) list.push(p)
    else buckets.set(key, [p])
  }
  const hasAnyLight = hasAny(points, MAIN_LIGHT_TYPES) || hasType(points, 'light-strip')

  const items: OverviewSystemItem[] = []
  for (const def of OWNER_SUBSYSTEM_DEFS) {
    const pts = buckets.get(def.key)
    if (!pts || pts.length === 0) continue

    if (def.key === 'switch-lighting') {
      const hasMain = hasAny(pts, MAIN_LIGHT_TYPES)
      const hasStrip = hasType(pts, 'light-strip')
      const hasSwitch = hasAny(pts, SWITCH_TYPES)
      let title = '光环境与开关'
      let legendLabel = '灯光开关'
      let summary = '按功能区分区布光，营造舒适居家光环境。'
      if (hasMain && hasStrip && hasSwitch) {
        summary = '白天通透、入夜柔光，按墙切换同样顺手。'
      } else if (hasMain && hasSwitch) {
        summary = '按空间分区布光，保留直觉式物理按键。'
      } else if (hasStrip && hasSwitch) {
        summary = '氛围灯带柔和补光，配合零火开关轻松控。'
      } else if (!hasMain && !hasStrip && hasSwitch) {
        title = '智能墙壁开关'
        legendLabel = '智能开关'
        summary = '零火智能按键，断网也能稳控全屋回路。'
      } else if (!hasSwitch) {
        title = '全屋光环境'
        legendLabel = '全屋灯光'
        summary =
          hasMain && hasStrip
            ? '主灯与灯带分层布局，日常通透夜晚护眼。'
            : hasStrip
              ? '氛围灯带柔和补光，夜晚起居护眼舒适。'
              : '按动线分区布光，营造舒适居家光环境。'
      }
      items.push({
        key: def.key,
        title,
        legendLabel,
        color: SYSTEM_COLORS[def.key],
        count: pts.length,
        summary,
      })
      continue
    }

    if (def.key === 'wifi-security') {
      const hasWireless = hasAny(pts, WIRELESS_NET_TYPES)
      const hasWiredPanel = hasType(pts, 'network-panel')
      const hasCam = hasType(pts, 'camera')
      let title = '全屋网络与看护'
      let legendLabel = '网络看护'
      let summary = '信号藏顶满格漫游，关键动线随时安心。'
      if (!hasWireless && hasWiredPanel && hasCam) {
        title = '有线网络与看护'
        legendLabel = '网络看护'
        summary = '有线网口稳定联网，关键动线随时安心。'
      } else if (hasWireless && !hasCam) {
        title = '全屋 Wi-Fi 网络'
        legendLabel = '全屋 Wi-Fi'
        summary = '信号藏进吊顶，每个房间都能满格漫游。'
      } else if (!hasWireless && hasWiredPanel && !hasCam) {
        title = '全屋有线网络'
        legendLabel = '有线网络'
        summary = '各空间预留有线网口，稳定承载高速联网。'
      } else if (!hasWireless && !hasWiredPanel && hasCam) {
        title = '安防看护'
        legendLabel = '安防看护'
        summary = '关键动线安静守护，居家随时可隐私遮挡。'
      }
      items.push({
        key: def.key,
        title,
        legendLabel,
        color: SYSTEM_COLORS[def.key],
        count: pts.length,
        summary,
      })
      continue
    }

    if (def.key === 'sensor-lock-curtain') {
      const hasLock = hasType(pts, 'smart-lock')
      const hasDoorbell = hasType(pts, 'doorbell')
      const hasEntry = hasLock || hasDoorbell
      const hasSmoke = hasType(pts, 'smoke-sensor')
      const hasWater = hasType(pts, 'water-sensor')
      const hasContact = hasType(pts, 'contact-sensor')
      const hasSafety = hasSmoke || hasWater || hasContact
      const hasMotion = hasType(pts, 'motion-sensor')
      const hasCurtain = hasType(pts, 'curtain-track')

      const parts: string[] = []
      if (hasSafety || hasMotion) parts.push('传感')
      else if (pts.some((p) => p.deviceType === 'temp-sensor')) parts.push('温湿度')
      if (hasLock && hasDoorbell) parts.push('门锁门铃')
      else if (hasLock) parts.push('门锁')
      else if (hasDoorbell) parts.push('门铃')
      if (hasCurtain) parts.push('窗帘')

      const title =
        hasSafety && hasCurtain && hasEntry
          ? '安全传感与遮阳'
          : parts.length > 0
            ? parts.join(' · ')
            : '传感与居家守护'
      const legendLabel = parts.length > 0 ? parts.slice(0, 3).join('') : '传感守护'
      const safetyPhrase = [
        hasSmoke ? '烟雾' : '',
        hasWater ? '水浸' : '',
        hasContact ? '门窗开合' : '',
      ]
        .filter(Boolean)
        .join('与')

      let summary = '实时感知室内环境状态，住起来更省心。'
      if (hasEntry && hasSafety && hasCurtain) {
        summary = '归家有迎宾，风险早预警，窗帘随作息开合。'
      } else if (hasEntry && hasCurtain) {
        summary = hasLock
          ? hasAnyLight
            ? '开门即亮迎宾灯，窗帘随日出日落自动开合。'
            : '智能门锁守护入户，窗帘随作息自动开合。'
          : '访客到门及时知晓，窗帘随作息自动开合。'
      } else if (hasSafety && hasCurtain) {
        summary = '异常风险早提醒，窗帘按作息自动开合。'
      } else if (hasEntry && hasSafety) {
        summary = hasLock
          ? `门锁守护入户，${safetyPhrase}异常及时提醒。`
          : `门外访客及时推手机，${safetyPhrase}异常安静盯防。`
      } else if (hasSafety) {
        summary =
          hasSmoke && hasWater
            ? '烟雾与水浸全天盯防，有异常第一时间提醒。'
            : hasSmoke
              ? '烟雾全天候静默盯防，有异常立刻推手机。'
              : hasWater
                ? '水路旁贴地盯防渗漏，有异常立刻推手机。'
                : '门窗开合实时提醒，离家出门更踏实。'
      } else if (hasMotion && hasCurtain) {
        summary = hasAnyLight
          ? '人来灯亮久留不误关，窗帘按作息自动开合。'
          : '感知居家有人活动，窗帘按作息自动开合。'
      } else if (hasMotion) {
        summary = hasAnyLight
          ? '人来灯亮、久留不误关，起夜柔和不刺眼。'
          : '精准感知空间有人活动，离开后自动联动节能。'
      } else if (hasCurtain) {
        summary = '晨起自动拉开迎光，入夜安静合拢遮光。'
      } else if (hasLock) {
        summary = '无感守护入户大门，出门少带一把钥匙。'
      } else if (hasDoorbell) {
        summary = '门外访客实时直推手机，独居在家更安心。'
      }

      items.push({
        key: def.key,
        title,
        legendLabel,
        color: SYSTEM_COLORS[def.key],
        count: pts.length,
        summary,
      })
      continue
    }

    // gateway-climate-other
    const hasGateway = hasType(pts, 'gateway')
    const hasPanel = hasType(pts, 'touch-panel')
    const hasSpeaker = hasType(pts, 'speaker')
    const hasVrf = hasType(pts, 'vrf-controller')
    const hasOther = pts.some((p) => !HUB_SET.has(p.deviceType))

    const parts: string[] = []
    if (hasGateway && hasPanel) parts.push('中枢中控')
    else if (hasGateway) parts.push('中枢网关')
    else if (hasPanel) parts.push('墙面中控')
    if (hasVrf) parts.push('空调')
    if (hasSpeaker) parts.push('语音')
    if (hasOther) parts.push('拓展')

    const title =
      parts.length === 0 ? '中枢与拓展' : parts.length <= 2 ? parts.join('与') : parts.join(' · ')
    const corePrefix = hasGateway ? '中枢' : '中控'
    const legendLabel =
      hasGateway || hasPanel
        ? hasOther
          ? `${corePrefix}拓展`
          : hasVrf
            ? `${corePrefix}空调`
            : hasPanel && hasGateway
              ? '中枢中控'
              : hasPanel
                ? '墙面中控'
                : '中枢网关'
        : parts[0] || '拓展设备'

    let summary = '预留供电与拓展点位，方便后期按需升级。'
    if (hasGateway && hasPanel && hasVrf) {
      summary = '本地中枢稳控全屋，一屏统筹场景与空调。'
    } else if (hasGateway && hasPanel && hasSpeaker) {
      summary = '本地中枢断网稳跑，墙屏与语音都能控。'
    } else if (hasGateway && hasPanel) {
      summary = '本地中枢断网稳跑，墙屏一点切换全屋模式。'
    } else if (hasGateway && hasVrf) {
      summary = '本地中枢直连稳定，空调提前控温更节能。'
    } else if (hasGateway && hasSpeaker) {
      summary = '本地中枢断网稳跑，开口轻唤切换场景。'
    } else if (hasGateway && hasOther) {
      summary = '本地中枢断网稳跑，统筹联动本层拓展设备。'
    } else if (hasGateway) {
      summary = '有线中枢直连路由，断网场景依然秒响应。'
    } else if (hasPanel) {
      summary = '墙面轻轻一点，快速切换全屋常用场景。'
    } else if (hasVrf) {
      summary = '提前调好室内温度，离家一键节能关闭。'
    } else if (hasSpeaker) {
      summary = hasAnyLight
        ? '动口轻唤一声，轻松控制灯光与日常场景。'
        : '动口轻唤一声，轻松联动本层日常场景。'
    }

    items.push({
      key: def.key,
      title,
      legendLabel,
      color: SYSTEM_COLORS[def.key],
      count: pts.length,
      summary,
    })
  }

  return items
}

export function OwnerOverviewPlanPage({
  model,
  s,
  floorCount,
  anchorId,
  no,
  total,
}: {
  model: OwnerDeckModel
  s: OwnerOverviewSheet
  floorCount: number
  anchorId?: string
  no: number
  total: number
}) {
  const systems = buildOverviewSystems(s.points)
  const colorByPoint: Record<string, string> = {}
  for (const p of s.points) {
    colorByPoint[p.id] = SYSTEM_COLORS[classifyOwnerSubsystem(p.deviceType)]
  }
  const [headlineLine1, headlineLine2] =
    SYSTEM_COUNT_HEADLINE[systems.length] ?? SYSTEM_COUNT_HEADLINE[4]!
  const eyebrow = floorCount > 1 ? `全屋架构总览 · ${s.floorName}` : '全屋架构总览'
  const leadCopy =
    s.points.length > 0
      ? `本层规划 ${s.points.length} 处真实点位、覆盖 ${s.roomCount} 个空间，逐页展开布点与体验。`
      : '完成户型底图与点位布置后，这里将自动汇总本层智能系统构成。'

  return (
    <OwnerSlide
      anchorId={anchorId ?? OWNER_ANCHORS.overview}
      model={model}
      chapterLabel={floorCount > 1 ? `全屋架构 · ${s.floorName}` : '全屋架构总览'}
      no={no}
      total={total}
      name={`全屋架构总览 · ${s.floorName}`}
    >
      <div
        data-slot="owner-overview-stage"
        className="grid min-h-0 flex-1 grid-cols-[720px_minmax(0,1fr)] gap-[64px] overflow-hidden"
      >
        {/* 左 55%：冷调雪花石膏 `#f6f7f8` 画廊展板 + 大画幅 2D 平面图 + 单行 1–4 大系统色标图例 */}
        <div className="flex min-h-0 min-w-0 flex-col">
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#f6f7f8] p-[20px]">
            <OwnerPlanSvg
              sheet={s.sheet}
              points={s.points}
              areas={s.areas}
              width={680}
              height={608}
              markerSizePx={s.points.length > 56 ? 20 : s.points.length > 36 ? 22 : 25}
              idPrefix={`owner-overview-${s.sheet.id}`}
              galleryTone
              colorByPoint={colorByPoint}
            />
          </div>

          {systems.length > 0 ? (
            <div
              data-slot="owner-overview-legend"
              className="flex h-[32px] shrink-0 flex-nowrap items-center justify-between gap-[16px] overflow-hidden pt-[14px]"
            >
              <div className="flex min-w-0 flex-nowrap items-center gap-[20px] overflow-hidden whitespace-nowrap">
                {systems.map((sys) => (
                  <span
                    key={sys.key}
                    data-overview-legend-item={sys.key}
                    className="inline-flex shrink-0 items-center gap-[6px] text-[11px] leading-none"
                  >
                    <i
                      aria-hidden
                      className="inline-block size-[8px] shrink-0 rounded-full"
                      style={{ backgroundColor: sys.color }}
                    />
                    <span className="text-[#141414]">{sys.legendLabel}</span>
                    <span className="doc-latin text-[#8c929a] tabular-nums">×{sys.count}</span>
                  </span>
                ))}
              </div>
              <span className="doc-latin shrink-0 text-[10.5px] font-light text-[#8c929a] tabular-nums">
                {floorCount > 1 ? `${s.floorName} · ` : ''}
                {s.points.length} 处
              </span>
            </div>
          ) : null}
        </div>

        {/* 右 45%：纯白画廊 Keynote 叙事区（无配图、无 SKU 流水账、无边框盒） */}
        <div
          data-slot="owner-overview-architecture"
          className="flex min-h-0 min-w-0 flex-col justify-center gap-[36px] pr-[8px]"
        >
          <div className="space-y-[16px]">
            <p className="text-[11.5px] font-normal tracking-[0.18em] text-[#2c3d39]">{eyebrow}</p>
            <h2 className="doc-display text-[38px] leading-[1.2] font-light tracking-[-0.025em] text-[#141414]">
              {headlineLine1}
              {headlineLine2 ? (
                <>
                  <br />
                  {headlineLine2}
                </>
              ) : null}
            </h2>
            <p className="max-w-[520px] text-[14.5px] leading-[1.68] font-light text-[#5a5f66]">
              {leadCopy}
            </p>
          </div>

          {systems.length > 0 ? (
            <div
              data-slot="owner-overview-systems"
              className="flex flex-col border-t border-[#e6e8eb]"
            >
              {systems.map((sys) => (
                <article
                  key={sys.key}
                  data-overview-system={sys.key}
                  className="space-y-[6px] border-b border-[#e6e8eb] py-[20px]"
                >
                  <div className="flex items-baseline justify-between gap-[16px]">
                    <div className="flex min-w-0 items-center gap-[10px]">
                      <i
                        aria-hidden
                        className="inline-block size-[9px] shrink-0 rounded-full"
                        style={{ backgroundColor: sys.color }}
                      />
                      <h3 className="truncate text-[18px] font-normal tracking-[-0.01em] text-[#141414]">
                        {sys.title}
                      </h3>
                    </div>
                    <span className="doc-latin shrink-0 text-[15px] font-light text-[#8c929a] tabular-nums">
                      {sys.count} 处
                    </span>
                  </div>
                  <p className="pl-[19px] text-[13.5px] leading-[1.58] font-light text-[#5a5f66]">
                    {sys.summary}
                  </p>
                </article>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </OwnerSlide>
  )
}
