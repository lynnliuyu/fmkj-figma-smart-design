import { getBrands } from '@/lib/cached-data'
import { getPayloadClient } from '@/lib/payload'
import { readableError } from '@/lib/project-guards'

import { saveDeliverables } from '@/lib/services/deliverables-service'
import { saveShareSettings } from '@/lib/services/share-settings-service'

import {
  normalizeArchiveSettings,
  normalizeCompanySettings,
  normalizeCreateProduct,
  normalizeUpdateProduct,
  type AdminFieldErrors,
} from './admin-ai'
import type { AiToolHandler } from './context'
import { toolError } from './tool-helpers'

const failure = (error: string, fieldErrors?: AdminFieldErrors) =>
  toolError(error, error, fieldErrors ? { fieldErrors } : undefined)

/* ------------------------------ 产品库 ------------------------------ */

/** 品牌只接受产品库已有的品牌（名称 / slug / ID），不会顺手新建品牌。 */
async function resolveBrandId(ref: string): Promise<string | null> {
  const brands = await getBrands()
  const needle = ref.trim().toLowerCase()
  return (
    brands.find((b) => b.id === ref)?.id ??
    brands.find((b) => b.name.trim().toLowerCase() === needle)?.id ??
    brands.find((b) => b.slug.trim().toLowerCase() === needle)?.id ??
    null
  )
}

/* ------------------------------ Handlers ------------------------------ */

const COMPANY_FIELD_LABELS: Record<string, string> = {
  name: '公司名称',
  slogan: '口号',
  phone: '电话',
  email: '邮箱',
  address: '地址',
  quoteNotes: '报价备注',
  contractTerms: '合同条款',
  printProductImages: '打印产品图开关',
}

export const adminToolHandlers: Record<string, AiToolHandler> = {
  async create_product(args, ctx) {
    // 新增/改价已放开给所有 active 成员（2026-11-13 owner 批准），
    // 真正的权限由 Products 集合 access + user + overrideAccess:false 裁决。
    const normalized = normalizeCreateProduct(args)
    if (!normalized.ok) return failure(normalized.error, normalized.fieldErrors)

    const brandId = await resolveBrandId(normalized.data.brandRef)
    if (!brandId)
      return failure(`未找到品牌「${normalized.data.brandRef}」，请先在后台品牌库创建该品牌`, {
        brand: '品牌不存在',
      })

    const payload = await getPayloadClient()
    const duplicate = await payload
      .find({
        collection: 'products',
        where: { sku: { equals: normalized.data.sku } },
        limit: 1,
        depth: 0,
        user: ctx.user,
        overrideAccess: false,
        select: { sku: true },
      })
      .catch(() => null)
    if (duplicate?.totalDocs)
      return failure(`型号 / SKU「${normalized.data.sku}」已存在`, { sku: 'SKU 已存在' })

    const { brandRef: _brandRef, ...product } = normalized.data
    try {
      const doc = await payload.create({
        collection: 'products',
        data: {
          ...product,
          brand: brandId,
          ...(product.image ? { image: product.image } : {}),
        } as never,
        user: ctx.user as never,
        overrideAccess: false,
        depth: 0,
      })
      ctx.mutated = true
      return {
        result: {
          productId: String(doc.id),
          name: doc.name,
          sku: doc.sku,
          price: doc.price,
          status: doc.status,
        },
        summary: `已新增产品「${doc.name}」（¥${doc.price}）`,
        href: '/products',
        hrefLabel: '打开产品库',
      }
    } catch (error) {
      console.error('[ai] create product failed', error)
      return failure(readableError(error, '新增产品失败：请确认账号已启用且有产品库写入权限'))
    }
  },

  async update_product(args, ctx) {
    // 与 create_product 相同：成员可改，权限交给集合 access 裁决。
    const normalized = normalizeUpdateProduct(args)
    if (!normalized.ok) return failure(normalized.error, normalized.fieldErrors)

    const payload = await getPayloadClient()
    let product: { id: string | number; name: string; sku: string; price: number } | null
    try {
      product = (await payload.findByID({
        collection: 'products',
        id: normalized.data.productId,
        depth: 0,
        user: ctx.user,
        overrideAccess: false,
        select: { name: true, sku: true, price: true },
      })) as typeof product
    } catch {
      product = null
    }
    if (!product) return failure('产品不存在或无权访问')

    const patch: Record<string, unknown> = { ...normalized.data.patch }
    if (normalized.data.brandRef) {
      const brandId = await resolveBrandId(normalized.data.brandRef)
      if (!brandId)
        return failure(`未找到品牌「${normalized.data.brandRef}」`, { brand: '品牌不存在' })
      patch.brand = brandId
    }

    try {
      const doc = await payload.update({
        collection: 'products',
        id: normalized.data.productId,
        data: patch as never,
        user: ctx.user as never,
        overrideAccess: false,
        depth: 0,
      })
      ctx.mutated = true
      const priceChanged = typeof patch.price === 'number' && patch.price !== product.price
      return {
        result: {
          productId: String(doc.id),
          name: doc.name,
          sku: doc.sku,
          oldPrice: product.price,
          price: doc.price,
          changed: Object.keys(patch),
        },
        summary: priceChanged
          ? `已把「${doc.name}」售价从 ¥${product.price} 调整为 ¥${doc.price}`
          : `已更新产品「${doc.name}」`,
        href: '/products',
        hrefLabel: '打开产品库',
      }
    } catch (error) {
      console.error('[ai] update product failed', error)
      return failure(readableError(error, '修改产品失败：请确认账号已启用且有产品库写入权限'))
    }
  },

  async update_project_archive_settings(args, ctx) {
    const normalized = normalizeArchiveSettings(args, ctx.projectId)
    if (!normalized.ok) return failure(normalized.error, normalized.fieldErrors)
    const { projectId, deliverables, share, changed } = normalized.data

    const errors: string[] = []
    let deliverablesSaved = false
    let shareSaved = false

    if (deliverables) {
      const result = await saveDeliverables(ctx.user, projectId, deliverables)
      if (result.ok) deliverablesSaved = true
      else errors.push(`交付资料：${result.error}`)
    }
    if (share) {
      try {
        const result = await saveShareSettings(ctx.user, projectId, share)
        if (result.ok) shareSaved = true
        else errors.push(`分享设置：${result.error}`)
      } catch (error) {
        console.error('[ai] share settings failed', error)
        errors.push('分享设置：保存失败，请稍后重试')
      }
    }

    if (deliverablesSaved || shareSaved) {
      ctx.mutated = true
    }
    if (errors.length) {
      return {
        result: {
          error: errors.join('；'),
          deliverablesSaved,
          shareSaved,
        },
        summary: deliverablesSaved || shareSaved ? '部分设置已保存' : '设置保存失败',
        href: `/projects/${projectId}/archive`,
        hrefLabel: '打开归档与交付',
      }
    }

    return {
      result: {
        projectId,
        deliverablesSaved,
        shareSaved,
        changed,
      },
      summary: `已保存${changed.join('、')}`,
      href: `/projects/${projectId}/archive`,
      hrefLabel: '打开归档与交付',
    }
  },

  async update_company_settings(args, ctx) {
    const normalized = normalizeCompanySettings(args)
    if (!normalized.ok) return failure(normalized.error, normalized.fieldErrors)

    const payload = await getPayloadClient()
    const current = await payload
      .findByID({
        collection: 'users',
        id: ctx.user.id,
        depth: 0,
        user: ctx.user,
        overrideAccess: false,
        select: { companyProfile: true } as never,
      })
      .catch(() => null)
    if (!current) return failure('账号不存在或登录已过期')

    const prev = ((current as unknown as { companyProfile?: Record<string, unknown> | null })
      .companyProfile ?? {}) as Record<string, unknown>
    const next = { ...prev, ...normalized.data }

    try {
      await payload.update({
        collection: 'users',
        id: ctx.user.id,
        data: { companyProfile: next } as never,
        user: ctx.user,
        overrideAccess: false,
        depth: 0,
      })
      ctx.mutated = true
      const changed = Object.keys(normalized.data)
      return {
        result: {
          changed,
          name: typeof next.name === 'string' ? next.name : null,
          printProductImages: next.printProductImages !== false,
        },
        summary: `已更新公司设置：${changed.map((k) => COMPANY_FIELD_LABELS[k] ?? k).join('、')}`,
        href: '/settings/company',
        hrefLabel: '打开公司设置',
      }
    } catch (error) {
      console.error('[ai] update company settings failed', error)
      return failure(readableError(error, '保存公司设置失败，请稍后重试'))
    }
  },
}
