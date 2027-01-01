import { buildDefaultWallStripPath, polylineAnchor } from '@/board/core/light-strip-path'
import {
  computeAutoSheetScale,
  parseAreaM2Hint,
  parsePlanDimensionsHint,
  parseRawVisionScaleEstimate,
} from '@/board/core/scale'
import type { AreaObj } from '@/board/core/types'
import { inferAreaType, isAreaType } from '@/lib/area-types'
import {
  CAMERA_PER_FLOOR,
  DESIGN_RULE_TEXT,
  isDrawingOnlyType,
  isSpeakerArea,
  ONE_PER_AREA_TYPES,
  VRF_PER_FLOOR,
} from '@/lib/design-rules'
import { deviceTypeOf } from '@/lib/device-types'
import {
  FLOORPLAN_STANDARDIZE_REQUIRED_FOR_AI_ERROR,
  isSheetBackdropStandardized,
  readSheetBackdropMeta,
} from '@/lib/floorplan-backdrop'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import {
  analyzeScene,
  buildAreaElements,
  buildPointElements,
  buildSheetElements,
  compactScene,
  formatReadableSheetName,
  nextPointCode,
  type SheetSourceGeometry,
} from '@/lib/point-scene'
import { sceneDimensionsFromPixels } from '@/lib/sheet-spec'
import { parsePointImport, planToElements } from '@/plugins/ai-import/point-import'

import {
  awaitRecognition,
  getRecognitionStatus,
  IMAGE_KIND_LABEL,
  redetectFloorPlanFromUrl,
} from '../upload-handler'
import { callVision, extractJson, loadImageDataUrlForVision } from '../vision'
import type { AiToolHandler } from './context'
import { resolveMcpFloorPlan, resolveMcpSheet, uploadMcpFloorPlan } from './mcp-floor-plan'
import {
  buildVisionPlanPrompt,
  filterVisionPlacements,
  VISION_ALLOWED_TYPES,
  VISION_DEFAULT_TYPES,
  VISION_PLAN_SYSTEM,
  VISION_RULES_APPLIED_TEXT,
} from './vision-plan-prompt'
import {
  ensureBlankSheet,
  loadEditablePointMap,
  resolveKnownDeviceType,
  savePointMapAndRefresh,
  toolError,
  trimStr,
  unstandardizedBackdropResult,
} from './tool-helpers'

const AUTO_ALL_DRAWING_TYPES = new Set([
  'lighting-layout',
  'lighting_plan',
  'pure_floor_plan',
  'furniture_plan',
  'switch_plan',
  'mixed_cad',
])

export const floorPlanToolHandlers: Record<string, AiToolHandler> = {
  async add_floor_sheet(args, ctx) {
    const loaded = await loadEditablePointMap(ctx)
    if (!loaded.ok) return loaded.response
    const { payload, project, projectId, norm, files } = loaded
    let { elements, analyzed } = loaded

    const existingRealSheets = analyzed.sheets.filter((s) => s.fileId !== 'blank-sheet' && s.url)
    const lastRealSheet = existingRealSheets[existingRealSheets.length - 1] ?? null
    const skipRecognition = args.importMode === 'none'
    let mcpMedia: Awaited<ReturnType<typeof resolveMcpFloorPlan>> = null
    let sourceGeometry: SheetSourceGeometry | undefined
    if (ctx.mcp) {
      const access = { payload, user: ctx.user, projectId }
      if (!skipRecognition && !ctx.visionModels?.length)
        return toolError('后台尚未启用视觉模型，纯挂载请指定 importMode: none', '未配置视觉模型')
      if (args.imageBase64 !== undefined) {
        if (args.url !== undefined || args.mediaId !== undefined)
          return toolError('上传图纸时请勿同时提供 url 或 mediaId', '图纸来源重复')
        const uploaded = await uploadMcpFloorPlan(access, args)
        if ('error' in uploaded) return { result: uploaded, summary: '图纸上传失败' }
        mcpMedia = uploaded
        sourceGeometry = uploaded.sourceGeometry
      } else {
        mcpMedia =
          args.url !== undefined || args.mediaId !== undefined
            ? await resolveMcpFloorPlan(access, analyzed.sheets, args)
            : lastRealSheet
              ? await resolveMcpSheet(access, lastRealSheet)
              : null
      }
      if (!mcpMedia)
        return toolError(
          '图纸不可访问，请上传图片或使用当前项目的 mediaId / 站内媒体路径',
          '图纸不可用',
        )
    }
    const url = mcpMedia?.url ?? (trimStr(args.url, 2000) || lastRealSheet?.url || '')
    if (!url) return toolError('当前项目还没有上传过户型图纸，请先拖入或上传户型图', '缺少户型图纸')

    const inferredMediaId = lastRealSheet?.fileId?.startsWith('sheet-')
      ? lastRealSheet.fileId.slice(6)
      : null
    const mediaId = mcpMedia?.mediaId ?? (trimStr(args.mediaId, 128) || inferredMediaId)
    const rawName = trimStr(args.sheetName, 40) || lastRealSheet?.name
    const name = formatReadableSheetName(rawName, analyzed.sheets.length, project.name)
    const fileId = mediaId ? `sheet-${mediaId}` : `sheet-${Date.now().toString(36)}`

    const sameSheet = analyzed.sheets.find((s) => s.fileId === fileId || (s.url && s.url === url))
    const existingSheetEl = sameSheet
      ? elements.find((e) => e.id === sameSheet.elementId)
      : undefined
    const existingBackdrop = sameSheet
      ? readSheetBackdropMeta(existingSheetEl?.customData, { url: sameSheet.url, mediaId })
      : null
    const targetBackdropStandardized = sameSheet
      ? isSheetBackdropStandardized(
          existingBackdrop,
          existingSheetEl?.customData?.standardizedFileId,
        )
      : false

    const allowOriginalFallback = args.allowOriginalFallback === true
    // AI 智能导入/识别前强制校验：已有未规范复刻底图时默认拦截（0 修改、0 调视觉、0 点位写入）；显式 allowOriginalFallback=true 时降级基于原图继续
    if (!skipRecognition && sameSheet && !targetBackdropStandardized && !allowOriginalFallback) {
      return unstandardizedBackdropResult(projectId, {
        sheetId: sameSheet.id,
        sheetName: sameSheet.name,
      })
    }

    const effectiveRecognitionUrl =
      targetBackdropStandardized && existingBackdrop?.standardizedImageUrl
        ? existingBackdrop.standardizedImageUrl
        : url
    const effectiveRecognitionMediaId =
      targetBackdropStandardized && existingBackdrop?.standardizedMediaId
        ? existingBackdrop.standardizedMediaId
        : mediaId

    if (!sameSheet) files[fileId] = { id: fileId, dataURL: url, mimeType: 'image/png' }
    const shouldReplace = !skipRecognition || args.replaceExisting === true

    let sheetDims: { w: number; h: number } | undefined
    if (!sameSheet && mediaId && !ctx.mcp) {
      const mediaDoc = await payload
        .findByID({
          collection: 'media',
          id: mediaId,
          depth: 0,
          overrideAccess: true,
          select: { width: true, height: true },
        })
        .catch(() => null)
      const mw = typeof mediaDoc?.width === 'number' ? mediaDoc.width : null
      const mh = typeof mediaDoc?.height === 'number' ? mediaDoc.height : null
      if (mw && mh && mw > 0 && mh > 0) {
        sheetDims = sceneDimensionsFromPixels(mw, mh)
      }
    }

    if (sameSheet) {
      if (shouldReplace) {
        const sx1 = sameSheet.x + sameSheet.width
        const sy1 = sameSheet.y + sameSheet.height
        elements = elements.filter((el) => {
          const k = el.customData?.kind
          if (k === 'sheet' || k === 'sheet-title') return true
          const cx = el.x + (el.width ?? 0) / 2
          const cy = el.y + (el.height ?? 0) / 2
          return !(cx >= sameSheet.x && cx <= sx1 && cy >= sameSheet.y && cy <= sy1)
        })
      }
    } else if (
      analyzed.sheets.length === 1 &&
      analyzed.sheets[0].fileId === 'blank-sheet' &&
      analyzed.points.length === 0 &&
      analyzed.areas.length === 0
    ) {
      elements = [
        ...buildSheetElements({
          index: 0,
          name,
          fileId,
          mediaId,
          sourceGeometry,
          ...(sheetDims ? { width: sheetDims.w, height: sheetDims.h } : {}),
        }),
        ...elements.filter(
          (e) => e.customData?.kind !== 'sheet' && e.customData?.kind !== 'sheet-title',
        ),
      ]
    } else {
      elements.push(
        ...buildSheetElements({
          index: analyzed.sheets.length,
          name,
          fileId,
          mediaId,
          sourceGeometry,
          ...(sheetDims ? { width: sheetDims.w, height: sheetDims.h } : {}),
        }),
      )
    }

    analyzed = analyzeScene({ elements, files })
    const targetSheet =
      analyzed.sheets.find((s) => s.fileId === fileId || (s.url && s.url === url)) ??
      analyzed.sheets[analyzed.sheets.length - 1]

    // 新上传的未规范复刻底图：若未指定 importMode: 'none' 且未显式跳过规范复刻，仅挂载干净底图，绝不运行 AI 点位生成
    if (!skipRecognition && !targetBackdropStandardized && !allowOriginalFallback) {
      await savePointMapAndRefresh(
        payload,
        ctx,
        projectId,
        project.pointMap,
        compactScene(elements, files, norm.appState),
      )
      const sheetName = targetSheet?.name ?? name
      return unstandardizedBackdropResult(
        projectId,
        {
          sheetAdded: true,
          sheetId: targetSheet?.id ?? null,
          sheetName,
          url,
          mediaId,
          recognizedPoints: 0,
          recognizedAreas: 0,
          error: `已挂载原始户型底图「${sheetName}」，${FLOORPLAN_STANDARDIZE_REQUIRED_FOR_AI_ERROR}`,
        },
        `已添加底图「${sheetName}」，请先完成「规范复刻（2 积分）」后再使用 AI 点位生成`,
      )
    }

    const requestedMode =
      args.importMode === 'all' || args.importMode === 'none' || args.importMode === 'switches'
        ? args.importMode
        : null
    if (
      !ctx.mcp &&
      !skipRecognition &&
      (await getRecognitionStatus(effectiveRecognitionMediaId, effectiveRecognitionUrl)).status ===
        'pending'
    )
      ctx.notify?.('正在等待图纸视觉识别完成…')
    let bundle =
      ctx.mcp || skipRecognition
        ? null
        : await awaitRecognition(effectiveRecognitionMediaId, effectiveRecognitionUrl)
    if (bundle?.imageKind && bundle.imageKind !== 'floor-plan') {
      return toolError(
        `这张图片是「${IMAGE_KIND_LABEL[bundle.imageKind]}」，不是户型图纸，不能添加到点位图；请结合视觉识图结论直接回答用户`,
        '非户型图纸，未添加',
      )
    }
    const hasImportedPoints = Array.isArray(args.detectedPoints) && args.detectedPoints.length > 0
    if (!skipRecognition && !hasImportedPoints && (args.redetect === true || !bundle)) {
      ctx.notify?.('正在识别图纸点位…')
      bundle = await redetectFloorPlanFromUrl({
        mediaId: effectiveRecognitionMediaId,
        url: effectiveRecognitionUrl,
        userId: ctx.user.id,
        recordUsage: ctx.recordUsage,
        ...(ctx.mcp
          ? {
              models: ctx.visionModels,
              authorizedMedia: true,
              mediaAuthorization: ctx.mcpMediaAuthorization,
            }
          : {}),
      })
    }
    const visionStatus = bundle?.vision?.status
    if (
      !skipRecognition &&
      !hasImportedPoints &&
      (!bundle ||
        visionStatus === 'failed' ||
        visionStatus === 'unavailable' ||
        visionStatus === 'pending')
    ) {
      return toolError(
        bundle?.vision?.error ??
          (visionStatus === 'pending'
            ? '图纸仍在识别，请稍后重试。'
            : '图纸视觉识别失败，请稍后重试或仅添加底图（importMode: none）。'),
        '图纸点位暂未导入',
      )
    }
    const importMode: 'switches' | 'all' | 'none' =
      requestedMode ??
      (AUTO_ALL_DRAWING_TYPES.has(bundle?.vision?.drawingType ?? '') ||
      (!bundle?.switchPoints.length && (bundle?.lightPoints.length ?? 0) > 0)
        ? 'all'
        : 'switches')
    let rawPts: Record<string, unknown>[] = hasImportedPoints
      ? (args.detectedPoints as Record<string, unknown>[])
      : []
    if (importMode === 'none') {
      rawPts = []
    } else if (rawPts.length === 0 && bundle) {
      rawPts =
        importMode === 'switches'
          ? bundle.switchPoints
          : [...bundle.switchPoints, ...bundle.lightPoints, ...bundle.points].filter(
              (p, i, all) =>
                all.findIndex(
                  (q) =>
                    q.type === p.type && Math.abs(q.x - p.x) < 0.004 && Math.abs(q.y - p.y) < 0.004,
                ) === i,
            )
    }

    let createdAreas = 0
    if (
      targetSheet &&
      importMode !== 'none' &&
      bundle?.areas?.length &&
      !analyzed.areas.some((a) => a.sheetId === targetSheet.id)
    ) {
      for (const a of bundle.areas) {
        const [rx, ry, rw, rh] = a.rect
        if (rw <= 0.02 || rh <= 0.02) continue
        const areaName = a.name || '房间'
        elements.push(
          ...buildAreaElements({
            name: areaName,
            areaType: isAreaType(a.type) ? a.type : inferAreaType(areaName),
            x: targetSheet.x + rx * targetSheet.width,
            y: targetSheet.y + ry * targetSheet.height,
            width: rw * targetSheet.width,
            height: rh * targetSheet.height,
          }),
        )
        createdAreas++
      }
    }

    let recognizedCount = 0
    if (targetSheet && rawPts.length > 0) {
      const usedCodes = new Set(analyzed.points.map((p) => p.code).filter(Boolean))
      for (const p of rawPts) {
        const rx = typeof p.x === 'number' ? p.x : Number(p.x)
        const ry = typeof p.y === 'number' ? p.y : Number(p.y)
        if (!Number.isFinite(rx) || !Number.isFinite(ry) || rx < 0 || rx > 1 || ry < 0 || ry > 1)
          continue
        const dt = resolveKnownDeviceType(p.type, 'switch-2')
        const code = nextPointCode(dt, usedCodes)
        usedCodes.add(code)
        elements.push(
          ...buildPointElements({
            deviceType: dt,
            cx: targetSheet.x + rx * targetSheet.width,
            cy: targetSheet.y + ry * targetSheet.height,
            code,
          }),
        )
        recognizedCount++
      }
    }

    await savePointMapAndRefresh(
      payload,
      ctx,
      projectId,
      project.pointMap,
      compactScene(elements, files, norm.appState),
    )
    return {
      result: {
        sheetId: targetSheet?.id ?? null,
        sheetName: targetSheet?.name ?? name,
        width: targetSheet?.width ?? null,
        height: targetSheet?.height ?? null,
        mediaId,
        contentBox: targetSheet?.contentBox ?? null,
        sourceWidth: targetSheet?.sourceWidth ?? null,
        sourceHeight: targetSheet?.sourceHeight ?? null,
        ...(mcpMedia ? { pixelWidth: mcpMedia.width, pixelHeight: mcpMedia.height } : {}),
        url,
        importMode,
        recognizedPoints: recognizedCount,
        recognizedAreas: createdAreas,
        detectedSummary: bundle?.summary ?? null,
        recognition: bundle?.summary?.confirmText ?? null,
        vision: bundle?.vision
          ? {
              status: bundle.vision.status,
              model: bundle.vision.model,
              drawingType: bundle.vision.drawingType,
              legend: bundle.vision.legend,
              annotatedCounts: bundle.vision.annotatedCounts,
              issues: bundle.vision.issues,
            }
          : null,
        totalSheets: analyzed.sheets.length,
        note: recognizedCount
          ? `已在图纸上生成 ${recognizedCount} 个点位（模式：${importMode === 'switches' ? '仅开关' : '全部'}）与 ${createdAreas} 个房间分区`
          : '图纸已添加（未检测到标准 CAD 点位符号，按规则保持 0 默认点位，可在画布手动放置或导入识别 JSON）',
      },
      summary: recognizedCount
        ? `已添加图纸「${name}」（${recognizedCount} 个点位 · ${createdAreas} 个房间${bundle?.vision?.status === 'done' ? ' · 已视觉识别' : ''}）`
        : `已添加户型图「${name}」（无默认点位）`,
      href: `/projects/${projectId}/point-map`,
      hrefLabel: '查看点位图',
    }
  },

  async import_points_json(args, ctx) {
    const jsonText = typeof args.jsonText === 'string' ? args.jsonText.trim() : ''
    if (!ctx.projectId) return toolError('没有关联项目，请先新建或关联项目', '未关联项目')
    if (!jsonText) return toolError('缺少 jsonText 内容', '缺少 JSON 内容')
    if (
      args.coordSpace !== undefined &&
      args.coordSpace !== 'sheet' &&
      args.coordSpace !== 'source'
    )
      return toolError('coordSpace 必须是 sheet 或 source', '坐标空间无效')

    const loaded = await loadEditablePointMap(ctx)
    if (!loaded.ok) return loaded.response
    const { payload, project, projectId, norm, files } = loaded
    let { elements, analyzed } = loaded
    if (!analyzed.sheets.length) analyzed = ensureBlankSheet(elements, files)

    const mode = args.mode === 'replace' ? 'replace' : 'append'
    const parsed = parsePointImport(
      jsonText,
      analyzed.sheets,
      null,
      mode === 'replace',
      args.coordSpace,
    )
    if (!parsed.ok) return toolError(parsed.error, `导入失败：${parsed.error}`)

    const allowOriginalFallback = args.allowOriginalFallback === true
    const unstandardizedTargets = parsed.plan.sheets.filter(({ sheet }) => {
      if (!sheet.fileId || sheet.fileId === BLANK_SHEET_FILE_ID || sheet.url === BLANK_SHEET_URL)
        return true
      const sheetEl = elements.find((e) => e.id === sheet.elementId)
      const meta = readSheetBackdropMeta(sheetEl?.customData, {
        url: sheet.url,
        mediaId: trimStr(sheetEl?.customData?.mediaId, 128) || null,
      })
      return !isSheetBackdropStandardized(meta, sheetEl?.customData?.standardizedFileId)
    })
    if (unstandardizedTargets.length && !allowOriginalFallback) {
      return unstandardizedBackdropResult(projectId, {
        sheetNames: unstandardizedTargets.map(({ sheet }) => sheet.name),
      })
    }

    const usedCodes = new Set(analyzed.points.map((p) => p.code).filter(Boolean))
    if (mode === 'replace') {
      const sheetIds = new Set(parsed.plan.sheets.map(({ sheet }) => sheet.id))
      const removedIds = new Set(
        [...analyzed.points, ...analyzed.areas]
          .filter((item) => item.sheetId && sheetIds.has(item.sheetId))
          .map((item) => item.id),
      )
      const groups = new Set(
        elements.filter((el) => removedIds.has(el.id)).flatMap((el) => el.groupIds ?? []),
      )
      elements = elements.filter(
        (el) =>
          !removedIds.has(el.id) &&
          !(
            ['label', 'area-label'].includes(String(el.customData?.kind)) &&
            el.groupIds?.some((id) => groups.has(id))
          ),
      )
    }
    const built = planToElements(parsed.plan, usedCodes)
    elements.push(...built.areas, ...built.points)

    const compacted = compactScene(elements, files, norm.appState)
    if (ctx.mcp && Buffer.byteLength(JSON.stringify(compacted)) > 190 * 1024)
      return toolError('点位图超过 190KB 上限，请拆分图纸', '点位图过大，未保存')

    await savePointMapAndRefresh(payload, ctx, projectId, project.pointMap, compacted)
    return {
      result: {
        addedAreas: parsed.plan.areaCount,
        addedPoints: parsed.plan.pointCount,
        warnings: parsed.plan.warnings,
        mode,
        sheets: parsed.plan.sheets.map(({ sheet, points, areas }) => ({
          sheetId: sheet.id,
          sheetName: sheet.name,
          addedPoints: points.length,
          addedAreas: areas.length,
        })),
        totalPoints: analyzeScene(compacted).points.length,
      },
      summary: `已导入 ${parsed.plan.areaCount} 个区域、${parsed.plan.pointCount} 个点位`,
      href: `/projects/${projectId}/point-map`,
      hrefLabel: '查看点位图',
    }
  },

  async setup_rooms_and_points(args, ctx) {
    if (!ctx.projectId) return toolError('没有关联项目，请先新建或选择项目', '未关联项目')
    const rawRooms = Array.isArray(args.rooms) ? (args.rooms as Record<string, unknown>[]) : []
    if (!rawRooms.length) return toolError('请提供 rooms 房间列表', '未提供房间列表')

    const loaded = await loadEditablePointMap(ctx, '没有关联项目，请先新建或选择项目')
    if (!loaded.ok) return loaded.response
    const { payload, project, projectId, norm, files } = loaded
    let { elements, analyzed } = loaded

    if (analyzed.sheets.some((s) => s.fileId && s.fileId !== 'blank-sheet')) {
      return {
        result: {
          skipped: true,
          reason:
            '当前项目已包含真实上传的户型图。按系统规则，点位图打开时不生成网格默认点位，只有真实识别到的点位（add_floor_sheet 的 detectedPoints 或 import_points_json）才会生成图标。',
        },
        summary: '已保持真实户型图干净（不生成网格默认点位）',
        href: `/projects/${projectId}/point-map`,
        hrefLabel: '打开点位图',
      }
    }

    const sheetName = trimStr(args.sheetName, 40) || '一层平面图'
    if (args.mode === 'replace') {
      elements = []
      analyzed = analyzeScene({ elements, files })
    }
    let sheet = analyzed.sheets.find((s) => s.name === sheetName) ?? analyzed.sheets[0]
    if (!sheet) {
      analyzed = ensureBlankSheet(elements, files, sheetName)
      sheet = analyzed.sheets[0]!
    }

    const usedCodes = new Set(analyzed.points.map((p) => p.code).filter(Boolean))
    const cols = Math.min(4, Math.max(2, Math.ceil(Math.sqrt(rawRooms.length))))
    const rows = Math.ceil(rawRooms.length / cols)
    const pad = 48
    const gap = 24
    const cellW = Math.floor((sheet.width - pad * 2 - gap * (cols - 1)) / cols)
    const cellH = Math.floor((sheet.height - pad * 2 - gap * (rows - 1)) / rows)

    let addedAreas = 0
    let addedPoints = 0
    let ruleSkipped = 0
    let vrfCount = 0
    let cameraCount = 0
    for (const [idx, r] of rawRooms.entries()) {
      const rName = trimStr(r.name, 30) || `房间 ${idx + 1}`
      const rx = sheet.x + pad + (idx % cols) * (cellW + gap)
      const ry = sheet.y + pad + Math.floor(idx / cols) * (cellH + gap)
      elements.push(
        ...buildAreaElements({
          name: rName,
          areaType: isAreaType(r.type) ? r.type : inferAreaType(rName),
          x: rx,
          y: ry,
          width: cellW,
          height: cellH,
        }),
      )
      addedAreas++

      const devs = Array.isArray(r.devices) ? (r.devices as Record<string, unknown>[]) : []
      const flatTypes: string[] = []
      for (const d of devs) {
        const dt = resolveKnownDeviceType(d.deviceType ?? d.type)
        if (!dt) continue
        if (
          isDrawingOnlyType(dt) ||
          (dt === 'speaker' &&
            !isSpeakerArea(
              typeof r.type === 'string' ? r.type : null,
              typeof r.name === 'string' ? r.name : '',
            ))
        ) {
          ruleSkipped++
          continue
        }
        let c = Math.min(20, Math.max(1, Math.round(Number(d.count) || 1)))
        if (dt === 'vrf-controller') c = Math.min(c, VRF_PER_FLOOR - vrfCount)
        if (dt === 'camera') c = Math.min(c, CAMERA_PER_FLOOR - cameraCount)
        if (ONE_PER_AREA_TYPES.has(dt)) c = flatTypes.some((t) => ONE_PER_AREA_TYPES.has(t)) ? 0 : 1
        if (c <= 0) {
          ruleSkipped++
          continue
        }
        if (dt === 'vrf-controller') vrfCount += c
        if (dt === 'camera') cameraCount += c
        for (let i = 0; i < c; i++) flatTypes.push(dt)
      }
      if (!flatTypes.length) continue

      const pCols = Math.min(5, Math.max(2, Math.ceil(Math.sqrt(flatTypes.length))))
      const pRows = Math.ceil(flatTypes.length / pCols)
      for (const [pIdx, dt] of flatTypes.entries()) {
        const cx = rx + (((pIdx % pCols) + 0.6) / (pCols + 0.2)) * cellW
        const cy = ry + 26 + ((Math.floor(pIdx / pCols) + 0.5) / (pRows + 0.2)) * (cellH - 36)
        const code = nextPointCode(dt, usedCodes)
        usedCodes.add(code)
        elements.push(...buildPointElements({ deviceType: dt, cx, cy, code }))
        addedPoints++
      }
    }

    await savePointMapAndRefresh(
      payload,
      ctx,
      projectId,
      project.pointMap,
      compactScene(elements, files, norm.appState),
    )
    return {
      result: {
        sheetName: sheet.name,
        addedAreas,
        addedPoints,
        totalPoints: ctx.project?.points.length ?? addedPoints,
        ...(ruleSkipped ? { skippedDrawingOnly: ruleSkipped, rule: DESIGN_RULE_TEXT } : {}),
      },
      summary: `已布置 ${addedAreas} 个房间、${addedPoints} 个点位${ruleSkipped ? `（按设计规范跳过 ${ruleSkipped} 项）` : ''}`,
      href: `/projects/${projectId}/point-map`,
      hrefLabel: '查看点位图',
    }
  },

  async plan_points_with_vision(args, ctx) {
    if (!ctx.projectId) return toolError('没有关联项目，请先新建或关联项目', '未关联项目')
    if (!ctx.visionModels?.length)
      return toolError('后台尚未启用视觉模型，无法看图规划点位', '未配置视觉模型')

    const loaded = await loadEditablePointMap(ctx)
    if (!loaded.ok) return loaded.response
    const { payload, project, projectId, norm, files } = loaded
    let { elements, analyzed } = loaded

    const sheetFilter = trimStr(args.sheetName, 80)
    const sheets = analyzed.sheets
      .filter((s) => s.fileId !== 'blank-sheet' && s.url)
      .filter((s) => !sheetFilter || s.name.includes(sheetFilter))
      .slice(0, 3)
    if (!sheets.length)
      return toolError('当前项目还没有上传户型图纸，请先上传户型图', '缺少户型图纸')

    const sheetMetaMap = new Map(
      sheets.map((sheet) => {
        const rawEl = elements.find((e) => e.id === sheet.elementId)
        const stdFileId = trimStr(rawEl?.customData?.standardizedFileId, 128) || null
        const stdFileUrl = stdFileId ? trimStr(files[stdFileId]?.dataURL, 2000) || null : null
        const backdrop = readSheetBackdropMeta(rawEl?.customData, {
          url: sheet.url,
          mediaId: trimStr(rawEl?.customData?.mediaId, 128) || null,
        })
        const standardizedImageUrl = backdrop.standardizedImageUrl ?? stdFileUrl
        return [
          sheet.id,
          {
            sheet,
            backdrop: { ...backdrop, standardizedImageUrl },
            standardized: isSheetBackdropStandardized({ standardizedImageUrl }, stdFileId),
          },
        ] as const
      }),
    )
    const allowOriginalFallback = args.allowOriginalFallback === true
    const unstandardizedSheets = sheets.filter((s) => !sheetMetaMap.get(s.id)?.standardized)
    const standardizedSheets = sheets.filter((s) => sheetMetaMap.get(s.id)?.standardized)
    if (
      !allowOriginalFallback &&
      unstandardizedSheets.length &&
      (sheetFilter || !standardizedSheets.length)
    ) {
      return unstandardizedBackdropResult(
        projectId,
        { sheetNames: unstandardizedSheets.map((s) => s.name) },
        '请先在点位图完成底图「规范复刻（2 积分）」后再使用视觉智能布点（若复刻不可用，可传 allowOriginalFallback: true 直接基于原图继续）',
      )
    }
    const targetSheets = allowOriginalFallback ? sheets : standardizedSheets

    const requested = Array.isArray(args.deviceTypes)
      ? args.deviceTypes.map((t) => resolveKnownDeviceType(t)).filter(Boolean)
      : []
    const allowed = new Set(
      (requested.length ? requested : VISION_DEFAULT_TYPES).filter(
        (t) => VISION_ALLOWED_TYPES.has(t) && !isDrawingOnlyType(t),
      ),
    )
    if (!allowed.size)
      return toolError(
        '插座仍仅支持照图识别，不能由 AI 凭空规划；请指定开关、灯具、AP、窗帘、传感器、摄像头等设备',
        '设备类型不可规划',
      )
    const roomFilter = Array.isArray(args.rooms)
      ? args.rooms.map((r) => trimStr(r, 40)).filter(Boolean)
      : []
    const requirements = trimStr(args.requirements, 500)

    if (args.replacePlanned !== false) {
      const sheetIds = new Set(targetSheets.map((s) => s.id))
      const plannedGroups = new Set<string>()
      for (const p of analyzed.points) {
        if (!p.sheetId || !sheetIds.has(p.sheetId)) continue
        // 按本次请求品类作用域替换：增量补开关/灯具时不误删其他品类的已有点位，且不删除手动/原图点位
        if (!allowed.has(p.deviceType)) continue
        const el = elements.find((e) => e.id === p.id)
        if (el?.customData?.aiPlanned === true && el.customData?.origin !== 'original_plan')
          for (const g of el.groupIds ?? []) plannedGroups.add(g)
      }
      if (plannedGroups.size) {
        elements = elements.filter((e) => !(e.groupIds ?? []).some((g) => plannedGroups.has(g)))
        analyzed = analyzeScene({ elements, files })
      }
    }

    const typeName = (t: string) => deviceTypeOf(t)?.name ?? t
    const usedCodes = new Set(analyzed.points.map((p) => p.code).filter(Boolean))
    const created: { deviceType: string; room: string; reason: string; sheet: string }[] = []
    const notes: string[] = allowOriginalFallback
      ? unstandardizedSheets.map(
          (s) => `「${s.name}」已跳过规范复刻，直接基于原图执行视觉智能布点（原图完整保留）`,
        )
      : unstandardizedSheets.map((s) => `「${s.name}」尚未完成底图规范复刻，已跳过 AI 视觉布点`)

    for (const sheet of targetSheets) {
      ctx.notify?.(`视觉模型正在看图规划「${sheet.name}」的智能设备点位…`)
      const metaEntry = sheetMetaMap.get(sheet.id)!
      const { standardizedImageUrl: standardizedUrl, standardizedMediaId } = metaEntry.backdrop
      const targetUrl = standardizedUrl || sheet.url!
      const standardizedFileId =
        standardizedUrl &&
        standardizedMediaId &&
        /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(standardizedMediaId)
          ? `sheet-${standardizedMediaId}`
          : sheet.fileId
      const source = ctx.mcp
        ? await resolveMcpSheet(
            { payload, user: ctx.user, projectId },
            { ...sheet, url: targetUrl, fileId: standardizedFileId },
          )
        : { url: targetUrl }
      const dataUrl = source
        ? await loadImageDataUrlForVision(
            { ...source, authorizedMedia: ctx.mcp, mediaAuthorization: ctx.mcpMediaAuthorization },
            2048,
          )
        : null
      if (!dataUrl) {
        notes.push(`「${sheet.name}」图纸读取失败，已跳过`)
        continue
      }
      const sheetAreas = analyzed.areas.filter((a) => a.sheetId === sheet.id)
      const round3 = (n: number) => Math.round(n * 1000) / 1000
      const areaList = sheetAreas.map((a) => ({
        name: a.name,
        type: a.areaType,
        rect: [
          round3((a.x - sheet.x) / sheet.width),
          round3((a.y - sheet.y) / sheet.height),
          round3(a.width / sheet.width),
          round3(a.height / sheet.height),
        ],
      }))
      const sheetPoints = analyzed.points.filter(
        (p) => p.sheetId === sheet.id && p.rx != null && p.ry != null,
      )
      const areaNameById = new Map(sheetAreas.map((a) => [a.id, a.name]))
      const pointList = sheetPoints.slice(0, 160).map((p) => ({
        type: p.deviceType,
        x: p.rx,
        y: p.ry,
        room: p.areaId ? (areaNameById.get(p.areaId) ?? null) : null,
      }))
      const res = await callVision({
        images: [dataUrl],
        system: VISION_PLAN_SYSTEM,
        prompt: buildVisionPlanPrompt({
          projectName: project.name,
          sheetName: sheet.name,
          areaList,
          pointList,
          allowed,
          roomFilter,
          requirements,
          isIncremental: requested.length > 0,
        }),
        models: ctx.visionModels,
        recordUsage: ctx.recordUsage,
        maxTokens: 4000,
        timeoutMs: 75_000,
      })
      if (!res) {
        notes.push(`「${sheet.name}」视觉模型暂时不可用，未规划`)
        continue
      }
      const parsed = extractJson<{
        placements?: Array<Record<string, unknown>>
        scaleEstimate?: unknown
        notes?: unknown
      }>(res.text)
      const parsedNote = trimStr(parsed?.notes, 120)
      if (parsedNote) notes.push(`「${sheet.name}」${parsedNote}`)

      // 自动标尺回填（仅未手动标定时生效，保证 2D 灯带米数与后续 3D 识图共用真实比例尺）
      let sheetMmPerUnit: number | null = null
      const sheetEl = elements.find((e) => e.id === sheet.elementId)
      const existingMm = sheetEl?.customData?.mmPerUnit
      if (typeof existingMm === 'number' && Number.isFinite(existingMm) && existingMm > 0) {
        sheetMmPerUnit = existingMm
      } else if (sheetEl && sheetEl.customData?.scaleSource !== 'manual') {
        const hintText = `${project.name ?? ''} ${sheet.name}`
        const rawScale = parseRawVisionScaleEstimate(parsed?.scaleEstimate)
        const autoScale = computeAutoSheetScale({
          sheetWidth: sheet.width,
          sheetHeight: sheet.height,
          estimatedWidthMm: rawScale.estimatedWidthMm,
          estimatedHeightMm: rawScale.estimatedHeightMm,
          estimatedAreaM2: rawScale.estimatedAreaM2,
          projectAreaM2: parseAreaM2Hint(hintText),
          planDimensions: parsePlanDimensionsHint(hintText),
          roomsCount: sheetAreas.length,
          rooms: sheetAreas.map((a) => ({
            name: a.name,
            areaType: a.areaType,
            bbox: [
              (a.x - sheet.x) / Math.max(1, sheet.width),
              (a.y - sheet.y) / Math.max(1, sheet.height),
              (a.x + a.width - sheet.x) / Math.max(1, sheet.width),
              (a.y + a.height - sheet.y) / Math.max(1, sheet.height),
            ],
          })),
          basis: rawScale.basis,
        })
        if (autoScale) {
          sheetMmPerUnit = autoScale.mmPerUnit
          sheetEl.customData = {
            ...(sheetEl.customData ?? {}),
            mmPerUnit: autoScale.mmPerUnit,
            scaleSource: 'auto',
          }
        }
      }

      const boardAreaObjs: AreaObj[] = sheetAreas.map((a) => ({
        id: a.id,
        kind: 'area',
        x: a.x,
        y: a.y,
        w: a.width,
        h: a.height,
        areaType: a.areaType,
        name: a.name,
        ...(a.poly && a.poly.length >= 3
          ? { poly: a.poly.map(([px, py]) => ({ x: px, y: py })) }
          : {}),
      }))

      const { accepted } = filterVisionPlacements({
        rawPlacements: parsed?.placements ?? [],
        allowed,
        roomFilter,
        existingPoints: sheetPoints.map((p) => ({
          type: p.deviceType,
          x: p.rx!,
          y: p.ry!,
          area: p.areaId,
        })),
        sheetAreas,
        sheetBox: sheet,
        resolveType: (raw) => resolveKnownDeviceType(raw),
        requirements,
      })
      for (const item of accepted) {
        const code = nextPointCode(item.deviceType, usedCodes)
        usedCodes.add(code)
        const rawCx = sheet.x + item.x * sheet.width
        const rawCy = sheet.y + item.y * sheet.height
        let cx = rawCx
        let cy = rawCy
        let stripPath: Array<{ x: number; y: number }> | undefined
        let stripAngle: number | undefined
        if (item.deviceType === 'light-strip') {
          stripPath = buildDefaultWallStripPath(
            { x: rawCx, y: rawCy },
            boardAreaObjs,
            sheetMmPerUnit,
          )
          const anchor = polylineAnchor(stripPath)
          cx = anchor.point.x
          cy = anchor.point.y
          stripAngle = anchor.angle
        }
        const [marker, label] = buildPointElements({
          deviceType: item.deviceType,
          cx,
          cy,
          code,
        })
        if (stripAngle !== undefined) marker.angle = stripAngle
        marker.customData = {
          ...(marker.customData ?? {}),
          aiPlanned: true,
          ...(stripPath && stripPath.length >= 2 ? { path: stripPath } : {}),
        }
        elements.push(marker, label)
        created.push({
          deviceType: item.deviceType,
          room: item.room,
          reason: item.reason,
          sheet: sheet.name,
        })
      }
    }

    if (created.length) {
      await savePointMapAndRefresh(
        payload,
        ctx,
        projectId,
        project.pointMap,
        compactScene(elements, files, norm.appState),
      )
    }
    const byType = new Map<string, number>()
    for (const c of created) byType.set(c.deviceType, (byType.get(c.deviceType) ?? 0) + 1)
    const typeText = [...byType].map(([t, n]) => `${typeName(t)}×${n}`).join('、')
    return {
      result: {
        created: created.length,
        byType: Object.fromEntries(byType),
        placements: created,
        notes,
        rulesApplied: VISION_RULES_APPLIED_TEXT,
      },
      summary: created.length
        ? `视觉布点完成：新增 ${created.length} 个点位（${typeText}）`
        : '视觉布点未新增点位（已有点位已满足或图纸无法判断）',
      href: `/projects/${projectId}/point-map`,
      hrefLabel: '查看点位图',
    }
  },
}
