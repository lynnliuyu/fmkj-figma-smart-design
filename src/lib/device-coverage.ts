/** 设备缺省范围（室内无遮挡估算），允许按现场条件修改。 */
const SPECS: Record<string, { radiusM: number; angleDeg?: number; color: string }> = {
  'ceiling-ap': { radiusM: 8, color: '#0891b2' },
  'ap-node': { radiusM: 6, color: '#0891b2' },
  'ac-router': { radiusM: 6, color: '#0e7490' },
  gateway: { radiusM: 10, color: '#7c3aed' },
  'motion-sensor': { radiusM: 5, angleDeg: 120, color: '#b45309' },
  camera: { radiusM: 8, angleDeg: 90, color: '#2563eb' },
}

export const COVERAGE_RADIUS = { min: 0.1, max: 100, step: 0.1 }
export const COVERAGE_ANGLE = { min: 10, max: 350, step: 1 }

export function coverageSpec(deviceType: unknown) {
  return typeof deviceType === 'string' && Object.hasOwn(SPECS, deviceType)
    ? SPECS[deviceType]
    : undefined
}

export function readCoverageNumber(value: unknown, { min, max }: { min: number; max: number }) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : undefined
}

/** 场景存储与跨端编辑共用同一份可选字段白名单。 */
export function coverageOverrides(data: Record<string, unknown>) {
  const spec = coverageSpec(data.deviceType)
  return {
    coverageRadiusM: spec ? readCoverageNumber(data.coverageRadiusM, COVERAGE_RADIUS) : undefined,
    coverageAngleDeg: spec?.angleDeg
      ? readCoverageNumber(data.coverageAngleDeg, COVERAGE_ANGLE)
      : undefined,
  }
}
