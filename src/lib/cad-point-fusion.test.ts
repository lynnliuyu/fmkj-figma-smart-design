import { expect, it } from 'vitest'

import { buildVisionDetection, normalizeVisionAnalysis } from './cad-point-fusion'

it('保留模型坐标并裁剪边界，过滤未知类型和无效位置与房间', () => {
  const result = normalizeVisionAnalysis({
    brief: ' 客厅照明图 ',
    points: [
      { type: 'downlight', x: 0.51234, y: '0.34123' },
      { type: 'switch-2', x: -0.01, y: 1.01 },
      { type: 'unknown', x: 0.3, y: 0.4 },
      { type: 'downlight', x: false, y: 0.4 },
      { type: 'downlight', x: null, y: 0.4 },
    ],
    areas: [
      { name: '客厅', rect: [0.1, 0.2, 0.6, 0.5] },
      { name: '越界', rect: [0.5, 0.2, 0.8, 0.5] },
      { name: '缺坐标', rect: [null, 0.2, 0.6, 0.5] },
    ],
  })
  expect(result?.brief).toBe('客厅照明图')
  expect(result?.points).toEqual([
    { type: 'downlight', x: 0.51234, y: 0.34123 },
    { type: 'switch-2', x: 0, y: 1 },
  ])
  expect(result?.areas).toEqual([{ name: '客厅', type: 'living', rect: [0.1, 0.2, 0.6, 0.5] }])
})

it('只去掉相距小于 0.006 的同类点与插座，按范围匹配房间名', () => {
  const analysis = normalizeVisionAnalysis({
    points: [
      { type: 'downlight', x: 0.5003, y: 0.3405, room: '客厅' },
      { type: 'downlight', x: 0.5059, y: 0.3405 },
      { type: 'downlight', x: 0.5064, y: 0.3405 },
      { type: 'spotlight', x: 0.5003, y: 0.3405 },
      { type: 'socket-usb', x: 0.3, y: 0.5 },
    ],
    areas: [{ name: '餐厅', rect: [0.1, 0.2, 0.6, 0.5] }],
    socketCount: 1,
  })!
  const result = buildVisionDetection(analysis, 'Neon')
  expect(result.points).toEqual([
    { type: 'downlight', x: 0.5003, y: 0.3405, room: '餐厅' },
    { type: 'downlight', x: 0.5064, y: 0.3405, room: '餐厅' },
    { type: 'spotlight', x: 0.5003, y: 0.3405, room: '餐厅' },
  ])
  expect(result.summary.confirmText).toContain('Neon 识别到 3 个点位')
  expect(result.summary.confirmText).toContain('另有插座约 1 个，仅统计数量')
})
