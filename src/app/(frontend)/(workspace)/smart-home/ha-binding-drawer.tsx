'use client'

import { useEffect, useMemo, useState } from 'react'
import { Check, Link2, Loader2, Sparkles, X } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Dialog } from '@astryxdesign/core/Dialog'
import { IconButton } from '@astryxdesign/core/IconButton'
import { TextInput } from '@astryxdesign/core/TextInput'
import type { HaEntityState } from '@/lib/desktop-ha'
import {
  allowedHaDomainsForDeviceType,
  autoPairHaEntities,
  extractHaEntityDomain,
  type AutoPairSuggestion,
  type HaPointDescriptor,
  type ProjectHaBindingItem,
} from '@/lib/ha-dashboard'
import { cn } from '@/lib/utils'

export type HaBindingDrawerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectName: string
  points: readonly HaPointDescriptor[]
  haStates: readonly HaEntityState[]
  savedBindings: readonly ProjectHaBindingItem[]
  readOnly: boolean
  saving: boolean
  onSave: (bindings: ProjectHaBindingItem[]) => Promise<{ ok: boolean; error?: string }>
}

function entityFriendlyName(state: HaEntityState): string {
  const friendly =
    typeof state.attributes.friendly_name === 'string' && state.attributes.friendly_name.trim()
      ? state.attributes.friendly_name.trim()
      : state.entityId
  const area =
    typeof state.attributes.area_name === 'string' && state.attributes.area_name.trim()
      ? state.attributes.area_name.trim()
      : typeof state.attributes.area === 'string' && state.attributes.area.trim()
        ? state.attributes.area.trim()
        : ''
  return area ? `${area} · ${friendly} (${state.entityId})` : `${friendly} (${state.entityId})`
}

/**
 * 实体绑定弹窗：把项目 3D 点位与 HA 实体 1:1 映射。
 * 支持「智能自动配对」与下拉微调，保存时仅向后端发送 `pointId <-> entityId`。
 */
export function HaBindingDrawer({
  open,
  onOpenChange,
  projectName,
  points,
  haStates,
  savedBindings,
  readOnly,
  saving,
  onSave,
}: HaBindingDrawerProps) {
  const [draftByPoint, setDraftByPoint] = useState<Record<string, string>>({})
  const [suggestions, setSuggestions] = useState<Record<string, AutoPairSuggestion>>({})
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const next: Record<string, string> = {}
    for (const item of savedBindings) next[item.pointId] = item.entityId
    setDraftByPoint(next)
    setSuggestions({})
    setError(null)
    setNotice(null)
  }, [open, savedBindings])

  const sortedEntities = useMemo(() => {
    return [...haStates]
      .filter((s) => extractHaEntityDomain(s.entityId) !== null)
      .sort((a, b) => a.entityId.localeCompare(b.entityId))
  }, [haStates])

  const filteredPoints = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return points
    return points.filter((p) => {
      const bound = draftByPoint[p.id] ?? ''
      return `${p.room} ${p.label} ${p.code} ${p.deviceType} ${bound}`.toLowerCase().includes(q)
    })
  }, [points, query, draftByPoint])

  const boundCount = useMemo(
    () => points.filter((p) => Boolean(draftByPoint[p.id]?.trim())).length,
    [points, draftByPoint],
  )

  if (!open) return null

  const handleAutoPair = () => {
    setError(null)
    const existingList: ProjectHaBindingItem[] = []
    for (const point of points) {
      const entityId = draftByPoint[point.id]?.trim().toLowerCase()
      const domain = entityId ? extractHaEntityDomain(entityId) : null
      if (!entityId || !domain) continue
      existingList.push({
        pointId: point.id,
        entityId,
        domain,
        room: point.room,
        label: point.label,
      })
    }
    const matched = autoPairHaEntities(points, haStates, existingList)
    if (matched.length === 0) {
      setNotice(
        haStates.length === 0
          ? '请先连接 Home Assistant 读取实体列表后再自动配对。'
          : '没有发现更多高置信度匹配，请手动下拉微调。',
      )
      return
    }
    setDraftByPoint((prev) => {
      const next = { ...prev }
      for (const s of matched) next[s.pointId] = s.entityId
      return next
    })
    const sugMap: Record<string, AutoPairSuggestion> = {}
    for (const s of matched) sugMap[s.pointId] = s
    setSuggestions((prev) => ({ ...prev, ...sugMap }))
    setNotice(`已自动匹配 ${matched.length} 个点位，请核对后点击保存。`)
  }

  const handleSave = async () => {
    setError(null)
    setNotice(null)
    const payloadBindings: ProjectHaBindingItem[] = []
    for (const point of points) {
      const entityId = (draftByPoint[point.id] ?? '').trim().toLowerCase()
      if (!entityId) continue
      const domain = extractHaEntityDomain(entityId)
      if (!domain) {
        setError(`点位「${point.label}」的实体 ID 无效：${entityId}`)
        return
      }
      payloadBindings.push({
        pointId: point.id,
        entityId,
        domain,
        room: point.room,
        label: point.label,
      })
    }
    const res = await onSave(payloadBindings)
    if (!res.ok) {
      setError(res.error ?? '保存失败，请重试')
      return
    }
    setNotice(`已保存 ${payloadBindings.length} 条绑定`)
    onOpenChange(false)
  }

  return (
    <Dialog
      isOpen={open}
      onOpenChange={onOpenChange}
      aria-label="实体绑定"
      width="min(94vw, 760px)"
      padding={0}
    >
      <div className="flex max-h-[82vh] flex-col overflow-hidden bg-card text-card-foreground">
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-subtle text-foreground">
              <Link2 className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-sm font-semibold text-foreground">
                  实体绑定 · {projectName}
                </h2>
                <Badge label={`${boundCount} / ${points.length}`} />
              </div>
            </div>
          </div>
          <IconButton
            variant="ghost"
            size="sm"
            label="关闭"
            icon={<X className="size-4" />}
            onClick={() => onOpenChange(false)}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border bg-subtle/40 px-5 py-3">
          <div className="min-w-48 flex-1">
            <TextInput
              label="筛选点位"
              isLabelHidden
              type="search"
              value={query}
              onChange={(val) => setQuery(val)}
              placeholder="筛选房间、点位或实体 ID"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              isDisabled={readOnly || haStates.length === 0}
              icon={<Sparkles className="size-3.5" />}
              label="智能自动配对"
              onClick={handleAutoPair}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              isDisabled={readOnly || boundCount === 0}
              label="清空"
              onClick={() => {
                setDraftByPoint({})
                setSuggestions({})
                setNotice('已清空草稿，点击保存生效')
              }}
            />
          </div>
        </div>

        {notice ? (
          <div className="border-b border-border bg-emerald-500/[0.06] px-5 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            {notice}
          </div>
        ) : null}
        {error ? (
          <div
            role="alert"
            className="border-b border-border bg-destructive/10 px-5 py-2 text-xs text-destructive"
          >
            {error}
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-2">
          {points.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              当前项目还没有布置 2D/3D 点位，请先到点位图添加设备。
            </div>
          ) : filteredPoints.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">无匹配点位</div>
          ) : (
            <div className="divide-y divide-border/70">
              {filteredPoints.map((point) => {
                const allowed = allowedHaDomainsForDeviceType(point.deviceType)
                const current = draftByPoint[point.id] ?? ''
                const suggestion = suggestions[point.id]
                const preferred = sortedEntities.filter((e) => {
                  const d = extractHaEntityDomain(e.entityId)
                  return d !== null && (allowed.length === 0 || allowed.includes(d))
                })
                const others = sortedEntities.filter((e) => {
                  const d = extractHaEntityDomain(e.entityId)
                  return d !== null && allowed.length > 0 && !allowed.includes(d)
                })

                return (
                  <div
                    key={point.id}
                    data-testid={`ha-bind-row-${point.id}`}
                    className={cn(
                      'flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4',
                      suggestion && 'bg-emerald-500/[0.03] px-2 -mx-2 rounded-lg',
                    )}
                  >
                    <div className="min-w-0 sm:w-64">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {point.label}
                        </span>
                        {point.code ? (
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                            {point.code}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span>{point.room || '未分区'}</span>
                        {allowed.length > 0 ? <span>· {allowed.join('/')}</span> : null}
                      </div>
                      {suggestion ? (
                        <div className="mt-1">
                          <span className="inline-block rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] leading-tight font-medium text-emerald-700 dark:text-emerald-300">
                            推荐 {suggestion.reason}
                          </span>
                        </div>
                      ) : null}
                    </div>

                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      {sortedEntities.length > 0 ? (
                        <select
                          aria-label={`绑定 ${point.label}`}
                          disabled={readOnly}
                          value={current}
                          onChange={(e) => {
                            const val = e.target.value
                            setDraftByPoint((prev) => {
                              const next = { ...prev }
                              if (!val) delete next[point.id]
                              else next[point.id] = val
                              return next
                            })
                            setSuggestions((prev) => {
                              if (!(point.id in prev)) return prev
                              const next = { ...prev }
                              delete next[point.id]
                              return next
                            })
                          }}
                          className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none disabled:opacity-60"
                        >
                          <option value="">未绑定</option>
                          {current && !sortedEntities.some((s) => s.entityId === current) ? (
                            <option value={current}>{current}（已保存）</option>
                          ) : null}
                          {preferred.length > 0 ? (
                            <optgroup label="推荐同类实体">
                              {preferred.map((s) => (
                                <option key={s.entityId} value={s.entityId}>
                                  {entityFriendlyName(s)}
                                </option>
                              ))}
                            </optgroup>
                          ) : null}
                          {others.length > 0 ? (
                            <optgroup label="其他实体">
                              {others.map((s) => (
                                <option key={s.entityId} value={s.entityId}>
                                  {entityFriendlyName(s)}
                                </option>
                              ))}
                            </optgroup>
                          ) : null}
                        </select>
                      ) : (
                        <div className="flex-1">
                          <TextInput
                            label={`手动输入 ${point.label} 的实体 ID`}
                            isLabelHidden
                            isDisabled={readOnly}
                            value={current}
                            onChange={(val) =>
                              setDraftByPoint((prev) => ({ ...prev, [point.id]: val }))
                            }
                            placeholder="如 light.living_main"
                          />
                        </div>
                      )}
                      {current ? (
                        <IconButton
                          variant="ghost"
                          size="sm"
                          isDisabled={readOnly}
                          label="解除绑定"
                          icon={<X className="size-3.5" />}
                          onClick={() =>
                            setDraftByPoint((prev) => {
                              const next = { ...prev }
                              delete next[point.id]
                              return next
                            })
                          }
                        />
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border bg-subtle/40 px-5 py-3.5">
          <span className="text-xs text-muted-foreground tabular-nums">
            仅保存映射关系，不上传 HA 令牌
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              label="取消"
              onClick={() => onOpenChange(false)}
            />
            <Button
              type="button"
              variant="primary"
              size="sm"
              isDisabled={readOnly || saving}
              icon={
                saving ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Check className="size-3.5" />
                )
              }
              label={saving ? '保存中…' : '保存绑定'}
              onClick={() => void handleSave()}
            />
          </div>
        </div>
      </div>
    </Dialog>
  )
}
