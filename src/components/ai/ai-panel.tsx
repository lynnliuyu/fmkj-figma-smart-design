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
      className="full-bleed-page flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden"
    >
      <AiSidebarDock
        {...props}
        plugins={props.plugins.filter((plugin) => plugin.id !== 'ai-copilot')}
      />
    </section>
  )
}
