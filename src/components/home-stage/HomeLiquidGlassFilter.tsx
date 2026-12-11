'use client'

import { useSyncExternalStore } from 'react'

export const LIQUID_GLASS_FILTER_ID = 'fm-liquid-glass-refract'

/**
 * 探测是否运行于支持 SVG backdrop-filter 折射的 Chromium 桌面/移动内核，
 * 且用户未开启减弱动态/降低透明度偏好。
 * Safari / Firefox / jsdom / SSR 恒返回 false，优雅降级为纯 CSS 双层镜面高光磨砂玻璃。
 */
export function detectChromiumLiquidRefraction(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false
  }
  try {
    if (
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
      window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches
    ) {
      return false
    }
    const ua = navigator.userAgent || ''
    const isFirefoxOrGecko = /Firefox\//i.test(ua)
    const isWebKitOnlySafari =
      /Safari\//i.test(ua) && !/Chrome\/|Chromium\/|CriOS\/|Edg\//i.test(ua)
    const hasChromiumMarker = 'chrome' in window || /Chrome\/|Chromium\/|Edg\//i.test(ua)
    if (isFirefoxOrGecko || isWebKitOnlySafari || !hasChromiumMarker) {
      return false
    }
    if (
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      !CSS.supports('backdrop-filter', `blur(20px) url(#${LIQUID_GLASS_FILTER_ID})`)
    ) {
      return false
    }
    return true
  } catch {
    return false
  }
}

function subscribeLiquidPreference(callback: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  const motionMq = window.matchMedia('(prefers-reduced-motion: reduce)')
  const transparencyMq = window.matchMedia('(prefers-reduced-transparency: reduce)')
  motionMq.addEventListener?.('change', callback)
  transparencyMq.addEventListener?.('change', callback)
  return () => {
    motionMq.removeEventListener?.('change', callback)
    transparencyMq.removeEventListener?.('change', callback)
  }
}

export function useChromiumLiquidRefraction(reducedMotion = false): boolean {
  return useSyncExternalStore(
    subscribeLiquidPreference,
    () => !reducedMotion && detectChromiumLiquidRefraction(),
    () => false,
  )
}

/**
 * 全页单一共享轻量 SVG 液体玻璃折射滤镜（仅 Chromium 支持时挂载）。
 * 严禁为单个按钮创建 WebGL Shader 或独立重滤镜，确保 3D 舞台全程保持 60fps。
 */
export function HomeLiquidGlassFilter({ enabled }: { enabled: boolean }) {
  if (!enabled) {
    return null
  }

  return (
    <svg
      aria-hidden="true"
      data-slot="liquid-glass-svg-filter"
      width="0"
      height="0"
      className="pointer-events-none fixed -top-px -left-px h-0 w-0 overflow-hidden"
    >
      <defs>
        <filter
          id={LIQUID_GLASS_FILTER_ID}
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.011 0.011"
            numOctaves="1"
            seed="7"
            result="refractNoise"
          />
          <feGaussianBlur in="refractNoise" stdDeviation="3" result="smoothField" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="smoothField"
            scale="3.5"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  )
}
