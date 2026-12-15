import type { PayloadRequest } from 'payload'

import {
  DEFAULT_CONTRACT_TERMS,
  DEFAULT_DURATION_DAYS,
  DEFAULT_PAYMENTS,
  DEFAULT_WARRANTY_MONTHS,
} from '@/lib/contracts'
import { relId } from '@/lib/access'
import { BUILTIN_DEMO_SHEETS } from '@/lib/builtin-demo-sheets'
import { DEVICE_TYPE_ORDER, deviceTypeLabel } from '@/lib/device-types'
import { getPayloadClient } from '@/lib/payload'
import {
  buildAreaElements,
  buildPointElements,
  buildSheetElements,
  compactScene,
  markerFile,
  type SceneEl,
  type SceneFile,
} from '@/lib/point-scene'
import { inPointScope } from '@/lib/point-scopes'
import { SHEET, sheetOrigin } from '@/lib/sheet-spec'
import type { Product, Project, Quote } from '@/payload-types'

const DEMO_TEMPLATE_NAME = '【示例】湖山赋别墅全屋智能'
const TOTAL_DEMO_POINTS = BUILTIN_DEMO_SHEETS.reduce((sum, s) => sum + s.points.length, 0)
const SYS_OPTS = { overrideAccess: true, depth: 0 } as const

const DEMO_PROJECT_DEFAULTS = {
  name: DEMO_TEMPLATE_NAME,
  customerName: '林先生',
  customerPhone: '13800008888',
  community: '湖山赋',
  address: 'A区 12栋（三层联排别墅）',
  platform: '米家',
  budget: 55000,
} as const

const resolveDemoMeta = (t: Project) => ({
  customerName: t.customerName ?? DEMO_PROJECT_DEFAULTS.customerName,
  customerPhone: t.customerPhone ?? DEMO_PROJECT_DEFAULTS.customerPhone,
  community: t.community ?? DEMO_PROJECT_DEFAULTS.community,
  address: t.address ?? DEMO_PROJECT_DEFAULTS.address,
  platform: t.platform ?? DEMO_PROJECT_DEFAULTS.platform,
  budget: t.budget ?? DEMO_PROJECT_DEFAULTS.budget,
})

/**
 * 构造内置的「湖山赋别墅全屋智能」点位图场景（含 1F/2F/3F 三张标准图纸、房间分区与点位），
 * 当自托管数据库尚未创建 `isDemoTemplate: true` 的母版项目时自动初始化。
 */
export function buildBuiltinDemoScene(defaultProducts: Record<string, string> = {}) {
  const elements: SceneEl[] = []
  const files: Record<string, SceneFile> = {}

  BUILTIN_DEMO_SHEETS.forEach((sheet, idx) => {
    const fileId = `sheet-file-${sheet.id}`
    files[fileId] = { id: fileId, dataURL: sheet.url, mimeType: 'image/png' }
    elements.push(
      ...buildSheetElements({ index: idx, name: sheet.name, fileId, sheetId: sheet.id }),
    )

    const origin = sheetOrigin(idx)
    for (const a of sheet.areas) {
      const polygon = a.poly?.map(
        ([px, py]) =>
          [Math.round((px - a.x0) * SHEET.width), Math.round((py - a.y0) * SHEET.height)] as [
            number,
            number,
          ],
      )
      elements.push(
        ...buildAreaElements({
          name: a.name,
          x: origin.x + Math.round(a.x0 * SHEET.width),
          y: origin.y + Math.round(a.y0 * SHEET.height),
          width: Math.max(20, Math.round((a.x1 - a.x0) * SHEET.width)),
          height: Math.max(20, Math.round((a.y1 - a.y0) * SHEET.height)),
          polygon,
        }),
      )
    }

    for (const p of sheet.points) {
      files[`mk2-${p.type}`] = markerFile(p.type)
      elements.push(
        ...buildPointElements({
          deviceType: p.type,
          cx: origin.x + Math.round(p.rx * SHEET.width),
          cy: origin.y + Math.round(p.ry * SHEET.height),
          code: p.code,
          productId: defaultProducts[p.type] ?? null,
        }),
      )
    }
  })

  return compactScene(elements, files)
}

function isLegacyBlankDemoScene(pointMap: unknown): boolean {
  if (!pointMap || typeof pointMap !== 'object') return true
  const raw = JSON.stringify(pointMap)
  return raw.includes('blank-sheet.svg') || raw.includes('sh-demo-1f')
}

/**
 * 确保数据库中存在一份 `isDemoTemplate: true` 的「【示例】湖山赋别墅全屋智能」母版项目及其 2 份示例报价单。
 * 若自托管环境首次运行尚未创建母版，或旧母版使用的是 blank-sheet.svg 占位图，则自动初始化/升级为真实三层户型图与 137 个点位。
 */
export async function ensureDemoTemplateProject(): Promise<Project | null> {
  const payload = await getPayloadClient()
  const byFlag = await payload
    .find({
      collection: 'projects',
      where: { isDemoTemplate: { equals: true } },
      limit: 1,
      ...SYS_OPTS,
    })
    .catch(() => null)
  const existingTemplate = byFlag?.docs?.[0] as Project | undefined
  if (
    existingTemplate &&
    !isLegacyBlankDemoScene(existingTemplate.pointMap) &&
    (existingTemplate.pointCount ?? 0) >= 100
  ) {
    return existingTemplate
  }

  if (!existingTemplate) {
    const byOwnerless = await payload
      .find({ collection: 'projects', where: { owner: { exists: false } }, limit: 1, ...SYS_OPTS })
      .catch(() => null)
    const ownerless = byOwnerless?.docs?.[0]
    if (ownerless && !isLegacyBlankDemoScene(ownerless.pointMap)) {
      const updated = await payload
        .update({
          collection: 'projects',
          id: ownerless.id,
          data: {
            isDemoTemplate: true,
            name: DEMO_TEMPLATE_NAME,
            community: DEMO_PROJECT_DEFAULTS.community,
          } as never,
          ...SYS_OPTS,
        })
        .catch(() => ownerless)
      return updated as Project
    }
  }

  // 数据库中没有任何母版项目时，根据当前产品库自动初始化母版项目与两份示例报价单
  const productsRes = await payload
    .find({
      collection: 'products',
      where: { status: { equals: 'active' } },
      limit: 500,
      ...SYS_OPTS,
    })
    .catch(() => null)
  const byType = new Map<string, Product>()
  for (const prod of (productsRes?.docs ?? []) as Product[]) {
    if (!prod.deviceType) continue
    const prefersMijia = Array.isArray(prod.platforms) && prod.platforms.includes('米家')
    if (!byType.has(prod.deviceType) || prefersMijia) byType.set(prod.deviceType, prod)
  }

  const defaultProducts = Object.fromEntries(
    [...byType.entries()].map(([dtype, prod]) => [dtype, String(prod.id)]),
  )
  const pointMap = buildBuiltinDemoScene(defaultProducts)

  if (existingTemplate) {
    const upgraded = await payload
      .update({
        collection: 'projects',
        id: existingTemplate.id,
        data: {
          name: DEMO_TEMPLATE_NAME,
          community: DEMO_PROJECT_DEFAULTS.community,
          pointMap,
          pointCount: TOTAL_DEMO_POINTS,
          defaultProducts,
        } as never,
        ...SYS_OPTS,
      })
      .catch(() => existingTemplate)
    return upgraded as Project
  }

  const template = (await payload.create({
    collection: 'projects',
    data: {
      ...DEMO_PROJECT_DEFAULTS,
      status: 'active',
      owner: null,
      isDemoTemplate: true,
      notes:
        '系统内置的全屋智能演示项目（含点位图、智能选型、报价单与合同），你可以自由修改点位、导出打印或直接删除。',
      pointMap,
      pointCount: TOTAL_DEMO_POINTS,
      defaultProducts,
    } as never,
    ...SYS_OPTS,
  })) as Project

  // 按点位统计各设备类型数量，生成「含灯具」和「不含灯具」两份母版报价单
  const counts = new Map<string, number>()
  for (const sh of BUILTIN_DEMO_SHEETS) {
    for (const pt of sh.points) counts.set(pt.type, (counts.get(pt.type) ?? 0) + 1)
  }
  const buildItems = (scope: 'all' | 'no-light') =>
    DEVICE_TYPE_ORDER.filter((t) => counts.has(t) && inPointScope(t, scope)).map((dtype) => {
      const prod = byType.get(dtype)
      return {
        product: prod ? String(prod.id) : null,
        deviceType: dtype,
        image: prod ? relId(prod.image) || null : null,
        // 兜底名称必须走中文映射：直接把内部枚举名（switch-2）拼进产品名，
        // 会在首页方案演示、合同附件里把「智能switch-2设备」暴露给客户。
        name: prod?.name ?? deviceTypeLabel(dtype),
        shortName: prod?.shortName ?? null,
        // 型号同理：DEMO-SWITCH-2 这种内部编号会直接印在客户合同附件上。
        // 没有真实产品时留空，让渲染层决定怎么显示（而不是编一个假型号）。
        sku: prod?.sku ?? '',
        unit: prod?.unit ?? '个',
        price: typeof prod?.price === 'number' ? prod.price : 199,
        quantity: counts.get(dtype) ?? 1,
      }
    })

  const demoQuotes = [
    {
      title: '湖山赋 全屋智能整装报价（含灯具）',
      status: 'accepted',
      items: buildItems('all'),
      fees: [{ name: '安装调试费', amount: 1800 }],
      notes: '含全屋智能开关、调光灯具、电动窗帘、传感器及全屋 Wi-Fi 7 组网。',
    },
    {
      title: '湖山赋 全屋智能报价（不含灯具）',
      status: 'draft',
      items: buildItems('no-light'),
      fees: [],
      notes: '不含照明灯具，仅含智能控制、传感、窗帘与全屋网络。',
    },
  ]
  for (const q of demoQuotes) {
    await payload
      .create({
        collection: 'quotes',
        data: { ...q, project: String(template.id), discount: 0 } as never,
        ...SYS_OPTS,
      })
      .catch(() => null)
  }

  return template
}

function coerceRelId(val: unknown, sampleId: string | number): string | number | null {
  const raw = relId(val)
  if (!raw) return null
  if (typeof sampleId === 'number') {
    const n = Number(raw)
    return Number.isFinite(n) ? n : null
  }
  return raw
}

/**
 * 为新注册/新建的成员账号自动发放一份独立的示例项目副本（含三层点位图、默认选型与示例报价单）。
 * 副本的 owner 为该新用户自己，用户可以自由编辑点位、改报价、打印导出或直接删除，互不影响。
 */
export async function cloneDemoProjectForUser(
  userId: string | number,
  req?: PayloadRequest,
): Promise<string | null> {
  if (userId === null || userId === undefined || String(userId).trim() === '') return null

  try {
    const payload = await getPayloadClient()
    // 母版项目的读取与初始化在独立连接中完成，避免与当前用户创建事务产生锁冲突
    const template = await ensureDemoTemplateProject()
    if (!template) return null

    const ownerId = coerceRelId(userId, template.id) ?? userId
    // 若在 Users.afterChange 钩子中调用，复用当前事务（清空 user 以免触发普通成员权限拦截），
    // 这样未提交的新用户记录在同一事务内对外键检查可见，不会报 projects_owner_id_users_id_fk。
    const txReq = req?.transactionID
      ? ({ ...req, user: null } as unknown as PayloadRequest)
      : undefined
    const txOpts = { ...SYS_OPTS, req: txReq }

    // 避免同一用户重复发放示例项目
    const existing = await payload.count({
      collection: 'projects',
      where: { and: [{ owner: { equals: ownerId } }, { name: { equals: template.name } }] },
      req: txReq,
      overrideAccess: true,
    })
    if (existing.totalDocs > 0) return null

    // 母版报价单也用独立连接预先读取
    const templateQuotes = await payload
      .find({
        collection: 'quotes',
        where: { project: { equals: template.id } },
        sort: 'createdAt',
        limit: 5,
        ...SYS_OPTS,
      })
      .catch(() => null)

    const meta = resolveDemoMeta(template)
    const createdProject = await payload.create({
      collection: 'projects',
      data: {
        name: template.name,
        ...meta,
        status: 'active',
        owner: ownerId,
        isDemoTemplate: false,
        notes:
          template.notes ??
          '系统为你准备的全屋智能示例项目（含一层/二层/三层点位图、智能选型与示例报价单），你可以自由修改点位、导出打印或直接删除。',
        pointMap: template.pointMap ?? null,
        defaultProducts: template.defaultProducts ?? null,
      } as never,
      ...txOpts,
    })

    const newProjectId = createdProject.id

    for (const q of (templateQuotes?.docs ?? []) as Quote[]) {
      const clonedQuote = await payload
        .create({
          collection: 'quotes',
          data: {
            title: q.title,
            project: newProjectId,
            status: q.status ?? 'draft',
            items: (q.items ?? []).map((item) => ({
              product: coerceRelId(item.product, template.id),
              deviceType: item.deviceType ?? null,
              image: coerceRelId(item.image, template.id),
              name: item.name,
              shortName: item.shortName ?? null,
              sku: item.sku ?? null,
              unit: item.unit ?? '个',
              price: item.price,
              quantity: item.quantity,
            })),
            fees: (q.fees ?? []).map(({ name, amount }) => ({ name, amount })),
            discount: q.discount ?? 0,
            notes: q.notes ?? null,
          } as never,
          ...txOpts,
        })
        .catch((err) => {
          console.error('[demo-project] clone quote failed', err)
          return null
        })
      if (clonedQuote && q.status === 'accepted') {
        await payload
          .create({
            collection: 'contracts',
            data: {
              project: newProjectId,
              quote: clonedQuote.id,
              status: 'draft',
              amount: q.total ?? 51820,
              customerName: meta.customerName,
              customerPhone: meta.customerPhone,
              address: [meta.community, meta.address].filter(Boolean).join(' '),
              durationDays: DEFAULT_DURATION_DAYS,
              warrantyMonths: DEFAULT_WARRANTY_MONTHS,
              payments: DEFAULT_PAYMENTS.map(({ name, percent }) => ({
                name,
                percent,
                received: false,
              })),
              terms: DEFAULT_CONTRACT_TERMS,
            } as never,
            ...txOpts,
          })
          .catch(() => null)
      }
    }

    return String(newProjectId)
  } catch (err) {
    console.error('[demo-project] cloneDemoProjectForUser failed', err)
    return null
  }
}
