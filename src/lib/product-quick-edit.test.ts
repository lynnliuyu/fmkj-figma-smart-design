import { describe, expect, it } from 'vitest'

import {
  canQuickEditProduct,
  validateQuickEdit,
  type QuickEditValidation,
} from './product-quick-edit'

const expectOk = (result: QuickEditValidation) => {
  if (!result.ok) throw new Error(`预期通过，实际失败：${result.error}`)
  return result
}

describe('validateQuickEdit · 字段 allowlist', () => {
  it('接受抽屉暴露的 4 个字段', () => {
    const { data } = expectOk(
      validateQuickEdit({
        id: 'p1',
        shortName: ' 易来 T2 开关 ',
        price: '199.5',
        platforms: ['米家', 'Apple Home', '米家'],
        description: '  双键智能开关  ',
      }),
    )
    expect(data).toEqual({
      shortName: '易来 T2 开关',
      price: 199.5,
      platforms: ['米家', 'Apple Home'],
      description: '双键智能开关',
    })
  })

  it('拒绝未在 allowlist 里的字段（含成本、状态、分类、库存与仅管理员可改的 jd* / tb* 字段）', () => {
    for (const key of [
      'cost',
      'status',
      'category',
      'stock',
      'sku',
      'name',
      'jdPriceSyncedAt',
      'jdSkuId',
      'jdUrl',
      'tbItemId',
      'tbUrl',
      'tbTpwd',
      'tbSyncedAt',
    ]) {
      const result = validateQuickEdit({ id: 'p1', price: 100, [key]: 1 })
      expect(result.ok, key).toBe(false)
      if (!result.ok) {
        expect(result.error).toContain('不能通过产品库快捷编辑修改：')
        expect(result.error).toContain(key)
      }
    }
  })

  it('缺少 ID / 非对象全部拒绝', () => {
    expect(validateQuickEdit(null).ok).toBe(false)
    expect(validateQuickEdit([] as never).ok).toBe(false)
    expect(validateQuickEdit({ price: 1 }).ok).toBe(false)
  })

  it('没有任何改动时拒绝，避免空提交刷缓存', () => {
    const result = validateQuickEdit({ id: 'p1' })
    expect(result.ok).toBe(false)
  })
})

describe('validateQuickEdit · 取值校验', () => {
  it('售价：0 合法，负数 / NaN / 超大 / 留空拒绝', () => {
    expect(expectOk(validateQuickEdit({ id: 'p1', price: 0 })).data.price).toBe(0)
    expect(expectOk(validateQuickEdit({ id: 'p1', price: 199.456 })).data.price).toBe(199.46)
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY, 20_000_000, null, '']) {
      expect(validateQuickEdit({ id: 'p1', price: bad }).ok, String(bad)).toBe(false)
    }
  })

  it('短名最多 24 字，空字符串表示清空', () => {
    expect(expectOk(validateQuickEdit({ id: 'p1', shortName: '   ' })).data.shortName).toBeNull()
    expect(validateQuickEdit({ id: 'p1', shortName: 'x'.repeat(25) }).ok).toBe(false)
    expect(
      expectOk(validateQuickEdit({ id: 'p1', shortName: 'x'.repeat(24) })).data.shortName,
    ).toBe('x'.repeat(24))
  })

  it('适用生态只接受字典里的 7 个值', () => {
    expect(validateQuickEdit({ id: 'p1', platforms: ['鸿蒙'] }).ok).toBe(false)
    expect(validateQuickEdit({ id: 'p1', platforms: '米家' as never }).ok).toBe(false)
    expect(expectOk(validateQuickEdit({ id: 'p1', platforms: [] })).data.platforms).toEqual([])
  })

  it('产品说明最多 2000 字', () => {
    expect(validateQuickEdit({ id: 'p1', description: 'x'.repeat(2001) }).ok).toBe(false)
    expect(expectOk(validateQuickEdit({ id: 'p1', description: '' })).data.description).toBeNull()
  })

  it('单独传入 jdSkuId / jdUrl 或 tb* 字段也直接拒绝，绝不静默丢弃并假成功 (#347 / #388)', () => {
    for (const payload of [
      { id: 'p1', jdSkuId: '100012345678' },
      { id: 'p1', jdUrl: 'https://item.jd.com/100012345678.html' },
      { id: 'p1', jdSkuId: '', jdUrl: '' },
      { id: 'p1', tbItemId: '765432109876' },
      { id: 'p1', tbUrl: 'https://item.taobao.com/item.htm?id=765432109876' },
      { id: 'p1', tbTpwd: '￥DemoTpwd￥' },
      { id: 'p1', tbSyncedAt: '2026-12-09T00:00:00.000Z' },
    ]) {
      const result = validateQuickEdit(payload)
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error).toContain('不能通过产品库快捷编辑修改：')
      }
    }
  })
})

describe('canQuickEditProduct', () => {
  it('启用中的成员可以改', () => {
    expect(canQuickEditProduct({ collection: 'users', status: 'active' })).toBe(true)
  })

  it('后台 CMS 管理员可以改', () => {
    expect(canQuickEditProduct({ collection: 'admins' })).toBe(true)
  })

  it('停用成员 / 未登录 / 其他来源一律拒绝', () => {
    expect(canQuickEditProduct({ collection: 'users', status: 'inactive' })).toBe(false)
    expect(canQuickEditProduct(null)).toBe(false)
    expect(canQuickEditProduct(undefined)).toBe(false)
    expect(canQuickEditProduct({ collection: 'mp-users', status: 'active' })).toBe(false)
    expect(canQuickEditProduct({ status: 'active' })).toBe(false)
  })
})
