'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, KeyRound } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { DateTimeInput } from '@astryxdesign/core/DateTimeInput'
import type { ISODateTimeString } from '@astryxdesign/core/DateTimeInput'
import { Field } from '@astryxdesign/core/Field'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'
import type { presentShareConfig } from '@/lib/project-access'
import { cn } from '@/lib/utils'

import { setShareSettings } from './actions'

/** 把 ISO 串转成 <input type="datetime-local"> 需要的本地格式（YYYY-MM-DDTHH:mm） */
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * 业主分享链接的有效期与访问密码。
 *
 * 三态跟用户讲清楚：不填 = 永不过期 / 不需要密码；填了才生效。
 * 密码只存摘要，保存后无法回显，所以密码框永远是空的，placeholder 说明当前状态。
 */
export function ShareSettings({
  projectId,
  config,
  embedded = false,
  defaultExpanded = !embedded,
}: {
  projectId: string
  config: ReturnType<typeof presentShareConfig>
  /** 嵌入右侧综合卡时去掉外层重复边框，并默认折叠表单保持页面克制。 */
  embedded?: boolean
  defaultExpanded?: boolean
}) {
  const router = useRouter()
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [expiresAt, setExpiresAt] = useState(toLocalInput(config.expiresAt))
  const [savedExpiresAt, setSavedExpiresAt] = useState<string | null>(config.expiresAt ?? null)
  const [password, setPassword] = useState('')
  const [clearPassword, setClearPassword] = useState(false)
  const [saving, startSave] = useTransition()
  const showToast = useToast()

  const [hasPassword, setHasPassword] = useState(config.hasPassword)
  const expired = Boolean(savedExpiresAt) && Date.parse(savedExpiresAt as string) < Date.now()
  const statusSummary = [
    savedExpiresAt
      ? expired
        ? '链接已过期'
        : `有效至 ${new Date(savedExpiresAt).toLocaleDateString('zh-CN')}`
      : '永久有效',
    hasPassword ? '已设访问密码' : '无需密码',
  ].join(' · ')

  function save() {
    startSave(async () => {
      const res = await setShareSettings(projectId, {
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        // 清空输入框 = 不修改；要清除密码得显式勾选
        password: clearPassword ? '' : password || undefined,
      })
      if (!res.ok) {
        showToast({ body: res.error, type: 'error' })
        return
      }
      setPassword('')
      setClearPassword(false)
      setHasPassword(res.config.hasPassword)
      setSavedExpiresAt(res.config.expiresAt ?? null)
      router.refresh()
      showToast({
        body: (
          <>
            分享设置已保存。
            <span className="block">
              {res.config.expiresAt
                ? `链接将于 ${new Date(res.config.expiresAt).toLocaleString('zh-CN')} 失效`
                : '链接当前永久有效'}
            </span>
          </>
        ),
      })
    })
  }

  const formBody = embedded ? (
    <div className="flex flex-col gap-3 pt-3">
      <Field label="有效期" inputID="share-expires">
        <DateTimeInput
          id="share-expires"
          label="有效期"
          isLabelHidden
          value={(expiresAt || undefined) as ISODateTimeString | undefined}
          onChange={(value) => setExpiresAt(value ?? '')}
          width="100%"
        />
      </Field>

      <Field label="访问密码" inputID="share-password">
        <TextInput
          label="访问密码"
          isLabelHidden
          id="share-password"
          type="text"
          value={password}
          isDisabled={clearPassword}
          placeholder={hasPassword ? '已设置；留空保持不变' : '留空则无需密码'}
          onChange={(v) => setPassword(v)}
          controlClassName="w-full"
          autoComplete="new-password"
        />
        {hasPassword ? (
          <CheckboxInput
            label="清除访问密码"
            value={clearPassword}
            onChange={(checked) => {
              setClearPassword(checked)
              if (checked) setPassword('')
            }}
          />
        ) : null}
      </Field>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="text-[11px] text-muted-foreground">留空为永久有效 / 无需密码</span>
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="shrink-0"
          isDisabled={saving}
          isLoading={saving}
          onClick={save}
          label="保存设置"
        />
      </div>
    </div>
  ) : (
    <div className="flex flex-col gap-4 px-5 py-4">
      <Field label="有效期" inputID="share-expires">
        <DateTimeInput
          id="share-expires"
          label="有效期"
          isLabelHidden
          value={(expiresAt || undefined) as ISODateTimeString | undefined}
          onChange={(value) => setExpiresAt(value ?? '')}
          width="100%"
          containerClassName="max-w-xs"
        />
        <p className="text-xs text-muted-foreground">
          留空 = 永久有效。到期后家人或电工打开链接会看到「链接已过期」，不影响你自己登录查看。
        </p>
      </Field>

      <Field label="访问密码" inputID="share-password">
        <TextInput
          label={'share-password'}
          isLabelHidden
          id="share-password"
          type="text"
          value={password}
          isDisabled={clearPassword}
          placeholder={hasPassword ? '已设置；留空则保持不变' : '留空则不需要密码'}
          onChange={(v) => setPassword(v)}
          controlClassName="w-full max-w-xs"
          autoComplete="new-password"
        />
        {hasPassword ? (
          <CheckboxInput
            label="清除访问密码（家人或电工可直接打开链接）"
            value={clearPassword}
            onChange={(checked) => {
              setClearPassword(checked)
              if (checked) setPassword('')
            }}
          />
        ) : (
          <p className="text-xs text-muted-foreground">
            设置后，家人或电工首次打开链接需要输入密码。密码只保存摘要，无法找回，只能重设。
          </p>
        )}
      </Field>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="shrink-0"
          isDisabled={saving}
          isLoading={saving}
          onClick={save}
          label="保存设置"
        />
        <span className="text-xs text-muted-foreground">
          只影响免登录分享链接，不改变你本人的编辑权限。
        </span>
      </div>
    </div>
  )

  if (embedded) {
    return (
      <div data-slot="archive-share-security" className="pt-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <KeyRound className="size-3.5 shrink-0" />
            <span className="truncate tabular-nums">{statusSummary}</span>
            {expired ? <Badge variant="warning" label="已过期" /> : null}
          </div>
          <button
            type="button"
            aria-expanded={expanded}
            data-slot="share-security-toggle"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition-colors outline-none hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <span>安全设置</span>
            <ChevronDown
              className={cn('size-3.5 transition-transform', expanded && 'rotate-180')}
            />
          </button>
        </div>
        {expanded ? formBody : null}
      </div>
    )
  }

  return (
    <section className="rounded-[var(--radius-container)] border bg-card">
      <div className="flex items-center gap-2 border-b px-5 py-3">
        <KeyRound className="size-4 text-muted-foreground" />
        <h3 className="text-sm font-semibold">分享链接的安全设置</h3>
        {expired ? (
          <span className="ml-auto rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive-strong">
            已过期
          </span>
        ) : hasPassword ? (
          <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            已设访问密码
          </span>
        ) : null}
      </div>
      {formBody}
    </section>
  )
}
