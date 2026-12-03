'use client'

import dynamic from 'next/dynamic'
import type { AiDockProps } from './ai-sidebar-dock'

const AiSidebarDock = dynamic(() => import('./ai-sidebar-dock').then((m) => m.AiSidebarDock), {
  ssr: false,
})

export function AiPageFallback(props: AiDockProps) {
  return (
    <section
      data-slot="ai-page"
      className="mx-auto h-[calc(100svh-8rem)] w-full max-w-5xl min-w-0 overflow-hidden"
    >
      <AiSidebarDock
        {...props}
        plugins={props.plugins.filter((plugin) => plugin.id !== 'ai-copilot')}
      />
    </section>
  )
}
