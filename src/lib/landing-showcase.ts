/**
 * 分享页方案与报价预览共用数据结构（`/share/[token]`、`PlanDemo`、`ProposalShowcase`、`QuoteShowcase`）。
 */
import type { PlanAreaShape } from '@/lib/point-scene'

export type ShowcasePoint = {
  id: string
  type: string
  code: string
  rx: number
  ry: number
  room: string | null
  /** 点位对应的具体产品 ID（多型号或兼容类型映射如 ceiling-ap → ap-node 时精确关联报价行） */
  productId?: string | null
  angle?: number
  stripPath?: [number, number][]
  stripLengthMm?: number | null
}
export type ShowcaseArea = PlanAreaShape
export type ShowcaseSheet = {
  id: string
  name: string
  floor: string
  url: string
  /** 图纸场景宽度（缺省 1200） */
  width?: number
  /** 图纸场景高度（缺省 800） */
  height?: number
  /** 标定/自动估算比例（mm/场景单位） */
  mmPerUnit?: number | null
  /** 比例来源：auto | manual */
  scaleSource?: 'auto' | 'manual' | null
  points: ShowcasePoint[]
  areas: ShowcaseArea[]
}
export type ShowcaseLine = {
  type: string
  name: string
  sku: string
  unit: string
  price: number
  qty: number
  image: string | null
  brandName?: string | null
  brandLogo?: string | null
  productId?: string | null
  hasJdLink?: boolean
}
export type ShowcaseQuote = {
  title: string
  status?: string | null
  isFinalized?: boolean
  lines: ShowcaseLine[]
  pendingPriceLines?: {
    type: string
    name: string
    sku: string
    unit: string
    quantity: number
    productId?: string | null
  }[]
  fees: { name: string; amount: number }[]
  discount: number
  productTotal: number
  total: number
  quoteCount: number
}
export type LandingShowcase = {
  isDemo?: boolean
  project: { name: string; customer: string; community: string; address: string; platform: string }
  sheets: ShowcaseSheet[]
  pointCount: number
  roomCount: number
  quote: ShowcaseQuote | null
  library: { products: number; brands: number }
  hasTwin3d?: boolean
}
