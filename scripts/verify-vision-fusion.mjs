/** Run with Node 24: node scripts/verify-vision-fusion.mjs. */
import assert from 'node:assert/strict'
import { register } from 'node:module'

// 源码里的相对导入不带扩展名（交给 Next/TS 解析）；这里补一个最小解析钩子，让 Node 直接加载 .ts 源文件。
register(
  'data:text/javascript,' +
    encodeURIComponent(`export async function resolve(specifier, context, next) {
  try { return await next(specifier, context) } catch (error) {
    if (/^\\.{1,2}\\//.test(specifier) && !/\\.[cm]?[jt]sx?$/.test(specifier)) return next(specifier + '.ts', context)
    throw error
  }
}`),
)
const { normalizeVisionAnalysis } = await import('../src/lib/cad-point-fusion.ts')

const result = normalizeVisionAnalysis({
  brief: ' 客厅照明布置图 ',
  points: [
    { type: 'downlight', x: 0.51234, y: '0.34123' },
    { type: 'switch-2', x: -0.01, y: 1.01 },
    { type: 'unknown-symbol', x: 0.5, y: 0.5 },
    { type: 'downlight', x: null, y: 0.5 },
  ],
  areas: [
    { name: '客厅', rect: [0.1, 0.2, 0.6, 0.5] },
    { name: '越界', rect: [0.5, 0.2, 0.8, 0.5] },
  ],
})
assert.equal(normalizeVisionAnalysis(null), null)
assert.equal(result.brief, '客厅照明布置图')
assert.deepEqual(result.points, [
  { type: 'downlight', x: 0.51234, y: 0.34123 },
  { type: 'switch-2', x: 0, y: 1 },
])
assert.deepEqual(result.areas, [{ name: '客厅', type: 'living', rect: [0.1, 0.2, 0.6, 0.5] }])
console.log('PASS normalizeVisionAnalysis')
