'use client'

import type { ReactNode } from 'react'

export function AdminSyncDetailsShell({
  slot,
  title,
  open,
  onToggle,
  error,
  hint,
  children,
}: {
  slot: string
  title: string
  open?: boolean
  onToggle?: (open: boolean) => void
  error: string | null
  hint: string | null
  children: ReactNode
}) {
  return (
    <details
      className="rounded-lg border border-dashed border-border bg-subtle/40 p-3"
      data-slot={slot}
      open={open}
      onToggle={onToggle ? (e) => onToggle(e.currentTarget.open) : undefined}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-foreground [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        <span className="text-[11px] font-normal text-muted-foreground">点击展开配置</span>
      </summary>
      {children}
      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-md bg-destructive/10 px-2.5 py-2 text-xs text-destructive"
        >
          {error}
        </p>
      ) : null}
      {hint ? (
        <p
          role="status"
          className="mt-3 rounded-md bg-muted px-2.5 py-2 text-xs text-muted-foreground"
        >
          {hint}
        </p>
      ) : null}
    </details>
  )
}
