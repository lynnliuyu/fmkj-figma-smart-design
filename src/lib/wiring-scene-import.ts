import type {
  TrunkWaypoint,
  Vec2,
  WallSide,
  WiringBackdropRect,
  WiringNode,
  WiringProjectImportSheet,
  WiringScene,
} from './wiring-planner'

/**
 * 按底图真实像素宽高动态计算 SVG 画布尺寸（长边锚定 longEdge，严禁硬性钳制导致比例失真留白）。
 */
export function computeBackdropCanvasSize(
  imageWidth: number,
  imageHeight: number,
  longEdge = 1080,
): { width: number; height: number } {
  const safeW = Number.isFinite(imageWidth) && imageWidth > 0 ? imageWidth : 1200
  const safeH = Number.isFinite(imageHeight) && imageHeight > 0 ? imageHeight : 900
  if (safeW >= safeH) {
    return {
      width: longEdge,
      height: Math.max(120, Math.round((longEdge * safeH) / safeW)),
    }
  }
  return {
    width: Math.max(120, Math.round((longEdge * safeW) / safeH)),
    height: longEdge,
  }
}

/**
 * 计算底图按真实宽高比等比内接在画布内的精确矩形（与 SVG xMidYMid meet 几何完全一致），
 * 确保任意宽高比下 `<image>` 渲染区域与点位坐标系 1:1 锁死，误差 < 0.05px。
 */
export function computeImageFitRect(
  canvasWidth: number,
  canvasHeight: number,
  imageWidth: number,
  imageHeight: number,
): WiringBackdropRect {
  if (!(imageWidth > 0 && imageHeight > 0) || !(canvasWidth > 0 && canvasHeight > 0)) {
    return { x: 0, y: 0, width: canvasWidth, height: canvasHeight }
  }
  const scale = Math.min(canvasWidth / imageWidth, canvasHeight / imageHeight)
  const width = Math.round(imageWidth * scale * 100) / 100
  const height = Math.round(imageHeight * scale * 100) / 100
  return {
    x: Math.round(((canvasWidth - width) / 2) * 100) / 100,
    y: Math.round(((canvasHeight - height) / 2) * 100) / 100,
    width,
    height,
  }
}

/** 将归一化底图坐标 (rx, ry) ∈ [0, 1]² 精确映射到 imageRect 内的 SVG 坐标 */
export function mapNormalizedPointToBackdrop(
  rx: number,
  ry: number,
  imageRect: WiringBackdropRect,
): Vec2 {
  const clampedRx = Math.max(0, Math.min(1, rx))
  const clampedRy = Math.max(0, Math.min(1, ry))
  return [
    Math.round((imageRect.x + clampedRx * imageRect.width) * 100) / 100,
    Math.round((imageRect.y + clampedRy * imageRect.height) * 100) / 100,
  ]
}

/** 将 Eevee 设备类型自动归类为水电强电红盒或弱电蓝盒 */
const WEAK_DEVICE_TYPES = new Set([
  'ap-node',
  'ceiling-ap',
  'ac-router',
  'network-panel',
  'gateway',
  'camera',
  'doorbell',
  'touch-panel',
  'speaker',
  'contact-sensor',
  'motion-sensor',
  'smoke-sensor',
  'water-sensor',
  'temp-sensor',
])

export function classifyEeveeDeviceToWiringSystem(deviceType: string): 'strong' | 'weak' {
  return WEAK_DEVICE_TYPES.has(deviceType) ? 'weak' : 'strong'
}

/** 顶面/室内居中设备类型（导入时中心点精准压在原 CAD 符号上，不做贴墙半圆偏移） */
const CEILING_DEVICE_TYPES = new Set([
  'downlight',
  'spotlight',
  'panel-light',
  'ceiling-light',
  'track-light',
  'pendant-light',
  'light-strip',
  'other-light',
  'ceiling-ap',
  'smoke-sensor',
  'motion-sensor',
  'temp-sensor',
  'speaker',
  'water-sensor',
])

/** 根据点位设备类型与在其房间包络框内的相对位置，自动推断顶面居中或贴墙半圆底盒朝向 */
function inferWallSide(
  rx: number,
  ry: number,
  area: { rx0: number; ry0: number; rx1: number; ry1: number } | undefined,
  deviceType?: string,
): WallSide {
  if (deviceType && CEILING_DEVICE_TYPES.has(deviceType)) return 'center'
  const box = area ?? { rx0: 0.05, ry0: 0.05, rx1: 0.95, ry1: 0.95 }
  const dTop = Math.abs(ry - box.ry0)
  const dBottom = Math.abs(box.ry1 - ry)
  const dLeft = Math.abs(rx - box.rx0)
  const dRight = Math.abs(box.rx1 - rx)
  const min = Math.min(dTop, dBottom, dLeft, dRight)
  if (min === dTop) return 'top'
  if (min === dBottom) return 'bottom'
  if (min === dLeft) return 'left'
  return 'right'
}

/**
 * 将 Eevee 既有项目的图纸与点位一键转换为水电布线图场景（纯只读映射，不写库）：
 * - 按图纸真实宽高比动态构建画布与 imageRect，所有导入点位严格 1:1 映射到原底图像素（误差 < 0.05px）；
 * - 灯具 / 开关 / 插座 / 空调 / 窗帘 → 强电红盒（按房间独立计数每 3 点编为一条串接回路，不跨房污染）；
 * - AP / 网关 / 摄像头 / 中控屏 / 传感器 → 弱电蓝盒（独立星型回弱电箱）；
 * - 自动将强弱电箱置于玄关（若无玄关则放在底图右下角入户位）并生成走廊主干脊柱。
 */
export function buildSceneFromEeveeProject(sheet: WiringProjectImportSheet): WiringScene {
  const srcW = sheet.width > 0 ? sheet.width : 1200
  const srcH = sheet.height > 0 ? sheet.height : 800
  const { width: canvasW, height: canvasH } = computeBackdropCanvasSize(srcW, srcH)
  const imageRect = computeImageFitRect(canvasW, canvasH, srcW, srcH)
  // 若图纸已标定 mmPerUnit（基于 sheet.width），换算到 imageRect.width 比例尺；否则默认 11.5 mm/px
  const mmPerPx =
    sheet.mmPerUnit && sheet.mmPerUnit > 0 && srcW > 0
      ? Math.round(((sheet.mmPerUnit * srcW) / imageRect.width) * 100) / 100
      : 11.5

  const areaById = new Map(sheet.areas.map((a) => [a.id, a]))
  const entrance = sheet.areas.find(
    (a) => a.areaType === 'entrance' || /玄关|入户|门厅/.test(a.name),
  )
  const [panelX, panelY] = entrance
    ? mapNormalizedPointToBackdrop(
        (entrance.rx0 + entrance.rx1) / 2,
        Math.min(0.92, Math.max(0.12, entrance.ry1 - 0.03)),
        imageRect,
      )
    : mapNormalizedPointToBackdrop(0.88, 0.86, imageRect)

  const [centerX, trunkMidY] = mapNormalizedPointToBackdrop(0.5, 0.56, imageRect)
  const [, trunkTopY] = mapNormalizedPointToBackdrop(0.5, 0.28, imageRect)
  const trunk: TrunkWaypoint[] = [
    {
      id: 'trunk-1',
      label: '玄关汇流',
      x: Math.round(panelX * 0.65 + centerX * 0.35),
      y: Math.round(panelY * 0.82 + imageRect.y + imageRect.height * 0.1),
    },
    { id: 'trunk-2', label: '走廊中段', x: Math.round(centerX), y: Math.round(trunkMidY) },
    { id: 'trunk-3', label: '走廊深处', x: Math.round(centerX), y: Math.round(trunkTopY) },
  ]

  // 每个房间独立计数强电分桶，避免跨房分桶错位
  const strongCountByRoom = new Map<string, number>()
  const nodes: WiringNode[] = sheet.points.slice(0, 120).map((p) => {
    const system = classifyEeveeDeviceToWiringSystem(p.deviceType)
    const area = p.areaId ? areaById.get(p.areaId) : undefined
    const room = p.roomName || area?.name || '公共区域'
    const [x, y] = mapNormalizedPointToBackdrop(p.rx, p.ry, imageRect)
    const side = inferWallSide(p.rx, p.ry, area, p.deviceType)
    let circuitGroup: string | undefined
    if (system === 'strong') {
      const roomIdx = strongCountByRoom.get(room) ?? 0
      strongCountByRoom.set(room, roomIdx + 1)
      circuitGroup = `${room}-strong-${Math.floor(roomIdx / 3)}`
    }
    return {
      id: `proj-${p.id}`,
      system,
      kind: p.deviceType,
      label: p.code ? `${room} · ${p.code}` : `${room}点位`,
      room,
      x,
      y,
      side,
      ...(circuitGroup ? { circuitGroup } : {}),
    }
  })

  return {
    title: `${sheet.projectName} · ${sheet.sheetName}`,
    width: canvasW,
    height: canvasH,
    imageRect,
    mmPerPx,
    floorplanKind: 'project',
    backgroundUrl: sheet.url,
    backgroundOpacity: 0.92,
    panels: [
      {
        id: 'panel-strong',
        system: 'strong',
        label: '强电箱',
        x: Math.round(panelX),
        y: Math.round(panelY),
        side: 'right',
      },
      {
        id: 'panel-weak',
        system: 'weak',
        label: '弱电箱',
        x: Math.round(panelX),
        y: Math.max(Math.round(imageRect.y + 40), Math.round(panelY - 48)),
        side: 'right',
      },
    ],
    trunk,
    nodes,
  }
}

/** 基于用户本地上传的户型底图创建干净可编辑水电画布（严格锁定底图真实宽高比，零留白偏移） */
export function buildSceneFromUploadedImage(opts: {
  name: string
  dataUrl: string
  imageWidth: number
  imageHeight: number
  referenceWidthMeters?: number
}): WiringScene {
  const srcW = opts.imageWidth > 0 ? opts.imageWidth : 1200
  const srcH = opts.imageHeight > 0 ? opts.imageHeight : 900
  const { width: canvasW, height: canvasH } = computeBackdropCanvasSize(srcW, srcH)
  const imageRect = computeImageFitRect(canvasW, canvasH, srcW, srcH)
  const widthMeters = Math.max(4, Math.min(40, opts.referenceWidthMeters ?? 11.5))
  const mmPerPx = Math.round(((widthMeters * 1000) / imageRect.width) * 100) / 100

  const [strongPanelX, strongPanelY] = mapNormalizedPointToBackdrop(0.86, 0.84, imageRect)
  const [weakPanelX, weakPanelY] = mapNormalizedPointToBackdrop(0.86, 0.77, imageRect)
  const [t1x, t1y] = mapNormalizedPointToBackdrop(0.72, 0.72, imageRect)
  const [t2x, t2y] = mapNormalizedPointToBackdrop(0.52, 0.52, imageRect)
  const [t3x, t3y] = mapNormalizedPointToBackdrop(0.5, 0.25, imageRect)
  const [s1x, s1y] = mapNormalizedPointToBackdrop(0.24, 0.24, imageRect)
  const [w1x, w1y] = mapNormalizedPointToBackdrop(0.36, 0.76, imageRect)

  return {
    title: opts.name.replace(/\.[^.]+$/, '') || '自定义户型水电布线图',
    width: canvasW,
    height: canvasH,
    imageRect,
    mmPerPx,
    floorplanKind: 'upload',
    backgroundUrl: opts.dataUrl,
    backgroundOpacity: 0.92,
    panels: [
      {
        id: 'panel-strong',
        system: 'strong',
        label: '强电箱',
        x: Math.round(strongPanelX),
        y: Math.round(strongPanelY),
        side: 'right',
      },
      {
        id: 'panel-weak',
        system: 'weak',
        label: '弱电箱',
        x: Math.round(weakPanelX),
        y: Math.round(weakPanelY),
        side: 'right',
      },
    ],
    trunk: [
      { id: 'trunk-1', label: '玄关汇流', x: Math.round(t1x), y: Math.round(t1y) },
      { id: 'trunk-2', label: '走廊中段', x: Math.round(t2x), y: Math.round(t2y) },
      { id: 'trunk-3', label: '走廊远端', x: Math.round(t3x), y: Math.round(t3y) },
    ],
    nodes: [
      {
        id: 'u-s1',
        system: 'strong',
        kind: 'socket',
        label: '主卧强电点',
        room: '主卧',
        x: s1x,
        y: s1y,
        side: 'top',
      },
      {
        id: 'u-w1',
        system: 'weak',
        kind: 'network',
        label: '客厅弱电网口',
        room: '客厅',
        x: w1x,
        y: w1y,
        side: 'bottom',
      },
    ],
  }
}
