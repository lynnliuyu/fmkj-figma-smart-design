'use client'

import { useMemo, useState } from 'react'
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  Rocket,
  ShieldCheck,
  X,
} from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Dialog } from '@astryxdesign/core/Dialog'
import { IconButton } from '@astryxdesign/core/IconButton'
import { TextInput } from '@astryxdesign/core/TextInput'
import {
  buildBindingsExportJson,
  buildLovelaceDashboardConfig,
  buildLovelaceDashboardYaml,
  sanitizeLovelaceUrlPath,
  type PresentedHaSyncConfig,
  type ProjectHaBindingItem,
} from '@/lib/ha-dashboard'
import { pushEeveeDashboardToHa } from '@/lib/ha-lovelace-ws'
import { cn } from '@/lib/utils'

export type HaSyncDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: string
  projectName: string
  initialHaUrl: string
  bindings: readonly ProjectHaBindingItem[]
  syncConfig: PresentedHaSyncConfig
  issuedSyncToken: string | null
  readOnly: boolean
  syncBusy: boolean
  syncError: string | null
  onSyncAction: (action: 'rotate' | 'enable' | 'disable' | 'revoke') => Promise<void>
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

/**
 * 一键转换 Home Assistant 内置仪表盘双出口弹窗：
 * - 出口 A：本地浏览器直连 HA WebSocket 调用 `lovelace/dashboards/create` + `lovelace/config/save`；
 * - 出口 B：Eevee HA 集成（HACS）同步地址 + 可撤销只读 Token + 离线 YAML/JSON 导出。
 */
export function HaSyncDialog({
  open,
  onOpenChange,
  projectId,
  projectName,
  initialHaUrl,
  bindings,
  syncConfig,
  issuedSyncToken,
  readOnly,
  syncBusy,
  syncError,
  onSyncAction,
}: HaSyncDialogProps) {
  const [tab, setTab] = useState<'push' | 'integration'>('push')
  const [haUrl, setHaUrl] = useState(initialHaUrl)
  const [haToken, setHaToken] = useState('')
  const [title, setTitle] = useState('Eevee 3D 全屋')
  const [urlPath, setUrlPath] = useState('eevee-3d')
  const [pushing, setPushing] = useState(false)
  const [pushError, setPushError] = useState<string | null>(null)
  const [pushResult, setPushResult] = useState<{
    created: boolean
    dashboardUrl: string
    urlPath: string
  } | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const syncUrl = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    return `${origin}/api/projects/${encodeURIComponent(projectId)}/ha-sync`
  }, [projectId])

  const dashboardOpts = useMemo(
    () => ({
      title,
      urlPath,
      projectId,
      syncUrl,
      demandRender: true,
    }),
    [title, urlPath, projectId, syncUrl],
  )

  const yamlText = useMemo(() => buildLovelaceDashboardYaml(dashboardOpts), [dashboardOpts])

  if (!open) return null

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800)
    } catch {
      // ignore clipboard denial in sandboxed contexts
    }
  }

  const handlePush = async (event: React.FormEvent) => {
    event.preventDefault()
    setPushError(null)
    setPushResult(null)
    setPushing(true)
    const config = buildLovelaceDashboardConfig(dashboardOpts)
    const res = await pushEeveeDashboardToHa({
      baseUrl: haUrl.trim(),
      token: haToken.trim(),
      title: title.trim() || 'Eevee 3D 全屋',
      urlPath: sanitizeLovelaceUrlPath(urlPath),
      icon: 'mdi:floor-plan',
      dashboardConfig: config,
    })
    setPushing(false)
    if (!res.ok) {
      setPushError(res.error)
      return
    }
    setPushResult({
      created: res.created,
      dashboardUrl: res.dashboardUrl,
      urlPath: res.urlPath,
    })
  }

  return (
    <Dialog
      isOpen={open}
      onOpenChange={onOpenChange}
      aria-label="同步到 Home Assistant"
      width="min(94vw, 580px)"
      padding={0}
    >
      <div className="flex max-h-[85vh] flex-col overflow-hidden bg-card text-card-foreground">
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-subtle text-foreground">
              <Rocket className="size-4" aria-hidden />
            </span>
            <h2 className="text-sm font-semibold text-foreground">同步到 Home Assistant</h2>
          </div>
          <IconButton
            variant="ghost"
            size="sm"
            label="关闭"
            icon={<X className="size-4" />}
            onClick={() => onOpenChange(false)}
          />
        </div>

        <div className="flex gap-1 border-b border-border bg-subtle/40 px-5 pt-2.5">
          {(
            [
              { id: 'push', label: '一键推送左侧栏' },
              { id: 'integration', label: 'HACS 集成 & 离线导出' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`ha-sync-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={cn(
                'cursor-pointer border-b-2 px-3 pb-2.5 text-xs font-medium transition-colors',
                tab === item.id
                  ? 'border-foreground text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {tab === 'push' ? (
            <form onSubmit={(e) => void handlePush(e)} className="flex flex-col gap-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <TextInput
                  id="ha-push-title"
                  label="左侧栏名称"
                  value={title}
                  onChange={(val) => setTitle(val)}
                  placeholder="Eevee 3D 全屋"
                />
                <TextInput
                  id="ha-push-path"
                  label="路径标识（需含 -）"
                  value={urlPath}
                  onChange={(val) => setUrlPath(val)}
                  placeholder="eevee-3d"
                />
              </div>

              <TextInput
                id="ha-push-url"
                label="HA 地址"
                type="url"
                value={haUrl}
                onChange={(val) => setHaUrl(val)}
                placeholder="https://ha.example.com 或 http://127.0.0.1:8123"
                autoComplete="off"
              />

              <TextInput
                id="ha-push-token"
                label="HA 长期访问令牌（仅本地直连，不上传 Eevee）"
                type="password"
                value={haToken}
                onChange={(val) => setHaToken(val)}
                placeholder="管理员令牌（仅用于创建面板与写入视图）"
                autoComplete="off"
              />

              <div className="flex items-start gap-2 rounded-xl bg-subtle px-3 py-2.5 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  调用原生 lovelace/dashboards/create 与
                  lovelace/config/save，不发送任何设备控制指令。
                </span>
              </div>

              {pushError ? (
                <p
                  role="alert"
                  className="rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  {pushError}
                </p>
              ) : null}

              {pushResult ? (
                <div
                  data-testid="ha-push-success"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300"
                >
                  <span className="flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="size-4 shrink-0" />
                    {pushResult.created ? '已创建并写入左侧栏面板' : '已更新现有仪表盘'}（
                    {pushResult.urlPath}）
                  </span>
                  <a
                    href={pushResult.dashboardUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline underline-offset-2"
                  >
                    打开面板
                    <ExternalLink className="size-3" />
                  </a>
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  label="关闭"
                  onClick={() => onOpenChange(false)}
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  isDisabled={pushing || !haUrl.trim() || !haToken.trim()}
                  icon={
                    pushing ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Rocket className="size-3.5" />
                    )
                  }
                  label={pushing ? '推送中…' : '一键推送到 HA 左侧栏'}
                />
              </div>
            </form>
          ) : (
            <div className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-foreground">HACS 同步地址</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    icon={
                      copiedKey === 'url' ? (
                        <Check className="size-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="size-3.5" />
                      )
                    }
                    label={copiedKey === 'url' ? '已复制' : '复制'}
                    onClick={() => void copyText('url', syncUrl)}
                  />
                </div>
                <div className="truncate rounded-xl bg-subtle px-3 py-2 font-mono text-xs text-foreground ring-1 ring-border">
                  {syncUrl}
                </div>
              </div>

              <div className="flex flex-col gap-2.5 rounded-xl bg-subtle/50 p-3.5 ring-1 ring-border">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="size-3.5 text-muted-foreground" />
                    <span className="text-xs font-medium text-foreground">只读同步令牌</span>
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {syncConfig.hasToken
                      ? `${syncConfig.enabled ? '已启用' : '已暂停'} · ${syncConfig.tokenPrefix ?? ''}…`
                      : '未生成'}
                  </span>
                </div>

                {issuedSyncToken ? (
                  <div className="flex items-center gap-2 rounded-lg bg-emerald-500/10 px-2.5 py-2">
                    <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-emerald-800 dark:text-emerald-200">
                      {issuedSyncToken}
                    </code>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      icon={
                        copiedKey === 'tok' ? (
                          <Check className="size-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="size-3.5" />
                        )
                      }
                      label={copiedKey === 'tok' ? '已复制' : '复制'}
                      onClick={() => void copyText('tok', issuedSyncToken)}
                    />
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    isDisabled={readOnly || syncBusy}
                    label={syncConfig.hasToken ? '轮换令牌' : '生成同步令牌'}
                    onClick={() => void onSyncAction('rotate')}
                  />
                  {syncConfig.hasToken ? (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        isDisabled={readOnly || syncBusy}
                        label={syncConfig.enabled ? '暂停' : '启用'}
                        onClick={() => void onSyncAction(syncConfig.enabled ? 'disable' : 'enable')}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        isDisabled={readOnly || syncBusy}
                        label="撤销"
                        onClick={() => void onSyncAction('revoke')}
                      />
                    </>
                  ) : null}
                </div>
                {issuedSyncToken ? (
                  <p className="text-[11px] text-muted-foreground">
                    明文仅显示一次，库内只存 SHA-256 摘要，请立即填入 HA 集成。
                  </p>
                ) : null}
                {syncError ? (
                  <p role="alert" className="text-xs text-destructive">
                    {syncError}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-foreground">离线配置导出</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    icon={
                      copiedKey === 'yaml' ? (
                        <Check className="size-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="size-3.5" />
                      )
                    }
                    label={copiedKey === 'yaml' ? '已复制' : '复制 YAML'}
                    onClick={() => void copyText('yaml', yamlText)}
                  />
                </div>
                <pre className="max-h-52 overflow-auto rounded-xl bg-subtle px-3 py-2 font-mono text-[11px] leading-snug text-foreground ring-1 ring-border">
                  {yamlText}
                </pre>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={<Download className="size-3.5" />}
                    label="lovelace-dashboard.yaml"
                    onClick={() =>
                      downloadTextFile('lovelace-dashboard.yaml', yamlText, 'application/x-yaml')
                    }
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={<Download className="size-3.5" />}
                    label="eevee-ha-bindings.json"
                    onClick={() =>
                      downloadTextFile(
                        'eevee-ha-bindings.json',
                        buildBindingsExportJson({ projectId, projectName, bindings }),
                        'application/json',
                      )
                    }
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  )
}
