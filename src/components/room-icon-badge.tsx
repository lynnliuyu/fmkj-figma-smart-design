import {
  Baby,
  Bath,
  BedDouble,
  BookOpen,
  Car,
  ChefHat,
  DoorOpen,
  Footprints,
  LayoutGrid,
  Package,
  Shirt,
  Sofa,
  Sun,
  Tv,
  UtensilsCrossed,
  WashingMachine,
  type LucideIcon,
} from 'lucide-react'

import { inferAreaType, type AreaType } from '@/lib/area-types'
import { cn } from '@/lib/utils'

const ROOM_VISUALS: Record<AreaType, { Icon: LucideIcon; tone: string }> = {
  living: {
    Icon: Sofa,
    tone: 'bg-amber-50 text-amber-700 ring-amber-200/70 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/25',
  },
  kitchen: {
    Icon: ChefHat,
    tone: 'bg-orange-50 text-orange-700 ring-orange-200/70 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-400/25',
  },
  bathroom: {
    Icon: Bath,
    tone: 'bg-sky-50 text-sky-700 ring-sky-200/70 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-400/25',
  },
  bedroom: {
    Icon: BedDouble,
    tone: 'bg-indigo-50 text-indigo-700 ring-indigo-200/70 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-400/25',
  },
  kids: {
    Icon: Baby,
    tone: 'bg-violet-50 text-violet-700 ring-violet-200/70 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-400/25',
  },
  dining: {
    Icon: UtensilsCrossed,
    tone: 'bg-rose-50 text-rose-700 ring-rose-200/70 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-400/25',
  },
  entrance: {
    Icon: DoorOpen,
    tone: 'bg-teal-50 text-teal-700 ring-teal-200/70 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-400/25',
  },
  study: {
    Icon: BookOpen,
    tone: 'bg-blue-50 text-blue-700 ring-blue-200/70 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-400/25',
  },
  balcony: {
    Icon: Sun,
    tone: 'bg-emerald-50 text-emerald-700 ring-emerald-200/70 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/25',
  },
  terrace: {
    Icon: Sun,
    tone: 'bg-emerald-50 text-emerald-700 ring-emerald-200/70 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/25',
  },
  porch: {
    Icon: DoorOpen,
    tone: 'bg-teal-50 text-teal-700 ring-teal-200/70 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-400/25',
  },
  laundry: {
    Icon: WashingMachine,
    tone: 'bg-cyan-50 text-cyan-700 ring-cyan-200/70 dark:bg-cyan-500/15 dark:text-cyan-300 dark:ring-cyan-400/25',
  },
  closet: {
    Icon: Shirt,
    tone: 'bg-slate-100 text-slate-600 ring-slate-200/80 dark:bg-slate-500/15 dark:text-slate-300 dark:ring-slate-400/25',
  },
  corridor: {
    Icon: Footprints,
    tone: 'bg-stone-100 text-stone-600 ring-stone-200/80 dark:bg-stone-500/15 dark:text-stone-300 dark:ring-stone-400/25',
  },
  stairs: {
    Icon: Footprints,
    tone: 'bg-stone-100 text-stone-600 ring-stone-200/80 dark:bg-stone-500/15 dark:text-stone-300 dark:ring-stone-400/25',
  },
  theater: {
    Icon: Tv,
    tone: 'bg-purple-50 text-purple-700 ring-purple-200/70 dark:bg-purple-500/15 dark:text-purple-300 dark:ring-purple-400/25',
  },
  leisure: {
    Icon: Sofa,
    tone: 'bg-amber-50 text-amber-700 ring-amber-200/70 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/25',
  },
  garage: {
    Icon: Car,
    tone: 'bg-zinc-100 text-zinc-600 ring-zinc-200/80 dark:bg-zinc-500/15 dark:text-zinc-300 dark:ring-zinc-400/25',
  },
  utility: {
    Icon: Package,
    tone: 'bg-stone-100 text-stone-600 ring-stone-200/80 dark:bg-stone-500/15 dark:text-stone-300 dark:ring-stone-400/25',
  },
  other: {
    Icon: LayoutGrid,
    tone: 'bg-muted text-muted-foreground ring-border/70',
  },
}

/** 共享空间图标徽章解析（同时支持 Server Component 方案书与 Client Component 报价页）。 */
export function resolveRoomType(name: string, typeLabel = ''): AreaType {
  const inferred = inferAreaType(name)
  const typeFromLabel = inferred === 'other' && typeLabel ? inferAreaType(typeLabel) : inferred
  return typeFromLabel === 'other' && /储物|杂物|设备/.test(`${name} ${typeLabel}`)
    ? 'utility'
    : typeFromLabel
}

export function RoomIconBadge({
  name,
  typeLabel = '',
  size = 'md',
  className,
}: {
  name: string
  typeLabel?: string
  size?: 'xs' | 'sm' | 'md'
  className?: string
}) {
  const resolved = resolveRoomType(name, typeLabel)
  const { Icon, tone } = ROOM_VISUALS[resolved]
  const boxClass =
    size === 'xs'
      ? 'size-[20px] rounded-[6px]'
      : size === 'sm'
        ? 'size-[22px] rounded-[6px]'
        : 'size-7 rounded-lg'
  const iconClass = size === 'xs' ? 'size-[11px]' : size === 'sm' ? 'size-[12px]' : 'size-3.5'
  return (
    <span
      aria-hidden
      data-slot="quote-room-icon"
      data-room-type={resolved}
      className={cn(
        'inline-flex shrink-0 items-center justify-center ring-1',
        boxClass,
        tone,
        className,
      )}
    >
      <Icon className={iconClass} />
    </span>
  )
}
