'use client'

import type { ReactNode } from 'react'

import { Button } from '@astryxdesign/core/Button'
import { DateInput, type DateInputProps } from '@astryxdesign/core/DateInput'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { FieldLabel } from '@astryxdesign/core/Field'
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout'
import { NumberInput } from '@astryxdesign/core/NumberInput'
import { Selector } from '@astryxdesign/core/Selector'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import {
  SERVICE_BILLING,
  SERVICE_RECORD_STATUSES,
  SERVICE_RECORD_TYPES,
  type ServiceRecordType,
} from '@/lib/after-sales'

export type ServiceFormState = {
  type: ServiceRecordType
  title: string
  serviceDate: string
  status: string
  billing: string
  fee: string
  technician: string
  devices: string
  detail: string
  nextVisitAt: string
}

const isoDate = (s: string) => (s || undefined) as DateInputProps['value']

function Field({
  label,
  error,
  htmlFor,
  children,
}: {
  label: string
  error?: string
  htmlFor?: string
  children: ReactNode
}) {
  return (
    <div className="grid gap-1.5">
      <FieldLabel label={label} inputID={htmlFor ?? ''} />
      {children}
      {error ? <p className="text-xs text-destructive-strong">{error}</p> : null}
    </div>
  )
}

export function ServiceRecordDialog({
  editing,
  errors,
  pending,
  today,
  onClose,
  onPatch,
  onChangeType,
  onChangeDate,
  onSubmit,
}: {
  editing: { id: string | null; form: ServiceFormState } | null
  errors: Record<string, string>
  pending: boolean
  today: string
  onClose: () => void
  onPatch: (patch: Partial<ServiceFormState>) => void
  onChangeType: (type: ServiceRecordType) => void
  onChangeDate: (date: string) => void
  onSubmit: () => void
}) {
  const form = editing?.form
  const technicianField = form ? (
    <Field label="服务人员" htmlFor="svc-tech">
      <TextInput
        label="服务人员"
        isLabelHidden
        id="svc-tech"
        value={form.technician}
        onChange={(v) => onPatch({ technician: v })}
      />
    </Field>
  ) : null

  return (
    <Dialog isOpen={Boolean(editing)} onOpenChange={(o) => !o && !pending && onClose()} width={576}>
      <Layout
        header={
          <DialogHeader
            title={editing?.id ? '编辑维保记录' : '新建维保记录'}
            subtitle={form ? SERVICE_RECORD_TYPES.find((t) => t.value === form.type)?.hint : null}
            onOpenChange={(o) => !o && !pending && onClose()}
          />
        }
        content={
          <LayoutContent padding={5}>
            {form ? (
              <div className="grid gap-4 py-1">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="类型" error={errors.type}>
                    <Selector
                      label="类型"
                      isLabelHidden
                      value={form.type}
                      onChange={(v) => onChangeType(v as ServiceRecordType)}
                      isDisabled={form.type === 'backup'}
                      options={SERVICE_RECORD_TYPES.filter(
                        (t) => t.value !== 'backup' || form.type === 'backup',
                      ).map((t) => ({ value: t.value, label: t.label }))}
                    />
                  </Field>
                  <Field label="服务日期" error={errors.serviceDate} htmlFor="svc-date">
                    <DateInput
                      label="服务日期"
                      isLabelHidden
                      id="svc-date"
                      value={isoDate(form.serviceDate)}
                      onChange={(v) => onChangeDate(v ?? '')}
                    />
                  </Field>
                </div>
                <Field label="摘要" error={errors.title} htmlFor="svc-title">
                  <TextInput
                    label="例如：主卧窗帘电机无响应"
                    isLabelHidden
                    id="svc-title"
                    value={form.title}
                    placeholder="例如：主卧窗帘电机无响应"
                    onChange={(v) => onPatch({ title: v })}
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="状态">
                    <Selector
                      label="状态"
                      isLabelHidden
                      value={form.status}
                      onChange={(v) => onPatch({ status: v })}
                      options={SERVICE_RECORD_STATUSES.map((s) => ({
                        value: s.value,
                        label: s.label,
                      }))}
                    />
                  </Field>
                  <Field label="收费方式">
                    <Selector
                      label="收费方式"
                      isLabelHidden
                      value={form.billing}
                      onChange={(v) => onPatch({ billing: v })}
                      options={SERVICE_BILLING.map((b) => ({ value: b.value, label: b.label }))}
                    />
                  </Field>
                  {form.billing === 'paid' ? (
                    <Field label="收费金额（元）" error={errors.fee} htmlFor="svc-fee">
                      <NumberInput
                        label="收费金额（元）"
                        isLabelHidden
                        id="svc-fee"
                        min={0}
                        hasClear
                        value={form.fee === '' ? null : Number(form.fee)}
                        onChange={(v: number | null) =>
                          onPatch({ fee: v == null ? '' : String(v) })
                        }
                      />
                    </Field>
                  ) : (
                    technicianField
                  )}
                </div>
                {form.billing === 'paid' ? technicianField : null}
                <Field label="涉及设备 / 更换明细" htmlFor="svc-devices">
                  <TextArea
                    id="svc-devices"
                    label="涉及设备 / 更换明细"
                    isLabelHidden
                    rows={2}
                    value={form.devices}
                    placeholder="例如：主卧 C2 窗帘电机 → 更换为同型号新件（SN 后四位 8812）"
                    onChange={(v) => onPatch({ devices: v })}
                  />
                </Field>
                <Field label="处理过程与结果" htmlFor="svc-detail">
                  <TextArea
                    id="svc-detail"
                    label="处理过程与结果"
                    isLabelHidden
                    rows={3}
                    value={form.detail}
                    onChange={(v) => onPatch({ detail: v })}
                  />
                </Field>
                <Field label="下次回访（可选）" error={errors.nextVisitAt} htmlFor="svc-next">
                  <DateInput
                    label="下次回访（可选）"
                    isLabelHidden
                    id="svc-next"
                    controlClassName="sm:w-48"
                    value={isoDate(form.nextVisitAt)}
                    min={isoDate(today)}
                    onChange={(v) => onPatch({ nextVisitAt: v ?? '' })}
                  />
                </Field>
              </div>
            ) : null}
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <Button variant="secondary" isDisabled={pending} onClick={onClose} label="取消" />
            <Button isDisabled={pending} isLoading={pending} onClick={onSubmit} label="保存" />
          </LayoutFooter>
        }
      />
    </Dialog>
  )
}
