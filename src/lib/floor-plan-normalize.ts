import { detectPlanBounds, fitIntoSheet, type Pixels } from './floor-plan-crop'
import { adaptiveSheetDimensions, SHEET } from './sheet-spec'

/**
 * 服务端户型图标准化（与点位图编辑器里的裁切算法一致）：
 * 自动收紧外围空白 → 按裁切后长宽比自适应匹配标准画幅（长边锚定 2400px / 1200 场景单位，
 * 3:2 附近横图保持 2400×1600，竖长户型自动匹配竖幅画布消除左右死白边）。
 */
export async function normalizeFloorPlan(
  input: Buffer,
  opts: { crop?: boolean; padding?: number } = {},
) {
  const sharp = (await import('sharp')).default
  const meta = await sharp(input, { failOn: 'none' }).metadata()
  if (
    !meta.format ||
    !['png', 'jpeg', 'jpg', 'webp', 'gif', 'heif', 'tiff'].includes(meta.format)
  ) {
    throw new Error('UNSUPPORTED_IMAGE')
  }
  const { data, info } = await sharp(input, { failOn: 'none' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const source: Pixels = { data, width: info.width, height: info.height, channels: info.channels }
  const crop =
    opts.crop === false
      ? { x: 0, y: 0, width: info.width, height: info.height }
      : detectPlanBounds(source)
  const dims = adaptiveSheetDimensions(crop.width, crop.height)
  const { target } = fitIntoSheet(
    crop,
    dims.pixelWidth,
    dims.pixelHeight,
    opts.padding ?? SHEET.padding,
  )

  const plan = await sharp(data, {
    raw: { width: info.width, height: info.height, channels: info.channels },
  })
    .extract({ left: crop.x, top: crop.y, width: crop.width, height: crop.height })
    .resize(target.width, target.height, { fit: 'fill' })
    .png()
    .toBuffer()
  const png = await sharp({
    create: {
      width: dims.pixelWidth,
      height: dims.pixelHeight,
      channels: 3,
      background: '#ffffff',
    },
  })
    .composite([{ input: plan, left: target.x, top: target.y }])
    .png({ compressionLevel: 9 })
    .toBuffer()
  return {
    png,
    crop,
    cropped: opts.crop !== false && (crop.width < info.width || crop.height < info.height),
    pixelWidth: dims.pixelWidth,
    pixelHeight: dims.pixelHeight,
    sceneWidth: dims.sceneWidth,
    sceneHeight: dims.sceneHeight,
    contentBox: {
      x: target.x / dims.pixelWidth,
      y: target.y / dims.pixelHeight,
      width: target.width / dims.pixelWidth,
      height: target.height / dims.pixelHeight,
    },
  }
}
