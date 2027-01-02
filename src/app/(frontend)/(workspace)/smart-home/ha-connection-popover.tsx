'use client'

import { useState } from 'react'
import { Loader2, PlugZap, ShieldCheck, Unplug, X } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Dialog } from '@astryxdesign/core/Dialog'
import { IconButton } from '@astryxdesign/core/IconButton'
import { TextInput } from '@astryxdesign/core/TextInput'

export type HaWsConnectDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialUrl: string
  connected: boolean
  connecting: boolean
  error: string | null
  desktopBridgeActive: boolean
  onConnect: (input: { baseUrl: string; token: string }) => Promise<void>
  onDisconnect: () => void
}

/**
 * 浏览器直连 Home Assistant WebSocket 弹窗。
 * 令牌仅保留在当前页面内存，绝不上传至 Eevee 云端服务器，也不发送设备控制指令。
 */
export function HaWsConnectDialog({
  open,
  onOpenChange,
  initialUrl,
  connected,
  connecting,
  error,
  desktopBridgeActive,
  onConnect,
  onDisconnect,
}: HaWsConnectDialogProps) {
  const [baseUrl, setBaseUrl] = useState(initialUrl)
  const [token, setToken] = useState('')

  if (!open) return null

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    await onConnect({ baseUrl: baseUrl.trim(), token: token.trim() })
  }

  return (
    <Dialog
      isOpen={open}
      onOpenChange={onOpenChange}
      aria-label="连接 Home Assistant"
      width="min(94vw, 440px)"
      padding={0}
    >
      <div className="flex flex-col bg-card text-card-foreground">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-subtle text-foreground">
              <PlugZap className="size-4" aria-hidden />
            </span>
            <h2 className="text-sm font-semibold text-foreground">连接 Home Assistant</h2>
          </div>
          <IconButton
            variant="ghost"
            size="sm"
            label="关闭"
            icon={<X className="size-4" />}
            onClick={() => onOpenChange(false)}
          />
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4 p-5">
          {desktopBridgeActive ? (
            <div className="rounded-xl bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
              桌面客户端已接管局域网连接；如需额外直连其他 HA 实例或测试桩，可在此填写地址。
            </div>
          ) : null}

          <TextInput
            id="ha-ws-url"
            label="HA 地址"
            type="url"
            value={baseUrl}
            onChange={(val) => setBaseUrl(val)}
            placeholder="https://ha.example.com 或 http://127.0.0.1:8123"
            autoComplete="off"
          />

          <TextInput
            id="ha-ws-token"
            label="长期访问令牌（Long-Lived Access Token）"
            type="password"
            value={token}
            onChange={(val) => setToken(val)}
            placeholder="仅在当前会话内存中直连 HA，不存入 Eevee 服务器"
            autoComplete="off"
          />

          <div className="flex items-start gap-2 rounded-xl bg-subtle px-3 py-2.5 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>令牌不落库、不上传 Eevee；本连接仅只读拉取状态，不自动发送控制指令。</span>
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {error}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            {connected ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={<Unplug className="size-3.5" />}
                label="断开连接"
                onClick={() => {
                  onDisconnect()
                  setToken('')
                  onOpenChange(false)
                }}
              />
            ) : null}
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isDisabled={connecting || !baseUrl.trim() || !token.trim()}
              icon={
                connecting ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <PlugZap className="size-3.5" />
                )
              }
              label={connecting ? '连接中…' : '读取实体'}
            />
          </div>
        </form>
      </div>
    </Dialog>
  )
}
