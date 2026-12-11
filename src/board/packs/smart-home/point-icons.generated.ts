/** 由 scripts/build-point-icons.mjs 生成，已按紧凑元组表编码（运行时导出对象与原表完全等价）。 */

export const POINT_ICON_VERSION = 5

const ICON_ROWS: readonly (readonly [string, number, number])[] = [
  ['switch-4', 1, 1],
  ['switch-3', 1, 1],
  ['switch-2', 1, 0.9952],
  ['switch-1', 1, 1],
  ['spotlight', 0.8389, 1],
  ['track-light', 1, 0.0419],
  ['downlight', 1, 0.9588],
  ['ceiling-light', 1, 1],
  ['pendant-light', 1, 0.9942],
  ['wall-light', 1, 0.5243],
  ['panel-light', 1, 0.6737],
  ['light-strip', 1, 0.349],
  ['other-light', 1, 0.0465],
  ['motion-sensor', 1, 1],
  ['smoke-sensor', 1, 1],
  ['water-sensor', 1, 1],
  ['temp-sensor', 1, 1],
  ['smart-lock', 0.3888, 1],
  ['doorbell', 1, 0.9948],
  ['camera', 1, 1],
  ['curtain-track', 0.9948, 1],
  ['speaker', 1, 0.9948],
  ['touch-panel', 1, 0.7262],
  ['gateway', 1, 1],
  ['ac-router', 1, 0.75],
  ['ap-node', 1, 1],
  ['network-panel', 1, 1],
  ['ceiling-ap', 1, 1],
]

/** 主体比例（长边 = 1），四周留白与画板符号相同 */
export const POINT_ICON_GEOM: Record<string, { gw: number; gh: number }> = Object.fromEntries(
  ICON_ROWS.map(([k, gw, gh]) => [k, { gw, gh }]),
)
