/**
 * Issue #347：Products 集合京东敏感字段（jdSkuId / jdUrl / jdItemId / jdAffiliateUrl）
 * 字段级权限回归测试 —— 防止普通成员经 Payload REST / Local API 绕过前台剥离。
 */
import type { Field } from 'payload'
import { describe, expect, it } from 'vitest'

import { isAdminField } from '@/lib/access'
import { Products } from './Products'

function flattenNamedFields(fields: Field[]): Array<Field & { name: string }> {
  const out: Array<Field & { name: string }> = []
  for (const field of fields) {
    if ('fields' in field && Array.isArray(field.fields)) {
      out.push(...flattenNamedFields(field.fields))
    }
    if ('name' in field && typeof field.name === 'string') {
      out.push(field as Field & { name: string })
    }
  }
  return out
}

describe('Products 京东敏感字段字段级访问控制 (#347)', () => {
  const flatFields = flattenNamedFields(Products.fields)

  const adminArg = { req: { user: { collection: 'admins', id: 'a-1' } } } as never
  const memberArg = {
    req: { user: { collection: 'users', id: 'u-1', status: 'active' } },
  } as never
  const disabledMemberArg = {
    req: { user: { collection: 'users', id: 'u-2', status: 'disabled' } },
  } as never
  const anonArg = { req: { user: null } } as never

  it.each([
    'jdSkuId',
    'jdUrl',
    'jdItemId',
    'jdAffiliateUrl',
    'tbItemId',
    'tbUrl',
    'tbTpwd',
    'tbSyncedAt',
    'cost',
  ] as const)(
    '%s 必须配置 isAdminField 读写控制：管理员 true，普通成员/禁用账号/匿名 false',
    (fieldName) => {
      const field = flatFields.find((f) => f.name === fieldName)
      expect(field, `缺少字段 ${fieldName}`).toBeDefined()
      const access = field && 'access' in field ? field.access : undefined
      expect(access).toBeDefined()
      expect(access?.read).toBe(isAdminField)
      expect(access?.create).toBe(isAdminField)
      expect(access?.update).toBe(isAdminField)

      for (const op of ['read', 'create', 'update'] as const) {
        const fn = access![op]!
        expect(fn(adminArg)).toBe(true)
        expect(fn(memberArg)).toBe(false)
        expect(fn(disabledMemberArg)).toBe(false)
        expect(fn(anonArg)).toBe(false)
      }
    },
  )

  it('保留 marketPrice 不加 isAdminField 限制（供集成商报价/产品参考价展示）', () => {
    for (const fieldName of ['marketPrice'] as const) {
      const field = flatFields.find((f) => f.name === fieldName)
      expect(field, `缺少字段 ${fieldName}`).toBeDefined()
      const access = field && 'access' in field ? field.access : undefined
      expect(access?.read).toBeUndefined()
      expect(access?.create).toBeUndefined()
      expect(access?.update).toBeUndefined()
    }
  })
})
