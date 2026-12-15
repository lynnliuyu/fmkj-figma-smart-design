import { describe, expect, it } from 'vitest'

import { extractJson } from './vision-json'

describe('extractJson（含 Issue #691 安全尾部截断 JSON 闭合修复）', () => {
  it('正常解析完整 JSON、Markdown 代码块、尾随逗号及正文后附带花括号说明', () => {
    expect(extractJson('{"walls":[{"id":"W1"}],"count":1}')).toEqual({
      walls: [{ id: 'W1' }],
      count: 1,
    })
    expect(extractJson('```json\n{"a":1,"b":[2,3,],}\n```')).toEqual({ a: 1, b: [2, 3] })
    expect(extractJson('{"ok":true}\n注：坐标系为 {x, y} 毫米')).toEqual({ ok: true })
    expect(extractJson('{}')).toEqual({})
  })

  it('安全修复未闭合 Markdown 代码块 + 嵌套数组/对象尾部截断（绝不伪造数据）', () => {
    const truncatedMidString =
      '```json\n{"walls":[{"id":"W1","start":[0,0],"end":[8000,0]}],"rooms":[{"id":"R1","name":"客'
    expect(extractJson(truncatedMidString)).toEqual({
      walls: [{ id: 'W1', start: [0, 0], end: [8000, 0] }],
      rooms: [{ id: 'R1' }],
    })

    const truncatedMidKey = '{"walls":[{"id":"W1"},{"id":"W2"}],"roo'
    expect(extractJson(truncatedMidKey)).toEqual({
      walls: [{ id: 'W1' }, { id: 'W2' }],
    })

    const truncatedAfterCompleteKey = '{"walls":[{"id":"W1"}],"rooms"'
    expect(extractJson(truncatedAfterCompleteKey)).toEqual({
      walls: [{ id: 'W1' }],
    })

    const truncatedAfterColon = '{"walls":[{"id":"W1"}],"openings":'
    expect(extractJson(truncatedAfterColon)).toEqual({
      walls: [{ id: 'W1' }],
    })

    const truncatedEmptyArrayElement = '{"walls":[{"id":"W1"},{"id":'
    expect(extractJson(truncatedEmptyArrayElement)).toEqual({
      walls: [{ id: 'W1' }],
    })

    const truncatedArrayBracketsOnly =
      '{"walls":[{"id":"W1","start":[0,0],"end":[8000,0]}],"nums":[1,2'
    expect(extractJson(truncatedArrayBracketsOnly)).toEqual({
      walls: [{ id: 'W1', start: [0, 0], end: [8000, 0] }],
      nums: [1, 2],
    })
  })

  it('正确处理转义引号、连续反斜杠、末尾孤立反斜杠及残缺字面量/数字', () => {
    // 含转义引号的未闭合字符串：只剔除残缺字段 b，完整保留 a 中的转义引号
    expect(extractJson('{"a":"say \\"hi\\"","b":"cut \\"quote')).toEqual({
      a: 'say "hi"',
    })
    // 字符串末尾正好截断在转义反斜杠上
    expect(extractJson('{"a":"ok","b":"trail\\')).toEqual({ a: 'ok' })
    // 偶数反斜杠后引号正常闭合，后续残缺字段安全剔除
    expect(extractJson('{"a":"dir\\\\","b":"unclosed')).toEqual({ a: 'dir\\' })
    // 残缺关键字与残缺小数/科学计数法
    expect(extractJson('{"a":1,"flag":tru')).toEqual({ a: 1 })
    expect(extractJson('{"a":1,"vals":[10,20,fals')).toEqual({ a: 1, vals: [10, 20] })
    expect(extractJson('{"a":1,"scale":12.')).toEqual({ a: 1 })
    expect(extractJson('{"a":1,"scale":-1e+')).toEqual({ a: 1 })
  })

  it('对无有效对象前缀、括号错配或纯残缺噪声返回 null（绝不伪造空对象）', () => {
    expect(extractJson(null)).toBeNull()
    expect(extractJson(undefined)).toBeNull()
    expect(extractJson('')).toBeNull()
    expect(extractJson('hello world without json')).toBeNull()
    expect(extractJson('{not valid json at all')).toBeNull()
    expect(extractJson('{"only_broken_key":')).toBeNull()
    expect(extractJson('{"only_unclosed_str":"abc')).toBeNull()
    expect(extractJson('{"a":[1,2}}')).toBeNull()
  })
})
