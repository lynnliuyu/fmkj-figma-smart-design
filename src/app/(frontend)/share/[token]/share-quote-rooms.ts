import { Cloud, CloudRain, CloudSnow, Sun, type LucideIcon } from 'lucide-react'

import type { LandingShowcase, ShowcaseLine, ShowcaseQuote } from '@/lib/landing-showcase'
import {
  buildTwin3dIframeSrc,
  type Twin3dStudioTheme,
  type Twin3dWeatherType,
} from '@/lib/twin3d-payload'
import { isCompatibleDeviceType } from '@/plugins/smart-select/auto-select'

export interface ShareWeatherOption {
  id: Twin3dWeatherType
  label: string
  detail: string
  icon: LucideIcon
}

export const SHARE_WEATHER_CYCLE: readonly ShareWeatherOption[] = [
  { id: 'clear', label: '晴', detail: '澄澈天光 · 物理日影清晰投射', icon: Sun },
  { id: 'cloudy', label: '阴', detail: '柔光漫射 · 建筑质感柔和舒展', icon: Cloud },
  { id: 'rain', label: '雨', detail: '雨幕微光 · 室外湿度与天光联动', icon: CloudRain },
  { id: 'snow', label: '雪', detail: '飘雪冬境 · 室内暖意对比升温', icon: CloudSnow },
] as const

export function nextShareWeather(current: ShareWeatherOption): ShareWeatherOption {
  const index = SHARE_WEATHER_CYCLE.findIndex((item) => item.id === current.id)
  return SHARE_WEATHER_CYCLE[(index + 1) % SHARE_WEATHER_CYCLE.length] ?? SHARE_WEATHER_CYCLE[0]
}

/**
 * 构建业主分享页无框 3D iframe URL：
 * - 严格基于 `buildTwin3dIframeSrc` 保留 `embed=share`、`share=1`、`perm=view|sandbox`、`readonly=1`、`origin`；
 * - 追加 `hud=frameless` 对接车道 B 无框左控台 + 右下全息 3D 单体；
 * - 携带 `token` 与当前楼层 `sheetId`（多楼层时精确切层）。
 */
export function buildShareTwin3dIframeSrc(opts: {
  hostOrigin: string
  shareToken: string
  shareTitle?: string
  sheetId?: string | null
  theme?: Twin3dStudioTheme
  readonly?: boolean
  configuredUrl?: string | null
}): string {
  const baseUrl = buildTwin3dIframeSrc({
    mode: 'share',
    hostOrigin: opts.hostOrigin,
    title: opts.shareTitle,
    theme: opts.theme ?? 'night',
    intro: false,
    sharePermission: opts.readonly ? 'view' : 'sandbox',
    readonly: Boolean(opts.readonly),
    configuredUrl: opts.configuredUrl,
  })
  const parsed = new URL(baseUrl, opts.hostOrigin || 'http://localhost')
  parsed.searchParams.set('hud', 'frameless')
  parsed.searchParams.set('token', opts.shareToken)
  if (opts.sheetId?.trim()) {
    parsed.searchParams.set('sheetId', opts.sheetId.trim())
  }
  const isAbsolute = /^https?:\/\//i.test(baseUrl)
  return isAbsolute ? parsed.toString() : `${parsed.pathname}${parsed.search}`
}

export interface ShareQuoteRoomRow {
  key: string
  type: string
  name: string
  sku: string
  unit: string
  brandName: string | null
  qty: number
  price: number | null
  subtotal: number | null
  pendingPrice: boolean
  productId: string | null
  hasJdLink: boolean
}

export interface ShareQuoteRoomGroup {
  roomName: string
  rows: ShareQuoteRoomRow[]
  itemCount: number
  subtotal: number
  hasPendingPrice: boolean
  allPendingPrice: boolean
}

/** 判断报价是否全部为待报价项（避免错误渲染成 ¥0） */
export function isAllPendingShareQuote(quote: ShowcaseQuote | null | undefined): boolean {
  if (!quote) return false
  return Boolean(
    quote.lines.length === 0 &&
    (quote.pendingPriceLines?.length ?? 0) > 0 &&
    quote.fees.length === 0 &&
    !(quote.discount > 0),
  )
}

const FALLBACK_ROOM = '全屋统筹'
const UNZONED_ROOM = '公共区域'

/**
 * 按房间聚合业主定稿报价明细：
 * - 根据各楼层图纸点位归属把设备精确分配到对应房间；
 * - 未标注在点位图上的网关/配件/超出数量统一归入「全屋统筹」，保证设备不漏项、小计总额与报价单严格一致；
 * - 待定价设备保留 `pendingPrice: true`，绝不折算为 ¥0。
 */
export function groupShareQuoteByRoom(data: LandingShowcase): ShareQuoteRoomGroup[] {
  const quote = data.quote
  if (!quote) return []

  const roomOrder: string[] = []
  const ensureRoom = (name: string) => {
    if (!roomOrder.includes(name)) roomOrder.push(name)
  }

  // 统计每种设备类型在各个房间的点位分布
  const typeRoomCounts = new Map<string, Map<string, number>>()
  for (const sheet of data.sheets) {
    const floorPrefix = data.sheets.length > 1 ? `${sheet.floor} · ` : ''
    for (const area of sheet.areas) {
      if (area.name?.trim()) ensureRoom(`${floorPrefix}${area.name.trim()}`)
    }
    for (const pt of sheet.points) {
      const rawRoom = pt.room?.trim() || UNZONED_ROOM
      const roomName = `${floorPrefix}${rawRoom}`
      ensureRoom(roomName)
      let byRoom = typeRoomCounts.get(pt.type)
      if (!byRoom) {
        byRoom = new Map()
        typeRoomCounts.set(pt.type, byRoom)
      }
      byRoom.set(roomName, (byRoom.get(roomName) ?? 0) + 1)
    }
  }

  const roomRows = new Map<string, ShareQuoteRoomRow[]>()
  const pushRow = (roomName: string, row: ShareQuoteRoomRow) => {
    ensureRoom(roomName)
    const list = roomRows.get(roomName)
    if (list) list.push(row)
    else roomRows.set(roomName, [row])
  }

  // 可消费的房间点位配额副本，避免同一设备类型多行报价重复占用同一房间点位
  const remainingQuota = new Map<string, Array<{ roomName: string; count: number }>>()
  for (const [type, byRoom] of typeRoomCounts.entries()) {
    remainingQuota.set(
      type,
      [...byRoom.entries()].map(([roomName, count]) => ({ roomName, count })),
    )
  }

  const allocateToRooms = (
    type: string,
    totalQty: number,
    buildRow: (roomName: string, qty: number, idx: number) => ShareQuoteRoomRow,
  ) => {
    let remaining = Math.max(0, totalQty)
    let sliceIdx = 0
    const consumeQuotas = (quotas: Array<{ roomName: string; count: number }> | undefined) => {
      if (!quotas || quotas.length === 0 || remaining <= 0) return
      for (const slot of quotas) {
        if (remaining <= 0) break
        if (slot.count <= 0) continue
        const take = Math.min(remaining, slot.count)
        slot.count -= take
        remaining -= take
        pushRow(slot.roomName, buildRow(slot.roomName, take, sliceIdx++))
      }
    }
    consumeQuotas(remainingQuota.get(type))
    if (remaining > 0) {
      for (const [pointType, quotas] of remainingQuota.entries()) {
        if (pointType === type || !isCompatibleDeviceType(type, pointType)) continue
        consumeQuotas(quotas)
        if (remaining <= 0) break
      }
    }
    if (remaining > 0 || (totalQty === 0 && sliceIdx === 0)) {
      pushRow(FALLBACK_ROOM, buildRow(FALLBACK_ROOM, remaining, sliceIdx++))
    }
  }

  const makePricedRow = (
    line: ShowcaseLine,
    lineIndex: number,
    roomName: string,
    qty: number,
    sliceIdx: number,
  ): ShareQuoteRoomRow => ({
    key: `line-${lineIndex}-${roomName}-${sliceIdx}`,
    type: line.type,
    name: line.name,
    sku: line.sku,
    unit: line.unit || '个',
    brandName: line.brandName ?? null,
    qty,
    price: line.price,
    subtotal: Math.round(line.price * qty * 100) / 100,
    pendingPrice: false,
    productId: line.productId ?? null,
    hasJdLink: Boolean(line.hasJdLink),
  })

  quote.lines.forEach((line, lineIndex) => {
    allocateToRooms(line.type, line.qty, (roomName, qty, sliceIdx) =>
      makePricedRow(line, lineIndex, roomName, qty, sliceIdx),
    )
  })

  ;(quote.pendingPriceLines ?? []).forEach((pending, pendingIndex) => {
    allocateToRooms(pending.type, pending.quantity, (roomName, qty, sliceIdx) => ({
      key: `pending-${pendingIndex}-${roomName}-${sliceIdx}`,
      type: pending.type,
      name: pending.name,
      sku: pending.sku,
      unit: pending.unit || '个',
      brandName: null,
      qty,
      price: null,
      subtotal: null,
      pendingPrice: true,
      productId: pending.productId ?? null,
      hasJdLink: false,
    }))
  })

  return roomOrder
    .filter((roomName) => (roomRows.get(roomName)?.length ?? 0) > 0)
    .map((roomName) => {
      const rows = roomRows.get(roomName)!
      const subtotal = Math.round(rows.reduce((sum, r) => sum + (r.subtotal ?? 0), 0) * 100) / 100
      const hasPendingPrice = rows.some((r) => r.pendingPrice)
      const allPendingPrice = rows.length > 0 && rows.every((r) => r.pendingPrice)
      return {
        roomName,
        rows,
        itemCount: rows.length,
        subtotal,
        hasPendingPrice,
        allPendingPrice,
      }
    })
}
