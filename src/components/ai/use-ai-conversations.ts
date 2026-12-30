'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import {
  getConvStorage,
  readActiveConvId,
  readConvIdFromSearch,
  resolveInitialConversationId,
  syncConvIdToUrl,
  writeActiveConvId,
} from '@/components/ai/ai-conversation-store'
import { toChat, type ConvSummary, type StoredMessage } from '@/components/ai/ai-dock-helpers'
import type { AiChatMessage, AiModelOption } from '@/components/ai/ai-elements'

/**
 * 管理 AI 会话列表、当前活跃会话、跨页续接（URL `?c=` / sessionStorage / 当前项目最近会话）与删除/新建。
 * 从 `ai-sidebar-dock.tsx` 拆出，保持主组件低于 1,000 行并便于维护。
 */
export function useAiConversations({
  userId,
  pathname,
  floating,
  routeProjectId,
  availableModels,
  streaming,
  onSelectProjectId,
  onClearAttachments,
  onError,
}: {
  userId: string
  pathname: string
  floating: boolean
  routeProjectId: string | null
  availableModels: AiModelOption[]
  streaming: boolean
  onSelectProjectId: (projectId: string) => void
  onClearAttachments: () => void
  onError: (message: string) => void
}) {
  const [conversations, setConversations] = useState<ConvSummary[]>([])
  const [conversationsLoaded, setConversationsLoaded] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<AiChatMessage[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)

  const activeIdRef = useRef<string | null>(null)
  const explicitNewRef = useRef(false)
  const restoredForKeyRef = useRef<string | null>(null)
  const openSeqRef = useRef(0)

  const syncActiveId = useCallback((nextId: string | null) => {
    activeIdRef.current = nextId
    setActiveId(nextId)
  }, [])

  const openConversation = useCallback(
    async (id: string, opts?: { silentIfMissing?: boolean }) => {
      if (streaming) return
      const seq = ++openSeqRef.current
      explicitNewRef.current = false
      syncActiveId(id)
      setLoadingHistory(true)
      setMessages([])
      try {
        const res = await fetch(`/ai/conversations/${id}`)
        const data = (await res.json().catch(() => ({}))) as {
          messages?: StoredMessage[]
          projectId?: string | null
          error?: string
        }
        if (openSeqRef.current !== seq) return
        if (!res.ok || !Array.isArray(data.messages)) {
          if (res.status === 404 && opts?.silentIfMissing) {
            syncActiveId(null)
            writeActiveConvId(getConvStorage(), userId, null)
            if (!floating) syncConvIdToUrl(pathname, null)
            return
          }
          throw new Error(data.error)
        }
        // 仅在接口确认会话存在且仍为最新点击时才写入持久化键与 URL 参数（#838）
        writeActiveConvId(getConvStorage(), userId, id)
        if (!floating) syncConvIdToUrl(pathname, id)
        const safeMessages = data.messages.filter((m): m is StoredMessage =>
          Boolean(m && typeof m === 'object'),
        )
        setMessages(safeMessages.map((m) => toChat(m, availableModels)))
        if (!routeProjectId && data.projectId) {
          onSelectProjectId(data.projectId)
        }
      } catch {
        if (openSeqRef.current === seq) onError('读取会话失败')
      } finally {
        if (openSeqRef.current === seq) setLoadingHistory(false)
      }
    },
    [
      availableModels,
      floating,
      onError,
      onSelectProjectId,
      pathname,
      routeProjectId,
      streaming,
      syncActiveId,
      userId,
    ],
  )

  useEffect(() => {
    void (async () => {
      const res = await fetch('/ai/conversations').catch(() => null)
      const data = (await res?.json().catch(() => null)) as { conversations?: ConvSummary[] } | null
      if (Array.isArray(data?.conversations)) setConversations(data.conversations)
      setConversationsLoaded(true)
    })()
  }, [])

  // 挂载或切换项目时自动续接 URL `?c=`、当前项目最近会话或 sessionStorage 活跃会话（显式点「新对话」后不自动弹回）。
  useEffect(() => {
    if (!conversationsLoaded || streaming || explicitNewRef.current) return
    const scopeKey = `${floating ? 'float' : 'page'}:${routeProjectId ?? 'global'}`
    if (restoredForKeyRef.current === scopeKey) return
    restoredForKeyRef.current = scopeKey
    const urlConvId =
      !floating && typeof window !== 'undefined'
        ? readConvIdFromSearch(window.location.search)
        : null
    const storedConvId = readActiveConvId(getConvStorage(), userId)
    const targetId = resolveInitialConversationId({
      urlConvId,
      storedConvId,
      routeProjectId,
      conversations,
    })
    if (targetId && targetId !== activeIdRef.current) {
      void openConversation(targetId, { silentIfMissing: true })
    }
  }, [
    conversations,
    conversationsLoaded,
    floating,
    openConversation,
    routeProjectId,
    streaming,
    userId,
  ])

  const startNew = useCallback(() => {
    if (streaming) return
    openSeqRef.current += 1
    setLoadingHistory(false)
    explicitNewRef.current = true
    syncActiveId(null)
    writeActiveConvId(getConvStorage(), userId, null)
    if (!floating) syncConvIdToUrl(pathname, null)
    setMessages([])
    onClearAttachments()
  }, [floating, onClearAttachments, pathname, streaming, syncActiveId, userId])

  const deleteConversation = useCallback(
    async (id: string) => {
      const res = await fetch(`/ai/conversations/${id}`, { method: 'DELETE' }).catch(() => null)
      if (!res?.ok) {
        onError('删除失败')
        return
      }
      setConversations((prev) => prev.filter((c) => c.id !== id))
      if (id === activeIdRef.current) startNew()
    },
    [onError, startNew],
  )

  const recordMetaConversation = useCallback(
    (cid: string, title: string, projectId: string | null, projectName: string | null) => {
      openSeqRef.current += 1
      setLoadingHistory(false)
      explicitNewRef.current = false
      const wasActive = Boolean(activeIdRef.current)
      activeIdRef.current = cid
      writeActiveConvId(getConvStorage(), userId, cid)
      if (!floating) syncConvIdToUrl(pathname, cid)
      if (!wasActive) {
        setActiveId(cid)
        setConversations((prev) => [
          {
            id: cid,
            title: title.slice(0, 30),
            updatedAt: new Date().toISOString(),
            projectId,
            projectName,
          },
          ...prev.filter((c) => c.id !== cid),
        ])
      }
    },
    [floating, pathname, userId],
  )

  const bindConversationProject = useCallback((projectId: string, projectName: string) => {
    const cid = activeIdRef.current
    if (!cid) return
    setConversations((prev) =>
      prev.map((c) => (c.id === cid ? { ...c, projectId, projectName } : c)),
    )
  }, [])

  return {
    conversations,
    activeId,
    messages,
    setMessages,
    loadingHistory,
    openConversation,
    startNew,
    deleteConversation,
    recordMetaConversation,
    bindConversationProject,
  }
}
