'use client'

import { useCallback, useState, type MutableRefObject } from 'react'

import { download, exportSheetPng } from '@/board/canvas/export'
import type { BoardDoc, BoardFile, SheetObj, ViewSettings } from '@/board/core/types'
import { sheetsOf } from '@/board/core/ops'
import type { useBoardHistory } from '@/board/core/history'
import { smartHomePack } from '@/board/packs/smart-home'
import { encodeDoc, exportBoardJson, parseBoardJson } from '@/board/packs/smart-home/codec'
import { buildConstructionDxf, type ConstructionDxfResult } from '@/lib/dxf-construction-export'
import type { ProjectDefaults } from '@/lib/point-map-items'

import type { usePointMapToast } from './point-map-toast'

const pack = smartHomePack

type ShowToast = ReturnType<typeof usePointMapToast>

export type UsePointMapIoArgs = {
  board: ReturnType<typeof useBoardHistory>
  filesRef: MutableRefObject<Record<string, BoardFile>>
  setFiles: React.Dispatch<React.SetStateAction<Record<string, BoardFile>>>
  commit: (next: BoardDoc | ((d: BoardDoc) => BoardDoc)) => void
  setSelection: React.Dispatch<React.SetStateAction<Set<string>>>
  fitSheet: (sheetId: string | null) => void
  activeSheet: SheetObj | null
  view: ViewSettings
  hidden: Set<string>
  projectName: string
  platform: string | null
  productImage: (id: string) => string | null
  defaults: ProjectDefaults
  showToast: ShowToast
}

export function usePointMapIo({
  board,
  filesRef,
  setFiles,
  commit,
  setSelection,
  fitSheet,
  activeSheet,
  view,
  hidden,
  projectName,
  platform,
  productImage,
  defaults,
  showToast,
}: UsePointMapIoArgs) {
  const [cadPreview, setCadPreview] = useState<ConstructionDxfResult | null>(null)

  const buildCurrentDxf = useCallback((): ConstructionDxfResult => {
    const scene = {
      elements: encodeDoc(board.current.current.doc),
      files: filesRef.current,
    }
    return buildConstructionDxf({
      projectName,
      platform,
      scene,
      sheetId: activeSheet?.sheetId ?? null,
    })
  }, [board, filesRef, projectName, platform, activeSheet])

  const triggerDxfDownload = useCallback(
    (result: ConstructionDxfResult) => {
      const bytes = new Uint8Array(result.bytes.byteLength)
      bytes.set(result.bytes)
      download(new Blob([bytes.buffer], { type: 'application/dxf;charset=utf-8' }), result.fileName)
      showToast({
        body: result.calibrated
          ? `已导出 8 图层施工 CAD（${result.scaleLabel}，${result.validPointCount} 个点位）`
          : `已导出 8 图层施工 CAD（${result.scaleLabel}，${result.validPointCount} 个点位）`,
      })
    },
    [showToast],
  )

  const exportDxf = useCallback(() => {
    try {
      const result = buildCurrentDxf()
      triggerDxfDownload(result)
    } catch (error) {
      showToast({
        body: error instanceof Error ? error.message : '导出施工 CAD 失败',
        type: 'error',
      })
    }
  }, [buildCurrentDxf, triggerDxfDownload, showToast])

  const openCadPreview = useCallback(() => {
    try {
      setCadPreview(buildCurrentDxf())
    } catch (error) {
      showToast({
        body: error instanceof Error ? error.message : '生成施工 CAD 预览失败',
        type: 'error',
      })
    }
  }, [buildCurrentDxf, showToast])

  const closeCadPreview = useCallback(() => setCadPreview(null), [])

  const downloadPreviewDxf = useCallback(() => {
    if (!cadPreview) return
    triggerDxfDownload(cadPreview)
  }, [cadPreview, triggerDxfDownload])

  const exportPng = useCallback(async () => {
    const sheet = activeSheet
    if (!sheet) return showToast({ body: '还没有图纸', type: 'error' })
    const dismissLoading = showToast({ body: '正在生成图片…', isAutoHide: false })
    try {
      const { blob, scale } = await exportSheetPng({
        doc: board.current.current.doc,
        files: filesRef.current,
        sheet,
        pack,
        view,
        hidden,
        project: projectName,
        productImage,
        defaults,
      })
      download(blob, `${projectName}-${sheet.name}-点位图.png`)
      showToast({
        body: scale
          ? `已导出（${pack.paper} · 1:${scale}，打印选「实际大小」）`
          : '已导出（图纸未标定，按纸张铺满）',
      })
    } catch (error) {
      showToast({ body: error instanceof Error ? error.message : '导出失败', type: 'error' })
    } finally {
      dismissLoading()
    }
  }, [activeSheet, board, filesRef, view, hidden, projectName, showToast, productImage, defaults])

  const exportJson = useCallback(() => {
    download(
      new Blob([exportBoardJson(board.current.current.doc, filesRef.current, projectName)], {
        type: 'application/json',
      }),
      `${projectName}-画板.json`,
    )
  }, [board, filesRef, projectName])

  const importJson = useCallback(
    async (file: File) => {
      try {
        const r = parseBoardJson(await file.text())
        setFiles((f) => ({ ...f, ...r.files }))
        commit(r.doc)
        setSelection(new Set())
        setTimeout(() => fitSheet(sheetsOf(r.doc)[0]?.sheetId ?? null), 60)
        showToast({ body: '已导入，可按 Ctrl/⌘ + Z 撤销；确认无误后保存' })
      } catch (error) {
        showToast({ body: error instanceof Error ? error.message : '导入失败', type: 'error' })
      }
    },
    [commit, fitSheet, setFiles, setSelection, showToast],
  )

  return {
    cadPreview,
    exportDxf,
    openCadPreview,
    closeCadPreview,
    downloadPreviewDxf,
    exportPng,
    exportJson,
    importJson,
  }
}
