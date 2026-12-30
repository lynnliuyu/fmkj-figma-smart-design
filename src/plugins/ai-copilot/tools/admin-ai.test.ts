import { describe, expect, it, vi } from 'vitest'

/**
 * 这些用例只覆盖纯函数与「进库之前」的权限/危险操作拦截，不连接数据库。
 * @/lib/payload 在 vitest 下无法解析 @payload-config，统一 mock 掉。
 */
const mocks = vi.hoisted(() => ({ getPayloadClient: vi.fn() }))
vi.mock('@/lib/payload', () => ({ getPayloadClient: mocks.getPayloadClient }))

import { coreAiSpec } from '../core-ai'
import {
  normalizeArchiveSettings,
  normalizeCompanySettings,
  normalizeCreateProduct,
  normalizeUpdateProduct,
  toBoolean,
  toNumber,
  type AdminToolSpec,
} from './admin-ai'
import { adminToolHandlers } from './admin-handlers'
import { adminToolSpecs } from './admin-ai'
import type { ToolContext } from './context'

const spec = (name: string) =>
  adminToolSpecs.find((s) => s.name === name) as AdminToolSpec | undefined

const memberCtx = {
  user: { id: 'u1', collection: 'users' },
  projectId: null,
  project: null,
} as unknown as ToolContext

const fail = (result: unknown) => result as { result: { error?: string; fieldErrors?: unknown } }

describe('adminToolSpecs', () => {
  it('导出 4 个日常管理工具（已清退 B2B 售后工具），名称唯一且都有 handler', () => {
    const names = adminToolSpecs.map((s) => s.name)
    expect(names.sort()).toEqual(
      [
        'create_product',
        'update_product',
        'update_project_archive_settings',
        'update_company_settings',
      ].sort(),
    )
    expect(new Set(names).size).toBe(names.length)
    expect(Object.keys(adminToolHandlers).sort()).toEqual(names.sort())
  })

  it('声明的权限都在核心 AI 插件的权限白名单内', () => {
    const allowed = new Set(coreAiSpec.permissions)
    for (const tool of adminToolSpecs) {
      for (const permission of tool.permissions) {
        expect(allowed.has(permission), `${tool.name} 缺少权限声明 ${permission}`).toBe(true)
      }
    }
  })

  it('已清退的危险/旧 B2B 工具不再注册，留存工具带有正确守卫元数据', () => {
    for (const name of [
      'delete_project',
      'delete_quote',
      'delete_contract',
      'list_after_sales',
      'save_after_sales_record',
      'delete_after_sales_record',
    ]) {
      expect(spec(name)).toBeUndefined()
      expect(adminToolHandlers[name]).toBeUndefined()
    }
    expect(spec('update_project_archive_settings')).toMatchObject({
      mutates: true,
      scope: 'project',
      allowArchived: true,
    })
  })

  it('工具描述包含触发场景，模型能据此直接调用', () => {
    expect(spec('update_product')?.description).toContain('涨到 399')
    expect(spec('update_project_archive_settings')?.description).toContain('分享链接')
  })
})

describe('参数归一化', () => {
  it('toNumber / toBoolean 接受模型常见的字符串写法', () => {
    expect(toNumber('399')).toBe(399)
    expect(toNumber('')).toBeNull()
    expect(toNumber('abc')).toBeNull()
    expect(toBoolean('false')).toBe(false)
    expect(toBoolean('on')).toBe(true)
    expect(toBoolean('maybe')).toBeNull()
  })

  it('新增产品：白名单字段 + 默认值 + 数字字符串转数字', () => {
    const r = normalizeCreateProduct({
      name: '  智能面板  ',
      sku: ' AQ-K1 ',
      deviceType: 'switch-3',
      brand: 'Aqara',
      price: '399',
      cost: '200',
      platforms: ['米家', 'Apple Home', '米家'],
      tags: ['新品'],
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data).toMatchObject({
      name: '智能面板',
      sku: 'AQ-K1',
      deviceType: 'switch-3',
      brandRef: 'Aqara',
      price: 399,
      unit: '个',
      status: 'active',
      platforms: ['米家', 'Apple Home'],
      tags: ['新品'],
    })
    expect(r.data).not.toHaveProperty('cost')
  })

  it('新增产品：缺字段 / 非法设备类型 / 负价格 / 非法平台都要结构化报错', () => {
    const r = normalizeCreateProduct({ price: -1, deviceType: 'not-a-type', platforms: ['Zigbee'] })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.fieldErrors).toMatchObject({
      name: expect.any(String),
      sku: expect.any(String),
      deviceType: expect.any(String),
      brand: expect.any(String),
      price: expect.any(String),
      platforms: expect.any(String),
    })
  })

  it('修改产品：改价必须显式传 price，只改名称不会带价格', () => {
    const named = normalizeUpdateProduct({ productId: 'p1', name: '新名字' })
    expect(named.ok).toBe(true)
    if (!named.ok) return
    expect(named.data.patch).toEqual({ name: '新名字' })
    expect(named.data.patch).not.toHaveProperty('price')

    const priced = normalizeUpdateProduct({ productId: 'p1', price: '399' })
    expect(priced.ok).toBe(true)
    if (!priced.ok) return
    expect(priced.data.patch.price).toBe(399)
  })

  it('成员输入能通过产品新增与改价的归一化', () => {
    // 2026-11-13 owner 批准：产品库新增/改价放开给所有成员。
    // handler 不再做 isCmsAdminUser 前置拒绝，成员输入直接进入归一化。
    const created = normalizeCreateProduct({
      name: '面板',
      sku: 'X1',
      deviceType: 'switch-3',
      brand: 'Aqara',
      price: 399,
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect(created.data).toMatchObject({ name: '面板', sku: 'X1', price: 399 })

    const updated = normalizeUpdateProduct({ productId: 'p1', price: 399 })
    expect(updated.ok).toBe(true)
    if (!updated.ok) return
    expect(updated.data.productId).toBe('p1')
    expect(updated.data.patch).toEqual({ price: 399 })
  })

  it('修改产品：空补丁 / 负价格 / 非法状态要报错', () => {
    expect(normalizeUpdateProduct({ productId: 'p1' }).ok).toBe(false)
    const negative = normalizeUpdateProduct({ productId: 'p1', price: -5 })
    expect(negative.ok).toBe(false)
    if (!negative.ok) expect(negative.fieldErrors?.price).toBeTruthy()
    const badStatus = normalizeUpdateProduct({ productId: 'p1', status: 'deleted' })
    expect(badStatus.ok).toBe(false)
    if (!badStatus.ok) expect(badStatus.fieldErrors?.status).toBeTruthy()
  })

  it('公司设置：只接受展示类安全字段，敏感项直接拒绝', () => {
    const ok = normalizeCompanySettings({
      name: ' 新公司 ',
      slogan: ' 口号 ',
      printProductImages: 'false',
      quoteNotes: '',
    })
    expect(ok.ok).toBe(true)
    if (!ok.ok) return
    expect(ok.data).toEqual({
      name: '新公司',
      slogan: '口号',
      quoteNotes: null,
      printProductImages: false,
    })

    const sensitive = normalizeCompanySettings({ name: '公司', disabledPlugins: ['after-sales'] })
    expect(sensitive.ok).toBe(false)
    if (!sensitive.ok) {
      expect(sensitive.error).toContain('disabledPlugins')
      expect(sensitive.error).toContain('不支持')
    }

    expect(normalizeCompanySettings({ contractTerms: '条款' }).ok).toBe(true)
    expect(normalizeCompanySettings({}).ok).toBe(false)
    expect(normalizeCompanySettings({ name: '  ' }).ok).toBe(false)
    expect(normalizeCompanySettings({ name: '公司', printProductImages: 'maybe' }).ok).toBe(false)
    expect(normalizeCompanySettings({ name: '公司', logo: 'media-1' }).ok).toBe(false)
  })

  it('交付物与分享设置：生成两个 service 的 patch 并保持三态密码语义', () => {
    const r = normalizeArchiveSettings(
      {
        finalQuoteId: 'q1',
        proposalTemplate: 'qixu',
        shareEnabled: 'false',
        shareRole: 'edit',
        shareExpiresAt: '2026-12-31',
        sharePassword: '1234',
      },
      'p1',
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.projectId).toBe('p1')
    expect(r.data.deliverables).toEqual({ finalQuote: 'q1', proposalTemplate: 'qixu' })
    expect(r.data.share).toMatchObject({
      enabled: false,
      role: 'edit',
      password: '1234',
    })
    expect(r.data.share?.expiresAt).toMatch(/^2026-12-31T/)

    const cleared = normalizeArchiveSettings({ projectId: 'p1', sharePassword: '' })
    expect(cleared.ok).toBe(true)
    if (cleared.ok) expect(cleared.data.share?.password).toBeNull()

    const neverExpires = normalizeArchiveSettings({ projectId: 'p1', shareExpiresAt: null })
    expect(neverExpires.ok).toBe(true)
    if (neverExpires.ok) expect(neverExpires.data.share?.expiresAt).toBeNull()
  })

  it('交付物与分享设置：空参数 / 非法角色 / 非法日期 / 短密码 / 未知项都报错', () => {
    expect(normalizeArchiveSettings({}, null).ok).toBe(false)
    expect(normalizeArchiveSettings({ projectId: 'p1' }).ok).toBe(false)
    expect(normalizeArchiveSettings({ projectId: 'p1', shareRole: 'owner' }).ok).toBe(false)
    expect(normalizeArchiveSettings({ projectId: 'p1', shareExpiresAt: 'not-a-date' }).ok).toBe(
      false,
    )
    expect(normalizeArchiveSettings({ projectId: 'p1', sharePassword: '123' }).ok).toBe(false)
    expect(normalizeArchiveSettings({ projectId: 'p1', logo: 'm1' }).ok).toBe(false)
  })
})

describe('危险操作与权限拦截', () => {
  it('公司设置的敏感字段在进库前被拒绝', async () => {
    mocks.getPayloadClient.mockClear()
    const res = await adminToolHandlers.update_company_settings(
      { disabledPlugins: ['after-sales'] },
      memberCtx,
    )
    expect(fail(res).result.error).toContain('不支持')
    expect(mocks.getPayloadClient).not.toHaveBeenCalled()
  })

  it('缺少必要参数时返回结构化错误而不是静默吞掉', async () => {
    const res = await adminToolHandlers.update_project_archive_settings({}, memberCtx)
    const output = fail(res).result
    expect(typeof output.error).toBe('string')
    expect(output.error).not.toBe('')
    expect(mocks.getPayloadClient).not.toHaveBeenCalled()
  })
})
