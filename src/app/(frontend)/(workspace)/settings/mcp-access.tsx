'use client'

import { useState } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList'
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table'

import type { McpKeyScope, McpKeySummary } from '@/lib/mcp-keys'

const keysEndpoint = '/settings/mcp/keys'
const scopeLabels = { read: '只读', read_write: '读写' } satisfies Record<McpKeyScope, string>
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Shanghai',
})
const clients = ['Claude Desktop', 'Cursor', 'Codex'] as const

function clientConfig(client: (typeof clients)[number], token: string) {
  const url = new URL('/api/mcp', window.location.origin).href
  if (client === 'Codex') {
    return (
      '[mcp_servers.fmkj]\nurl = ' +
      JSON.stringify(url) +
      '\nhttp_headers = { Authorization = ' +
      JSON.stringify('Bearer ' + token) +
      ' }\n'
    )
  }
  const headers = { Authorization: 'Bearer ' + token }
  const server =
    client === 'Claude Desktop'
      ? {
          command: 'npx',
          args: ['-y', 'mcp-remote', url, '--header', 'Authorization: Bearer ${FMKJ_MCP_KEY}'],
          env: { FMKJ_MCP_KEY: token },
        }
      : { url, headers }
  return JSON.stringify({ mcpServers: { fmkj: server } }, null, 2)
}

export function McpAccess({ initialKeys }: { initialKeys: McpKeySummary[] | null }) {
  const [keys, setKeys] = useState(initialKeys)
  const [scope, setScope] = useState<McpKeyScope>('read')
  const [created, setCreated] = useState<{ token: string; keyId: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function save(method: 'POST' | 'DELETE', data: { scope: McpKeyScope } | { id: string }) {
    setBusy(true)
    setError('')
    setMessage('')
    if (method === 'POST') setCreated(null)
    try {
      const res = await fetch(keysEndpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      const result = (await res.json()) as { error?: string; key?: McpKeySummary; token?: string }
      if (!res.ok || !result.key) {
        setError(result.error ?? '暂时无法保存密钥，请重试')
        return
      }
      const key = result.key
      setKeys((previous) =>
        method === 'POST'
          ? [key, ...(previous ?? [])]
          : (previous ?? []).map((entry) => (entry.id === key.id ? key : entry)),
      )
      if (method === 'POST' && result.token) setCreated({ token: result.token, keyId: key.id })
      if (method === 'DELETE') {
        setCreated((previous) => (previous?.keyId === key.id ? null : previous))
        setMessage('密钥已吊销')
      }
    } catch {
      setError('暂时无法保存密钥，请重试')
    } finally {
      setBusy(false)
    }
  }

  async function copy(value: string, label: string) {
    setMessage('')
    setError('')
    try {
      await navigator.clipboard.writeText(value)
      setMessage(label + '已复制')
    } catch {
      setError('无法访问剪贴板，请检查浏览器权限')
    }
  }

  return (
    <section
      className="flex flex-col gap-5 rounded-xl border bg-card p-5"
      aria-labelledby="mcp-heading"
    >
      <header className="space-y-1">
        <h2 id="mcp-heading" className="text-lg font-semibold">
          MCP 接入
        </h2>
        <p className="text-sm text-muted-foreground">
          使用个人密钥将 Claude Desktop、Cursor 或 Codex 连接到繁梦空间。
        </p>
        <p className="text-sm text-muted-foreground">
          只读密钥可查看项目、图纸、点位和坐标规范。读写密钥可上传户型图、导入和编辑点位，
          也可启用站内视觉识别和自动布点。选择纯挂载时由外部客户端生成点位。
        </p>
      </header>
      <form
        className="flex flex-wrap items-end gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy) void save('POST', { scope })
        }}
      >
        <RadioList
          label="密钥权限"
          orientation="horizontal"
          value={scope}
          onChange={(value) => setScope(value === 'read_write' ? 'read_write' : 'read')}
        >
          <RadioListItem value="read" label="只读" />
          <RadioListItem value="read_write" label="读写" />
        </RadioList>
        <Button type="submit" variant="primary" label="创建密钥" isLoading={busy} />
      </form>
      {created ? (
        <section aria-label="新建密钥" className="space-y-3 rounded-lg border bg-muted/40 p-4">
          <p className="text-sm font-medium">密钥仅在此处显示一次，请立即保存。</p>
          <code data-mcp-secret className="block break-all font-mono text-sm">
            {created.token}
          </code>
          <p className="text-xs text-muted-foreground">
            配置包含此密钥。Claude Desktop 需要本机安装 Node.js，Codex 使用 config.toml。
          </p>
          <footer className="flex flex-wrap gap-2">
            <Button size="sm" label="复制密钥" onClick={() => void copy(created.token, '密钥')} />
            {clients.map((client) => (
              <Button
                key={client}
                size="sm"
                label={'复制 ' + client + ' 配置'}
                onClick={() => void copy(clientConfig(client, created.token), client + ' 配置')}
              />
            ))}
            <Button
              size="sm"
              variant="ghost"
              label="关闭密钥展示"
              onClick={() => {
                setCreated(null)
                setMessage('')
              }}
            />
          </footer>
        </section>
      ) : null}
      {message ? (
        <p role="status" className="text-sm text-muted-foreground">
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {keys === null ? (
        <p className="text-sm text-muted-foreground">暂时无法加载密钥，请刷新页面。</p>
      ) : keys.length ? (
        <Table aria-label="个人密钥" density="compact">
          <TableHeader>
            <TableRow>
              <TableHeaderCell>密钥前缀</TableHeaderCell>
              <TableHeaderCell>权限</TableHeaderCell>
              <TableHeaderCell>状态</TableHeaderCell>
              <TableHeaderCell>最近使用</TableHeaderCell>
              <TableHeaderCell>操作</TableHeaderCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            {keys.map((key) => (
              <TableRow key={key.id}>
                <TableCell>
                  <code>{key.prefix}</code>
                </TableCell>
                <TableCell>{scopeLabels[key.scope]}</TableCell>
                <TableCell>{key.revokedAt ? '已吊销' : '有效'}</TableCell>
                <TableCell>
                  {key.lastUsedAt ? (
                    <time dateTime={key.lastUsedAt}>
                      {dateFormat.format(new Date(key.lastUsedAt))}
                    </time>
                  ) : (
                    '未使用'
                  )}
                </TableCell>
                <TableCell>
                  {key.revokedAt ? (
                    '—'
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      label="吊销"
                      isDisabled={busy}
                      onClick={() => void save('DELETE', { id: key.id })}
                    />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p className="text-sm text-muted-foreground">还没有个人密钥。</p>
      )}
    </section>
  )
}
