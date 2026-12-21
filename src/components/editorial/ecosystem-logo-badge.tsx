import type { EcosystemLogoSpec } from '@/lib/ecosystems-data'
import { cn } from '@/lib/utils'

/**
 * 生态官方矢量标识与高定排版标徽（Issue #813 / #814）：
 * 统一放入柔和纯白/磨砂底托，确保深暗摄影图上每个品牌标识都具备高对比锐利度。
 */
export function EcosystemLogoBadge({
  logos,
  className,
  size = 'md',
}: {
  logos: readonly EcosystemLogoSpec[]
  className?: string
  size?: 'sm' | 'md'
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-full bg-white/94 text-[#14151A] shadow-sm ring-1 ring-black/8 backdrop-blur-md',
        size === 'sm' ? 'h-8 px-3' : 'h-9 px-3.5',
        className,
      )}
    >
      {logos.map((logo, idx) => (
        <span key={`${logo.kind}-${idx}`} className="inline-flex items-center gap-2">
          {idx > 0 ? <span aria-hidden className="h-3 w-px bg-black/15" /> : null}
          {logo.kind === 'svg' ? (
            // eslint-disable-next-line @next/next/no-img-element -- 静态本地官方矢量 SVG，保持原始比例无失真
            <img
              src={logo.src}
              alt={logo.alt}
              width={logo.width}
              height={logo.height}
              className={cn(
                'block w-auto shrink-0 object-contain',
                logo.width / logo.height > 4
                  ? size === 'sm'
                    ? 'h-2.5'
                    : 'h-3'
                  : size === 'sm'
                    ? 'h-3.5'
                    : 'h-[18px]',
              )}
            />
          ) : (
            <span
              className={cn(
                'font-semibold tracking-[0.12em] text-[#14151A]',
                size === 'sm' ? 'text-[12px]' : 'text-[13px]',
              )}
            >
              {logo.text}
            </span>
          )}
        </span>
      ))}
    </span>
  )
}
