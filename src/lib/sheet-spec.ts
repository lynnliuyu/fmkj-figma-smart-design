/**
 * 标准图纸规范（点位图、方案、AI 识别共用）。
 *
 * 1. 户型图先裁紧外围空白，保留墙体、尺寸和标注。
 * 2. 历史老项目保持 3:2（2400 × 1600 px / 1200 × 800 场景单位）100% 兼容。
 * 3. 新建 / 上传 / 规范复刻按裁切后户型长宽比自适应画幅：
 *    - 长边锚定 1200 场景单位 / 2400px 存储分辨率（保证 2× 打印清晰度）；
 *    - 接近传统 3:2 的横版户型（aspect ∈ [1.30, 1.58]）沿用标准 1200 × 800；
 *    - 竖长 / 方正 / 宽幅户型按 clamp(aspect, 0.60, 1.65) 匹配画幅（如竖向大平层 856 × 1200），
 *      彻底告别竖图硬塞 3:2 横框留巨幅左右死白边。
 * 4. AI 识别、导入点位时，坐标统一使用相对所在图纸的比例（0–1）。
 */
export const SHEET = {
  /** 经典 3:2 存储像素尺寸（2 倍清晰度，向后兼容老项目） */
  pixelWidth: 2400,
  pixelHeight: 1600,
  /** 经典 3:2 点位图场景尺寸 */
  width: 1200,
  height: 800,
  /** 自适应画幅长边锚点（场景单位 / 存储像素） */
  longScene: 1200,
  longPixel: 2400,
  /** 自适应画幅长宽比边界（宽 / 高） */
  minAspect: 0.6,
  maxAspect: 1.65,
  /** 多张图纸横向排列的间距 */
  gap: 240,
  /** 图纸标题在图纸上方的位置和字号 */
  titleOffset: 44,
  titleSize: 28,
  /** 裁切后放进标准图纸时四周的留白（短边比例） */
  padding: 0.035,
  /** 底图在画布上的不透明度：线条变浅灰，彩色点位更醒目 */
  opacity: 60,
  /** 上传文件大小上限 */
  maxUploadBytes: 12 * 1024 * 1024,
} as const

export type SheetOrientation = 'landscape' | 'portrait'

export type AdaptiveSheetDimensions = {
  sceneWidth: number
  sceneHeight: number
  pixelWidth: number
  pixelHeight: number
  aspect: number
  orientation: SheetOrientation
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

/**
 * 根据裁切后户型真实宽高自动匹配最优图纸画幅：
 * - 常规 3:2 横版户型（1.30 ~ 1.58）直接采用经典 1200 × 800（2400 × 1600 px）；
 * - 竖长/方正/超宽户型按 clamp(aspect, 0.60, 1.65) 锚定长边 1200 场景单位 / 2400px。
 */
export function adaptiveSheetDimensions(
  contentWidth: number,
  contentHeight: number,
): AdaptiveSheetDimensions {
  const safeW = Number.isFinite(contentWidth) && contentWidth > 0 ? contentWidth : SHEET.width
  const safeH = Number.isFinite(contentHeight) && contentHeight > 0 ? contentHeight : SHEET.height
  const rawAspect = safeW / safeH

  if (rawAspect >= 1.3 && rawAspect <= 1.58) {
    return {
      sceneWidth: SHEET.width,
      sceneHeight: SHEET.height,
      pixelWidth: SHEET.pixelWidth,
      pixelHeight: SHEET.pixelHeight,
      aspect: SHEET.width / SHEET.height,
      orientation: 'landscape',
    }
  }

  const clamped = Math.max(SHEET.minAspect, Math.min(SHEET.maxAspect, rawAspect))
  let sceneWidth: number
  let sceneHeight: number
  if (clamped >= 1) {
    sceneWidth = SHEET.longScene
    sceneHeight = even(SHEET.longScene / clamped)
  } else {
    sceneHeight = SHEET.longScene
    sceneWidth = even(SHEET.longScene * clamped)
  }

  return {
    sceneWidth,
    sceneHeight,
    pixelWidth: sceneWidth * 2,
    pixelHeight: sceneHeight * 2,
    aspect: sceneWidth / sceneHeight,
    orientation: sceneHeight > sceneWidth ? 'portrait' : 'landscape',
  }
}

/** 根据已上传图片的真实像素宽高反推点位图场景宽高（长边锚定 1200 场景单位）。 */
export function sceneDimensionsFromPixels(
  pixelWidth: number | null | undefined,
  pixelHeight: number | null | undefined,
): { w: number; h: number } {
  if (
    typeof pixelWidth !== 'number' ||
    typeof pixelHeight !== 'number' ||
    !(pixelWidth > 0) ||
    !(pixelHeight > 0)
  ) {
    return { w: SHEET.width, h: SHEET.height }
  }
  const dims = adaptiveSheetDimensions(pixelWidth, pixelHeight)
  return { w: dims.sceneWidth, h: dims.sceneHeight }
}

/** 校验上传的标准图纸像素比例是否落在合法自适应画幅区间（含 ±0.04 容差）。 */
export function isValidSheetAspect(
  width: number | null | undefined,
  height: number | null | undefined,
): boolean {
  if (typeof width !== 'number' || typeof height !== 'number' || !(width > 0) || !(height > 0)) {
    return false
  }
  if (Math.min(width, height) < 320 || Math.max(width, height) > 4096) return false
  const ratio = width / height
  return ratio >= SHEET.minAspect - 0.04 && ratio <= SHEET.maxAspect + 0.04
}

/** 第 index 张图纸在场景中的左上角 */
export const sheetOrigin = (index: number) => ({ x: index * (SHEET.width + SHEET.gap), y: 0 })

/** 点位标记规范：相对 1200 宽的图纸，图标直径 24、代号字号 9，打印和屏幕都清楚又不遮挡图纸。 */
export const MARKER = {
  size: 24,
  labelSize: 9,
  labelGap: 1,
} as const
