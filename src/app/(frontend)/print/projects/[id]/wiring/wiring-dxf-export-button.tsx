'use client'

import { useState } from 'react'
import { FileCode2 } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { useToast } from '@astryxdesign/core/Toast'
import { downloadBlob } from '@/lib/export-pdf'

export function WiringDxfExportButton({
  projectId,
  projectName,
}: {
  projectId: string
  projectName: string
}) {
  const [busy, setBusy] = useState(false)
  const showToast = useToast()

  const handleExport = async () => {
    if (busy) return
    setBusy(true)
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/cad-dxf`, {
        credentials: 'same-origin',
      })
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null
        throw new Error(err?.error ?? `导出失败（HTTP ${res.status}）`)
      }
      const bytes = await res.arrayBuffer()
      const fileName = `${projectName.replace(/[\\/:*?"<>|]/g, '_')}-强弱电施工图.dxf`
      downloadBlob(new Blob([bytes], { type: 'application/dxf;charset=utf-8' }), fileName)
      showToast({ body: '已导出 8 图层施工 CAD（.dxf）' })
    } catch (error) {
      showToast({
        body: error instanceof Error ? error.message : '导出施工 CAD 失败',
        type: 'error',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button
      size="sm"
      variant="secondary"
      className="print:hidden"
      data-slot="wiring-export-dxf-btn"
      isLoading={busy}
      isDisabled={busy}
      icon={<FileCode2 />}
      label="导出施工 CAD (.dxf)"
      onClick={() => void handleExport()}
    />
  )
}
