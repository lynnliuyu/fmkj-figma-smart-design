'use client'

import { useEffect, useId, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { usePathname, useSearchParams } from 'next/navigation'
import { MessageSquareText, X } from 'lucide-react'
import { IconButton } from '@astryxdesign/core/IconButton'
import { GuardedLink } from '@/components/guarded-link'
import { cn } from '@/lib/utils'
import { dispatchAiPageAction } from '@/lib/ai-bridge'
import { aiPageSuggestions, projectIdFromPath } from '@/lib/ai-page-context'
import { AiPageSuggestions } from './ai-page-suggestions'
import type { AiDockProps } from './ai-sidebar-dock'

const AiSidebarDock = dynamic(() => import('./ai-sidebar-dock').then((m) => m.AiSidebarDock), {
  ssr: false,
})

export function AiFloatingBubble({
  session,
  localOnly = false,
}: {
  session?: AiDockProps
  localOnly?: boolean
}) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const pageContext =
    pathname === '/projects' && searchParams.get('context') === 'quotes' ? '/quotes' : pathname
  const panelId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const [open, setOpen] = useState(false)
  const [opened, setOpened] = useState(false)
  const [files, setFiles] = useState<File[]>()
  const visible =
    !/^\/ai\/?$/.test(pathname) &&
    (!localOnly || /^\/projects\/[^/]+\/point-map\/?$/.test(pathname))
  const label = localOnly ? '点位快捷操作' : 'AI 会话'

  function show() {
    setOpened(true)
    setOpen(true)
  }

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  useEffect(() => {
    if (!visible) return
    function handleKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing) return
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.code === 'KeyK') {
        if (document.querySelector('dialog[open]')) return
        event.preventDefault()
        if (open) close()
        else show()
      } else if (
        open &&
        event.key === 'Escape' &&
        panel.current?.contains(document.activeElement)
      ) {
        event.preventDefault()
        close()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, visible])

  useEffect(() => {
    if (open && visible) panel.current?.focus()
  }, [open, visible])

  return (
    <aside
      hidden={!visible}
      className={cn(
        'pointer-events-none fixed right-4 z-30 print:hidden',
        /^\/(?:quotes\/[^/]+|projects\/[^/]+\/quotes\/[^/]+|settings)(?:\/|$)/.test(pathname)
          ? 'bottom-20'
          : 'bottom-5',
      )}
    >
      <section
        id={panelId}
        ref={panel}
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        inert={!open || !visible}
        data-slot="ai-floating-window"
        className={cn(
          'absolute right-0 bottom-14 flex h-[min(36rem,calc(100dvh-10rem))] w-[min(26rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-border bg-background shadow-xl outline-none transition-[opacity,translate] duration-200 motion-reduce:transition-none',
          open ? 'pointer-events-auto opacity-100' : 'translate-y-2 opacity-0',
        )}
      >
        {opened &&
          (session ? (
            <AiSidebarDock
              {...session}
              floating
              pageContext={pageContext}
              onClose={close}
              droppedFiles={files}
            />
          ) : (
            <>
              <header className="flex items-center justify-between border-b border-border px-4 py-2">
                <h2 className="text-sm font-semibold">{label}</h2>
                <IconButton
                  label={`关闭${localOnly ? '点位快捷操作' : ' AI 会话'}`}
                  icon={<X />}
                  onClick={close}
                  variant="ghost"
                />
              </header>
              <section className="min-h-0 flex-1 overflow-auto p-3">
                <AiPageSuggestions
                  pathname={pathname}
                  signIn={!localOnly}
                  localOnly={localOnly}
                  onAction={(name) => {
                    const projectId = projectIdFromPath(pathname)
                    const item = aiPageSuggestions(pathname).find((entry) => entry.label === name)
                    if (
                      projectId &&
                      item &&
                      'action' in item &&
                      dispatchAiPageAction(item.action, projectId)
                    )
                      close()
                  }}
                />
              </section>
              {!localOnly && (
                <footer className="border-t border-border p-4 text-sm">
                  <GuardedLink
                    href="/login?next=%2Fprojects"
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    登录以使用 AI 会话
                  </GuardedLink>
                </footer>
              )}
            </>
          ))}
      </section>
      <IconButton
        ref={trigger}
        type="button"
        data-slot="ai-floating-bubble"
        label={
          localOnly
            ? open
              ? '收起点位快捷操作'
              : '打开点位快捷操作'
            : open
              ? '收起 AI 会话'
              : '打开 AI 会话'
        }
        tooltip={`${label}（Ctrl / ⌘ + Shift + K）`}
        aria-keyshortcuts="Control+Shift+K Meta+Shift+K"
        aria-haspopup="dialog"
        aria-controls={panelId}
        aria-expanded={open}
        variant="primary"
        size="lg"
        icon={open ? <X /> : <MessageSquareText />}
        className="pointer-events-auto size-12 rounded-full shadow-lg"
        onClick={() => (open ? close() : show())}
        onDragOver={(event) => {
          if (!session || !event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          show()
        }}
        onDrop={(event) => {
          if (!session || !event.dataTransfer.files.length) return
          event.preventDefault()
          setFiles(Array.from(event.dataTransfer.files))
          show()
        }}
      />
    </aside>
  )
}
