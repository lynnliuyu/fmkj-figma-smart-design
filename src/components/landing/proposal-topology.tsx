'use client'

import { categoryOfType, DEVICE_CATEGORIES } from '@/lib/device-types'
import type { LandingShowcase } from '@/lib/landing-showcase'
import { cn } from '@/lib/utils'

import { AP_TYPES, codeRange, joinRooms, type DemoFacts } from './showcase-shared'

const CARD_W = 604
const CARD_H = 428

export type TopoBox = { title: string; sub: string; badge?: string }
export type TopoApRoom = { room: string; codes: string; sub: string; count: number }

export type ShowcaseTopology = {
  ac: TopoBox
  apRooms: TopoApRoom[]
  apLink: string
  hubs: TopoBox[]
  leaves: TopoBox[]
  link: string
}

/** 根据项目点位与报价构建网络和中控拓扑数据（纯函数，整套方案仅计算一次） */
export function buildShowcaseTopology(data: LandingShowcase, facts: DemoFacts): ShowcaseTopology {
  const { points: allPoints, protocol } = facts
  const acPts = allPoints.filter((p) => p.type === 'ac-router')
  const apPts = allPoints.filter((p) => AP_TYPES.includes(p.type))
  const acLine = data.quote?.lines.find((l) => l.type === 'ac-router')
  const ac: TopoBox = acPts.length
    ? {
        title: `${codeRange(acPts.map((p) => p.code))} AC 控制器 / PoE 核心交换`,
        badge: `AC 控制 · ${acPts.length}台`,
        sub: `统一管控 ${apPts.length} 台 AP 漫游与千兆 PoE 供电 · ${joinRooms(acPts.map((p) => p.displayRoom))}${acLine?.name ? ` · ${acLine.name}` : ''}`,
      }
    : {
        title: 'AC 控制器 / PoE 核心交换机',
        badge: '弱电箱核心',
        sub: apPts.length
          ? `统一管控全屋 ${apPts.length} 台 AP 漫游与 PoE 供电`
          : '宽带光猫 → AC 路由 / PoE 交换机',
      }

  const roomBuckets = new Map<string, typeof apPts>()
  for (const p of apPts) {
    const key = p.displayRoom
    const list = roomBuckets.get(key)
    if (list) list.push(p)
    else roomBuckets.set(key, [p])
  }
  const apRooms: TopoApRoom[] = [...roomBuckets.entries()].map(([room, rAps]) => {
    const hasCeiling = rAps.some((p) => p.type === 'ceiling-ap')
    const hasPanel = rAps.some((p) => p.type === 'ap-node')
    const kind = hasCeiling && hasPanel ? '吸顶+面板AP' : hasCeiling ? '吸顶AP' : '面板AP'
    return {
      room,
      codes: codeRange(rAps.map((p) => p.code)),
      sub: `${kind}${rAps.length > 1 ? ` ×${rAps.length}` : ''} · PoE 漫游`,
      count: rAps.length,
    }
  })

  const gwPts = allPoints.filter((p) => p.type === 'gateway')
  const tp = allPoints.filter((p) => p.type === 'touch-panel').length
  const sp = allPoints.filter((p) => p.type === 'speaker').length
  const vrf = allPoints.filter((p) => p.type === 'vrf-controller').length
  const ctrlPts = allPoints.filter(
    (p) => p.type === 'touch-panel' || p.type === 'speaker' || p.type === 'vrf-controller',
  )
  const hubs: TopoBox[] = []
  if (gwPts.length) {
    hubs.push({
      title: `${codeRange(gwPts.map((p) => p.code))} 智能中枢网关`,
      badge: `网关 ×${gwPts.length}`,
      sub: `${joinRooms(gwPts.map((p) => p.displayRoom))} · LAN 接入 · ${protocol}`,
    })
  }
  if (ctrlPts.length) {
    hubs.push({
      title: `${codeRange(ctrlPts.map((p) => p.code))} 中控与语音交互`,
      badge: [tp ? `中控屏×${tp}` : '', sp ? `音箱×${sp}` : '', vrf ? `空调网关×${vrf}` : '']
        .filter(Boolean)
        .join(' / '),
      sub: `${joinRooms(ctrlPts.map((p) => p.displayRoom))} · 场景触控与语音控制`,
    })
  }
  if (!hubs.length) {
    hubs.push({
      title: '手机 App / 语音中控',
      badge: '直连控制',
      sub: 'Wi-Fi 设备直连局域网 · 无独立网关',
    })
  }

  const leaves: TopoBox[] = DEVICE_CATEGORIES.filter(
    (c) => c.slug !== 'gateway' && c.slug !== 'network',
  )
    .map((c) => ({
      c,
      pts: allPoints.filter((p) => categoryOfType(p.type)?.slug === c.slug),
    }))
    .filter((x) => x.pts.length > 0)
    .sort((a, b) => b.pts.length - a.pts.length)
    .slice(0, 4)
    .map(({ c, pts }) => ({
      title: codeRange(pts.map((p) => p.code)) || c.name,
      badge: `${pts.length}处${c.name}`,
      sub: `${c.name}系统联动 · 覆盖 ${new Set(pts.map((p) => p.displayRoom)).size} 个空间`,
    }))

  return {
    ac,
    apRooms,
    apLink: `PoE 供电 + AC 漫游 · ${apRooms.length} 房间（${apPts.length} 台 AP）`,
    hubs,
    leaves,
    link: `${protocol} · 中控联动总线`,
  }
}

export function TopologyDiagram({ topology }: { topology: ShowcaseTopology }) {
  const { ac, apRooms, apLink, hubs, leaves, link } = topology
  const coreX = 28
  const coreY = 12
  const coreW = CARD_W - 56
  const coreH = 52
  const coreBottom = coreY + coreH
  const pillTop = 74
  const pillBottom = 94

  const leftBusX = 166
  const shownRooms = apRooms.slice(0, 8)
  const twoColAp = shownRooms.length >= 4
  const apRows = twoColAp ? Math.ceil(shownRooms.length / 2) : Math.max(1, shownRooms.length)
  const apStartY = 104
  const apAvailH = CARD_H - apStartY - 14
  const apGapY = apRows >= 4 ? 10 : 12
  const apCardH = Math.min(
    62,
    Math.max(46, Math.floor((apAvailH - (apRows - 1) * apGapY) / apRows)),
  )

  const apPlacements = shownRooms.map((item, idx) => {
    const row = Math.floor(idx / 2)
    const col = idx % 2
    const y = apStartY + row * (apCardH + apGapY)
    const w = 138
    const x = col === 0 ? 16 : 178
    return {
      item,
      x,
      y,
      w,
      h: apCardH,
      cy: y + apCardH / 2,
      side: col === 0 ? ('left' as const) : ('right' as const),
    }
  })
  const apLastCy = apPlacements.length ? apPlacements[apPlacements.length - 1]!.cy : apStartY + 32

  const rightTrunkX = 460
  const hubX = 332
  const hubW = 256
  const hubH = 48
  const hubGap = 8
  const hubStartY = 104
  const hubPlacements = hubs.slice(0, 2).map((h, i) => {
    const y = hubStartY + i * (hubH + hubGap)
    return { box: h, x: hubX, y, w: hubW, h: hubH, cy: y + hubH / 2 }
  })
  const lastHubBottom = hubPlacements.length
    ? hubPlacements[hubPlacements.length - 1]!.y + hubH
    : hubStartY

  const leafSpineX = 344
  const leafX = 358
  const leafW = 230
  const leafStartY = lastHubBottom + 28
  const leafAvailH = CARD_H - leafStartY - 12
  const shownLeaves = leaves.slice(0, 4)
  const leafGap = shownLeaves.length >= 4 ? 6 : 8
  const leafH = shownLeaves.length
    ? Math.min(
        48,
        Math.max(
          36,
          Math.floor((leafAvailH - (shownLeaves.length - 1) * leafGap) / shownLeaves.length),
        ),
      )
    : 44
  const leafPlacements = shownLeaves.map((l, i) => {
    const y = leafStartY + i * (leafH + leafGap)
    return { box: l, x: leafX, y, w: leafW, h: leafH, cy: y + leafH / 2 }
  })
  const leafLastCy = leafPlacements.length
    ? leafPlacements[leafPlacements.length - 1]!.cy
    : lastHubBottom

  return (
    <div className="relative h-[428px] w-[604px] shrink-0 overflow-hidden rounded-(--deck-radius) border border-(--deck-card-border) bg-(--deck-diagram)">
      <svg className="absolute inset-0" width={CARD_W} height={CARD_H} aria-hidden>
        <g fill="none" strokeWidth={1.5} className="stroke-(--deck-marker)">
          <path d={`M${leftBusX} ${coreBottom} V${pillTop}`} />
          <path d={`M${rightTrunkX} ${coreBottom} V${pillTop}`} />
          <path d={`M${leftBusX} ${pillBottom} V${apLastCy}`} />
          {apPlacements.map((p, i) => (
            <path
              key={i}
              d={
                p.side === 'left'
                  ? `M${p.x + p.w} ${p.cy} H${leftBusX}`
                  : `M${leftBusX} ${p.cy} H${p.x}`
              }
            />
          ))}
          <path d={`M${rightTrunkX} ${pillBottom} V${hubStartY}`} />
          {hubPlacements.length > 1 ? (
            <path d={`M${rightTrunkX} ${hubPlacements[0]!.y + hubH} V${hubPlacements[1]!.y}`} />
          ) : null}
          {leafPlacements.length ? (
            <>
              <path d={`M${leafSpineX} ${lastHubBottom} V${leafLastCy}`} />
              {leafPlacements.map((p, i) => (
                <path key={i} d={`M${leafSpineX} ${p.cy} H${p.x}`} />
              ))}
            </>
          ) : null}
        </g>
        <g className="fill-(--deck-marker)">
          <circle cx={leftBusX} cy={coreBottom} r={3} />
          <circle cx={rightTrunkX} cy={coreBottom} r={3} />
          {apPlacements.map((p, i) => (
            <circle key={`ap-dot-${i}`} cx={leftBusX} cy={p.cy} r={2.5} />
          ))}
          {apPlacements.map((p, i) => (
            <circle key={`ap-port-${i}`} cx={p.side === 'left' ? p.x + p.w : p.x} cy={p.cy} r={2} />
          ))}
          {leafPlacements.map((p, i) => (
            <circle key={`leaf-dot-${i}`} cx={leafSpineX} cy={p.cy} r={2.5} />
          ))}
          {leafPlacements.map((p, i) => (
            <circle key={`leaf-port-${i}`} cx={p.x} cy={p.cy} r={2} />
          ))}
        </g>
      </svg>

      <TopoNodeCard box={ac} x={coreX} y={coreY} w={coreW} h={coreH} tone="core" />
      <div className="doc-body absolute top-[74px] left-[16px] flex h-[20px] w-[298px] items-center justify-center rounded-full border border-doc-rule bg-(--deck-box) px-[10px] text-[10.5px] leading-none text-doc-accent">
        <span className="truncate">{apLink}</span>
      </div>
      <div className="doc-body absolute top-[74px] left-[332px] flex h-[20px] w-[256px] items-center justify-center rounded-full border border-doc-rule bg-(--deck-box) px-[10px] text-[10.5px] leading-none text-doc-accent">
        <span className="truncate">LAN 局域网 · 中控网关接入</span>
      </div>

      {apPlacements.map((p, i) => (
        <div
          key={`${p.item.room}-${i}`}
          className="absolute flex flex-col justify-center gap-[2px] overflow-hidden rounded-[calc(var(--deck-radius-sm)/2)] border border-doc-accent/75 bg-(--deck-panel) px-[10px]"
          style={{ left: p.x, top: p.y, width: p.w, height: p.h }}
        >
          <div className="flex items-center justify-between gap-[4px]">
            <p className="doc-strong min-w-0 truncate text-[12px] leading-tight">{p.item.room}</p>
            {p.item.codes ? (
              <span className="doc-latin shrink-0 rounded bg-(--deck-badge) px-[5px] py-[1px] text-[10px] leading-tight text-doc-accent">
                {p.item.codes}
              </span>
            ) : null}
          </div>
          <p className="doc-body truncate text-[10px] leading-tight text-doc-muted">{p.item.sub}</p>
        </div>
      ))}

      {hubPlacements.map((p) => (
        <TopoNodeCard key={p.box.title} box={p.box} x={p.x} y={p.y} w={p.w} h={p.h} tone="hub" />
      ))}
      <p
        className="doc-body absolute truncate text-[10.5px] leading-none text-doc-accent"
        style={{ left: leafSpineX + 8, top: lastHubBottom + 9, width: 236 }}
      >
        {link}
      </p>
      {leafPlacements.map((p, i) => (
        <TopoNodeCard
          key={`${p.box.title}-${i}`}
          box={p.box}
          x={p.x}
          y={p.y}
          w={p.w}
          h={p.h}
          tone="leaf"
        />
      ))}
    </div>
  )
}

function TopoNodeCard({
  box,
  x,
  y,
  w,
  h,
  tone,
}: {
  box: TopoBox
  x: number
  y: number
  w: number
  h: number
  tone: 'core' | 'hub' | 'leaf'
}) {
  return (
    <div
      className={cn(
        'absolute flex flex-col justify-center gap-[2px] overflow-hidden rounded-[calc(var(--deck-radius-sm)/2)] border px-[12px]',
        tone === 'core' ? 'border-doc-accent bg-(--deck-box)' : 'bg-(--deck-panel)',
        tone === 'hub' && 'border-doc-accent',
        tone === 'leaf' && 'border-doc-accent/65',
      )}
      style={{ left: x, top: y, width: w, height: h }}
    >
      <div className="flex items-center justify-between gap-[6px]">
        <p
          className={cn(
            'doc-strong min-w-0 truncate leading-tight',
            tone === 'core' ? 'text-[14.5px]' : 'text-[13px]',
          )}
        >
          {box.title}
        </p>
        {box.badge ? (
          <span className="doc-latin shrink-0 rounded bg-(--deck-badge) px-[6px] py-[1px] text-[10px] leading-tight text-doc-accent">
            {box.badge}
          </span>
        ) : null}
      </div>
      <p className="doc-body truncate text-[10.5px] leading-tight text-doc-muted">{box.sub}</p>
    </div>
  )
}
