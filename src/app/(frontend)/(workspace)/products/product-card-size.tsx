'use client'

import { useCallback, useEffect, useState } from 'react'

import type { ProductView } from '@/lib/product-display'
import { cn } from '@/lib/utils'

export type ProductCardSize = 'sm' | 'md' | 'lg'

export const DEFAULT_PRODUCT_CARD_SIZE: ProductCardSize = 'sm'
export const PRODUCT_CARD_SIZE_STORAGE_KEY = 'fmkj:product-card-size'

export const PRODUCT_CARD_SIZE_OPTIONS: ReadonlyArray<{
  value: ProductCardSize
  label: string
  title: string
}> = [
  { value: 'sm', label: '小', title: '小卡片（高密度浏览）' },
  { value: 'md', label: '中', title: '中卡片（均衡展示）' },
  { value: 'lg', label: '大', title: '大卡片（大图展示）' },
]

export function isProductCardSize(value: unknown): value is ProductCardSize {
  return value === 'sm' || value === 'md' || value === 'lg'
}

let currentCardSize: ProductCardSize = DEFAULT_PRODUCT_CARD_SIZE
let hydratedFromStorage = false
const listeners = new Set<() => void>()

function emitChange() {
  for (const listener of listeners) listener()
}

function readStoredCardSize(): ProductCardSize | null {
  try {
    const raw = window.localStorage.getItem(PRODUCT_CARD_SIZE_STORAGE_KEY)
    return isProductCardSize(raw) ? raw : null
  } catch {
    return null
  }
}

export function setProductCardSize(next: ProductCardSize) {
  currentCardSize = next
  hydratedFromStorage = true
  try {
    window.localStorage.setItem(PRODUCT_CARD_SIZE_STORAGE_KEY, next)
  } catch {
    // 隐私模式或测试环境写失败时仅维持当前会话内存态
  }
  emitChange()
}

/** 仅供单测重置模块级卡片尺寸状态。 */
export function resetProductCardSizeForTest() {
  currentCardSize = DEFAULT_PRODUCT_CARD_SIZE
  hydratedFromStorage = false
  listeners.clear()
}

/**
 * 产品库图库卡片尺寸 hook：
 * - SSR 与首帧 hydration 恒定返回默认 `'sm'`，彻底避免 hydration mismatch；
 * - 挂载后自动读取 `localStorage`（`fmkj:product-card-size`），并在工具栏与图库之间实时同步。
 */
export function useProductCardSize(): [ProductCardSize, (next: ProductCardSize) => void] {
  const [size, setSize] = useState<ProductCardSize>(DEFAULT_PRODUCT_CARD_SIZE)

  useEffect(() => {
    const sync = () => setSize(currentCardSize)
    listeners.add(sync)

    if (!hydratedFromStorage) {
      hydratedFromStorage = true
      const stored = readStoredCardSize()
      if (stored && stored !== currentCardSize) {
        currentCardSize = stored
        emitChange()
      } else {
        sync()
      }
    } else {
      sync()
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== PRODUCT_CARD_SIZE_STORAGE_KEY) return
      const next = isProductCardSize(event.newValue) ? event.newValue : DEFAULT_PRODUCT_CARD_SIZE
      if (next !== currentCardSize) {
        currentCardSize = next
        emitChange()
      }
    }
    window.addEventListener('storage', onStorage)
    return () => {
      listeners.delete(sync)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const update = useCallback((next: ProductCardSize) => {
    setProductCardSize(next)
  }, [])

  return [size, update]
}

/** 图库卡片「小 / 中 / 大」尺寸切换控件；切换至列表视图时自动隐藏，避免误导。 */
export function ProductCardSizeToggle({ view }: { view: ProductView }) {
  const [size, setSize] = useProductCardSize()
  if (view === 'list') return null

  return (
    <div
      role="group"
      aria-label="卡片尺寸"
      data-slot="product-card-size-toggle"
      className="inline-flex h-8 items-center gap-0.5 rounded-full bg-foreground/[0.06] p-0.5 dark:bg-white/[0.08]"
    >
      {PRODUCT_CARD_SIZE_OPTIONS.map((option) => {
        const active = size === option.value
        return (
          <button
            key={option.value}
            type="button"
            data-card-size={option.value}
            aria-pressed={active}
            title={option.title}
            onClick={() => setSize(option.value)}
            className={cn(
              'inline-flex h-7 min-w-7 items-center justify-center rounded-full px-2 text-xs font-medium transition-colors',
              'focus-visible:ring-3 focus-visible:ring-ring/35 focus-visible:outline-none',
              active
                ? 'bg-background text-foreground shadow-xs dark:bg-white/[0.15] dark:text-white'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
