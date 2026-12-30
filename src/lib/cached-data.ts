import { buildHomeHubData } from '@/app/(frontend)/home/_lib/build-home-hub-data'
import { relId } from '@/lib/access'
import { APP_NAME } from '@/lib/brand'
import { CACHE_TAGS, companyUserTag } from '@/lib/cache-tags'
import { categoryOfType, deviceTypeOf } from '@/lib/device-types'
import { countEcosystemProducts } from '@/lib/ecosystems-catalog'
import { pickOwnerCatalogUnitPrice } from '@/lib/express-plan'
import { memoize } from '@/lib/memo-cache'
import type { PlannerCatalogItem } from '@/lib/owner-planner'
import { getPayloadClient } from '@/lib/payload'
import { deriveHasJdLink } from '@/lib/product-jd'
import { deriveHasTaobao, deriveHasTaobaoUrl, TB_CATALOG_SELECT_FIELDS } from '@/lib/product-tb'
import type { Brand, Category, Media, Product, User } from '@/payload-types'
import type { AiModelConfig } from '@/plugins/ai-copilot/templates'

/**
 * 很少变动的共享数据，缓存在服务端进程内，写入时由集合 hook 立即清除。
 * 这里使用 overrideAccess 读取完整数据：调用方页面已在工作区布局中校验员工登录，
 * 只在登录后的页面和接口里使用。
 */

/** 兜底过期时间：写入时由集合 hook 即时 invalidateTag；绕过 hook 的修改最多 10 分钟后刷新。 */
export const CATALOG_CACHE_TTL_MS = 600_000
const TTL = CATALOG_CACHE_TTL_MS

/** 兼容云端存储与自托管本地存储：当 m.url 未直接填充时，按 filename 拼接标准文件访问路径 */
export function resolveMediaUrl(m: Partial<Media> | null | undefined): string | null {
  if (!m || typeof m !== 'object') return null
  if (typeof m.url === 'string' && m.url) return m.url
  if (typeof m.filename === 'string' && m.filename)
    return `/api/media/file/${encodeURIComponent(m.filename)}`
  return null
}

export type CatalogProduct = {
  id: string
  name: string
  /** 报价列表用的可选短名；为空时列表回退显示 name */
  shortName?: string | null
  sku: string
  price: number
  /** 参考价（电商到手价），留空表示未核对；「缺参考价」筛选就看它 */
  marketPrice?: number | null
  priceCheckedAt?: string | null
  unit: string
  stock: number | null
  description: string | null
  platforms: string[]
  status: string
  deviceType: string | null
  jdPriceSyncedAt?: string | null
  /** 是否配置了有效京东跳转目标（派生布尔标记，成员侧绝不下发 jdSkuId / jdUrl，统一走 /go/p/[id]） */
  hasJdLink?: boolean
  /** 是否配置了有效淘口令（派生布尔标记，对外绝不下发 tbItemId / tbUrl / tbTpwd / tbSyncedAt） */
  hasTaobao?: boolean
  /** 是否配置了有效淘宝同域跳转链接（派生布尔标记，统一走 /go/tb/[id] 安全跳转） */
  hasTaobaoUrl?: boolean
  tags: string[]
  updatedAt: string
  brand: { id: string; name: string; slug: string; logo: string | null } | null
  category: { id: string; name: string; slug: string } | null
  image: { id: string; url: string; alt: string } | null
  /** 预计算的小写检索串与大类 slug，避免列表筛选时重复拼接与转换 */
  searchText?: string
  categorySlug?: string | null
}

type ResolvedCatalogRelations = {
  brand: CatalogProduct['brand']
  category: CatalogProduct['category']
  image: CatalogProduct['image']
}

function assembleCatalogProduct(p: Product, rel: ResolvedCatalogRelations): CatalogProduct {
  const deviceType = p.deviceType ?? null
  const hasJdLink = deriveHasJdLink({
    jdAffiliateUrl: p.jdAffiliateUrl,
    jdUrl: p.jdUrl,
    jdSkuId: p.jdSkuId,
  })
  const hasTaobao = deriveHasTaobao({ tbTpwd: p.tbTpwd })
  const hasTaobaoUrl = deriveHasTaobaoUrl({ tbUrl: p.tbUrl, tbItemId: p.tbItemId })
  return {
    id: String(p.id),
    name: p.name,
    shortName: p.shortName?.trim() || null,
    sku: p.sku,
    price: p.price,
    marketPrice: typeof p.marketPrice === 'number' ? p.marketPrice : null,
    priceCheckedAt: p.priceCheckedAt ?? null,
    unit: p.unit,
    stock: typeof p.stock === 'number' ? p.stock : null,
    description: p.description ?? null,
    platforms: (p.platforms ?? []) as string[],
    status: p.status ?? 'active',
    deviceType,
    jdPriceSyncedAt: p.jdPriceSyncedAt ?? null,
    hasJdLink,
    hasTaobao,
    hasTaobaoUrl,
    tags: (p.tags ?? []) as string[],
    updatedAt: p.updatedAt,
    brand: rel.brand,
    category: rel.category,
    image: rel.image,
    searchText: `${p.name} ${p.sku} ${rel.brand?.name ?? ''} ${p.description ?? ''}`.toLowerCase(),
    categorySlug: deviceTypeOf(deviceType)?.category ?? rel.category?.slug ?? null,
  }
}

/**
 * Payload 产品文档 → 列表用的 CatalogProduct。
 * 列表读取与抽屉保存后的回传都走这里，避免两套映射把字段越改越偏。
 */
export function toCatalogProduct(p: Product): CatalogProduct {
  const b = typeof p.brand === 'object' ? (p.brand as Brand | null) : null
  const c = typeof p.category === 'object' ? (p.category as Category | null) : null
  const m = typeof p.image === 'object' ? (p.image as Media | null) : null
  const logo = b && typeof b.logo === 'object' ? (b.logo as Media | null) : null
  const imgUrl = resolveMediaUrl(m)
  const logoUrl = resolveMediaUrl(logo)
  return assembleCatalogProduct(p, {
    brand: b ? { id: String(b.id), name: b.name, slug: b.slug, logo: logoUrl } : null,
    category: c ? { id: String(c.id), name: c.name, slug: c.slug } : null,
    image: m && imgUrl ? { id: String(m.id), url: imgUrl, alt: m.alt ?? p.name } : null,
  })
}

export const getCatalog = memoize('catalog-products-v10', [CACHE_TAGS.catalog], TTL, () =>
  loadCatalog(),
)

export const CATALOG_BASE_SELECT = {
  name: true,
  shortName: true,
  sku: true,
  price: true,
  marketPrice: true,
  priceCheckedAt: true,
  unit: true,
  stock: true,
  description: true,
  platforms: true,
  status: true,
  deviceType: true,
  jdPriceSyncedAt: true,
  tags: true,
  updatedAt: true,
  brand: true,
  category: true,
  image: true,
} as const

export const CATALOG_POPULATE = {
  brands: { name: true, slug: true, logo: true },
  categories: { name: true, slug: true },
  media: { url: true, filename: true, alt: true },
} as const

export type CatalogBrandItem = { id: string; name: string; slug: string; logo: string | null }
export type CatalogCategoryItem = { id: string; name: string; slug: string }

type MediaLite = Pick<Media, 'id' | 'url' | 'filename' | 'alt'>

async function fetchMediaMapByIds(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  rawIds: readonly (string | number)[],
  accessOpts: { user: User; overrideAccess: false } | { overrideAccess: true },
): Promise<Map<string, MediaLite>> {
  const uniqueIds = new Map<string, string | number>()
  for (const id of rawIds) {
    const key = String(id)
    if (key && !uniqueIds.has(key)) uniqueIds.set(key, id)
  }
  const ids = [...uniqueIds.values()]
  if (ids.length === 0) return new Map()
  const mediaRes = await payload.find({
    collection: 'media',
    depth: 0,
    where: { id: { in: ids } },
    limit: ids.length,
    pagination: false,
    ...accessOpts,
    select: { url: true, filename: true, alt: true },
  })
  const map = new Map<string, MediaLite>()
  for (const doc of mediaRes.docs as MediaLite[]) {
    map.set(String(doc.id), doc)
  }
  return map
}

export const getBrands = memoize(
  'catalog-brands-v4',
  [CACHE_TAGS.catalog],
  TTL,
  async (): Promise<CatalogBrandItem[]> => {
    const payload = await getPayloadClient()
    const r = await payload.find({
      collection: 'brands',
      limit: 200,
      pagination: false,
      sort: 'name',
      depth: 0,
      overrideAccess: true,
      select: { name: true, slug: true, logo: true },
    })
    const docs = r.docs as Brand[]
    const logoIds: (string | number)[] = []
    for (const b of docs) {
      if (typeof b.logo === 'string' || typeof b.logo === 'number') logoIds.push(b.logo)
    }
    const mediaMap = await fetchMediaMapByIds(payload, logoIds, { overrideAccess: true })
    return docs.map((b) => {
      const logoDoc =
        b.logo && typeof b.logo === 'object'
          ? (b.logo as Media)
          : b.logo != null
            ? (mediaMap.get(String(b.logo)) ?? null)
            : null
      return { id: String(b.id), name: b.name, slug: b.slug, logo: resolveMediaUrl(logoDoc) }
    })
  },
)

export const getCategories = memoize(
  'catalog-categories-v1',
  [CACHE_TAGS.catalog],
  TTL,
  async (): Promise<CatalogCategoryItem[]> => {
    const payload = await getPayloadClient()
    const r = await payload.find({
      collection: 'categories',
      limit: 200,
      pagination: false,
      sort: 'sortOrder',
      depth: 0,
      overrideAccess: true,
      select: { name: true, slug: true },
    })
    return (r.docs as Category[]).map((c) => ({
      id: String(c.id),
      name: c.name,
      slug: c.slug,
    }))
  },
)

export async function loadCatalog(user?: User): Promise<CatalogProduct[]> {
  const payload = await getPayloadClient()
  const accessOpts: { user: User; overrideAccess: false } | { overrideAccess: true } = user
    ? { user, overrideAccess: false }
    : { overrideAccess: true }

  const [productsRes, brandsSource, categoriesList] = await Promise.all([
    payload.find({
      collection: 'products',
      depth: 0,
      limit: 1000,
      pagination: false,
      sort: 'name',
      ...accessOpts,
      select: {
        ...CATALOG_BASE_SELECT,
        jdSkuId: true,
        jdUrl: true,
        ...(user ? {} : { jdAffiliateUrl: true, ...TB_CATALOG_SELECT_FIELDS }),
      },
    }),
    user
      ? payload
          .find({
            collection: 'brands',
            depth: 0,
            limit: 200,
            pagination: false,
            sort: 'name',
            ...accessOpts,
            select: { name: true, slug: true, logo: true },
          })
          .then((r) => ({ kind: 'raw' as const, docs: r.docs as Brand[] }))
      : getBrands().then((items) => ({ kind: 'resolved' as const, items })),
    user
      ? payload
          .find({
            collection: 'categories',
            depth: 0,
            limit: 200,
            pagination: false,
            sort: 'sortOrder',
            ...accessOpts,
            select: { name: true, slug: true },
          })
          .then((r) =>
            (r.docs as Category[]).map((c) => ({
              id: String(c.id),
              name: c.name,
              slug: c.slug,
            })),
          )
      : getCategories(),
  ])

  const productDocs = productsRes.docs as Product[]
  const mediaIds: (string | number)[] = []
  for (const p of productDocs) {
    if (typeof p.image === 'string' || typeof p.image === 'number') mediaIds.push(p.image)
  }
  if (brandsSource.kind === 'raw') {
    for (const b of brandsSource.docs) {
      if (typeof b.logo === 'string' || typeof b.logo === 'number') mediaIds.push(b.logo)
    }
  }
  const mediaById = await fetchMediaMapByIds(payload, mediaIds, accessOpts)

  const brandById = new Map<string, CatalogBrandItem>()
  if (brandsSource.kind === 'resolved') {
    for (const b of brandsSource.items) brandById.set(b.id, b)
  } else {
    for (const b of brandsSource.docs) {
      const logoDoc =
        b.logo && typeof b.logo === 'object'
          ? (b.logo as Media)
          : b.logo != null
            ? (mediaById.get(String(b.logo)) ?? null)
            : null
      brandById.set(String(b.id), {
        id: String(b.id),
        name: b.name,
        slug: b.slug,
        logo: resolveMediaUrl(logoDoc),
      })
    }
  }

  const categoryById = new Map<string, CatalogCategoryItem>()
  for (const c of categoriesList) categoryById.set(c.id, c)

  return productDocs.map((p) => {
    let brand: CatalogProduct['brand'] = null
    if (p.brand && typeof p.brand === 'object') {
      const rawBrand = p.brand as Brand
      const cached = brandById.get(String(rawBrand.id))
      if (cached) {
        brand = cached
      } else {
        const logoDoc =
          rawBrand.logo && typeof rawBrand.logo === 'object'
            ? (rawBrand.logo as Media)
            : rawBrand.logo != null
              ? (mediaById.get(String(rawBrand.logo)) ?? null)
              : null
        brand = {
          id: String(rawBrand.id),
          name: rawBrand.name,
          slug: rawBrand.slug,
          logo: resolveMediaUrl(logoDoc),
        }
      }
    } else if (p.brand != null) {
      brand = brandById.get(String(p.brand)) ?? null
    }

    let category: CatalogProduct['category'] = null
    if (p.category && typeof p.category === 'object') {
      const rawCategory = p.category as Category
      category = categoryById.get(String(rawCategory.id)) ?? {
        id: String(rawCategory.id),
        name: rawCategory.name,
        slug: rawCategory.slug,
      }
    } else if (p.category != null) {
      category = categoryById.get(String(p.category)) ?? null
    }

    let imageDoc: MediaLite | null = null
    if (p.image && typeof p.image === 'object') {
      imageDoc = p.image as MediaLite
    } else if (p.image != null) {
      imageDoc = mediaById.get(String(p.image)) ?? null
    }
    const imgUrl = resolveMediaUrl(imageDoc)
    const image =
      imageDoc && imgUrl
        ? { id: String(imageDoc.id), url: imgUrl, alt: imageDoc.alt ?? p.name }
        : null

    return assembleCatalogProduct(p, { brand, category, image })
  })
}

function projectCatalogToPlannerItemsCached(raw: readonly CatalogProduct[]): PlannerCatalogItem[] {
  const out: PlannerCatalogItem[] = []
  for (const p of raw) {
    if (p.status !== 'active' || !p.deviceType || typeof p.price !== 'number') continue
    const unitPrice = pickOwnerCatalogUnitPrice(p)
    out.push({
      id: p.id,
      name: p.shortName || p.name,
      sku: p.sku || '',
      deviceType: p.deviceType,
      priceYuan: unitPrice > 0 ? Math.round(unitPrice) : 0,
      unit: p.unit || '个',
      brand: p.brand?.name ?? null,
      imageUrl: p.image?.url ?? null,
      hasJdLink: Boolean(p.hasJdLink),
      hasTaobaoUrl: Boolean(p.hasTaobaoUrl),
      hasTaobaoTpwd: Boolean(p.hasTaobao),
    })
  }
  return out
}

/** 挂在 `CACHE_TAGS.catalog` 下的公开规划器白名单目录缓存（写库即时失效）。 */
export const getPublicPlannerCatalog = memoize(
  'catalog-planner-items-v1',
  [CACHE_TAGS.catalog],
  TTL,
  async (): Promise<PlannerCatalogItem[]> => {
    const items = projectCatalogToPlannerItemsCached(await getCatalog())
    Object.freeze(items)
    return items
  },
)

export type HomeHubSnapshot = ReturnType<typeof buildHomeHubData>

/**
 * 挂在 `CACHE_TAGS.catalog` 下的 `/home` 旗舰主首页纯数据快照缓存：
 * 仅缓存依赖产品库的纯展示摘要（商品数、五大生态计数、110/180 样板报价）；
 * 请求级 `desktopAllowed` 留在页面层按 User-Agent 实时判定。
 */
export const getHomeHubSnapshot = memoize(
  'catalog-home-hub-v1',
  [CACHE_TAGS.catalog],
  TTL,
  async (): Promise<HomeHubSnapshot> => {
    const [rawCatalog, plannerCatalog] = await Promise.all([
      getCatalog(),
      getPublicPlannerCatalog(),
    ])
    const { activeTotal, counts } = countEcosystemProducts(rawCatalog)
    const snapshot = buildHomeHubData(
      plannerCatalog,
      counts,
      activeTotal > 0 ? activeTotal : plannerCatalog.length,
    )
    Object.freeze(snapshot.ecosystemCounts)
    Object.freeze(snapshot.demos)
    Object.freeze(snapshot)
    return snapshot
  },
)

export type PublicCatalogCategoryBucket = {
  total: number
  shown: CatalogProduct[]
}

export type PublicCatalogViewData = {
  activeCount: number
  brandCount: number
  groupsBySlug: Record<string, PublicCatalogCategoryBucket>
}

const PUBLIC_CATALOG_MAX_SHOWN_PER_GROUP = 8

/**
 * 挂在 `CACHE_TAGS.catalog` 下的 `/catalog` 公开产品选型库单次 O(N) 预分组快照：
 * 消除每次 SSR 对 `active` 数组的 11 次全表扫描。
 */
export const getPublicCatalogViewData = memoize(
  'catalog-public-view-v1',
  [CACHE_TAGS.catalog],
  TTL,
  async (): Promise<PublicCatalogViewData> => {
    const catalog = await getCatalog()
    let activeCount = 0
    const brandNameSet = new Set<string>()
    const groupsBySlug: Record<string, PublicCatalogCategoryBucket> = {}

    for (const p of catalog) {
      if (p.status !== 'active') continue
      activeCount += 1
      if (p.brand?.name) brandNameSet.add(p.brand.name)
      const slug = categoryOfType(p.deviceType)?.slug
      if (!slug) continue
      let bucket = groupsBySlug[slug]
      if (!bucket) {
        bucket = { total: 0, shown: [] }
        groupsBySlug[slug] = bucket
      }
      bucket.total += 1
      if (bucket.shown.length < PUBLIC_CATALOG_MAX_SHOWN_PER_GROUP) {
        bucket.shown.push(p)
      }
    }

    for (const bucket of Object.values(groupsBySlug)) {
      Object.freeze(bucket.shown)
      Object.freeze(bucket)
    }
    Object.freeze(groupsBySlug)
    const view: PublicCatalogViewData = {
      activeCount,
      brandCount: brandNameSet.size,
      groupsBySlug,
    }
    Object.freeze(view)
    return view
  },
)

/**
 * 单个项目的负责人下拉候选：只包含该项目当前负责人与已加入该项目的协作者，
 * 不再向前端暴露系统内其他无关用户。
 */
export async function getProjectOwnerOptions(project: {
  owner?: unknown
  collaborators?: Array<{ user?: unknown }> | null
}): Promise<{ value: string; label: string }[]> {
  const ids = new Set<string>()
  const ownerId = relId(project.owner)
  if (ownerId) ids.add(ownerId)
  for (const c of project.collaborators ?? []) {
    const uid = relId(c.user)
    if (uid) ids.add(uid)
  }
  if (ids.size === 0) return []
  const payload = await getPayloadClient()
  const users = await payload.find({
    collection: 'users',
    where: {
      and: [{ id: { in: [...ids] } }, { status: { equals: 'active' } }],
    },
    select: { name: true },
    sort: 'name',
    limit: 100,
    depth: 0,
    overrideAccess: true,
  })
  const options = users.docs.map((u) => ({ value: String(u.id), label: u.name }))
  if (ownerId && !options.some((o) => o.value === ownerId)) {
    options.unshift({ value: ownerId, label: '当前负责人' })
  }
  return options
}

export type CompanyInfo = {
  name: string
  slogan: string | null
  phone: string | null
  email: string | null
  address: string | null
  qrCaption: string | null
  quoteNotes: string | null
  contractTerms: string | null
  printProductImages: boolean
  /** 各类文档的默认风格和版式 */
  documentDefaults: Record<string, { style?: string; layout?: string }>
  /** 已关闭的插件 */
  disabledPlugins: string[]
  /** 历史兼容类型字段（由 getWorkspaceAiModels 单独加载，公开品牌缓存不装配 AI 模型） */
  aiModels?: AiModelConfig[]
  logo: { url: string; alt: string; width: number | null; height: number | null } | null
  qrCode: { url: string; alt: string } | null
  /** 成员是否填写过自己的公司资料（未填写时沿用平台默认抬头） */
  isCustom?: boolean
}

function parseDocumentDefaults(value: unknown): CompanyInfo['documentDefaults'] {
  const out: CompanyInfo['documentDefaults'] = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [kind, v] of Object.entries(value as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue
    const { style, layout } = v as { style?: unknown; layout?: unknown }
    out[kind] = {
      style: typeof style === 'string' ? style : undefined,
      layout: typeof layout === 'string' ? layout : undefined,
    }
  }
  return out
}

const DEFAULT_WECHAT_QR_URL = '/brand/wechat-contact-qr.jpg'

function resolveCompanyQr(
  qr: Media | null,
  rawUrl: string | null,
  fallbackAlt: string,
): { url: string; alt: string } {
  if (rawUrl && !rawUrl.includes('20261028221115_35_1')) {
    return { url: rawUrl, alt: qr?.alt || fallbackAlt }
  }
  return { url: DEFAULT_WECHAT_QR_URL, alt: qr?.alt || fallbackAlt }
}

const getBaseCompanyInfo = memoize(
  'company-settings-v9',
  [CACHE_TAGS.company],
  TTL,
  async (): Promise<CompanyInfo> => {
    const payload = await getPayloadClient()
    const s = await payload.findGlobal({
      slug: 'company-settings',
      depth: 1,
      overrideAccess: true,
    })
    const logo = s.logo && typeof s.logo === 'object' ? (s.logo as Media) : null
    const qr = s.qrCode && typeof s.qrCode === 'object' ? (s.qrCode as Media) : null
    const logoUrl = resolveMediaUrl(logo)
    const qrUrl = resolveMediaUrl(qr)
    const qrCaption = s.qrCaption ?? '扫码添加微信'
    const configuredName = s.name?.trim()
    const platformBrand =
      !configuredName || configuredName === 'FMKJ 智能家居' || configuredName === APP_NAME
    const name = platformBrand ? APP_NAME : configuredName || APP_NAME
    return {
      name,
      slogan: s.slogan ?? null,
      phone: s.phone ?? null,
      email: s.email ?? null,
      address: s.address ?? null,
      qrCaption,
      quoteNotes: s.quoteNotes ?? null,
      contractTerms: s.contractTerms ?? null,
      printProductImages: s.printProductImages !== false,
      documentDefaults: parseDocumentDefaults(s.documentDefaults),
      disabledPlugins: Array.isArray(s.disabledPlugins)
        ? s.disabledPlugins.filter((v): v is string => typeof v === 'string')
        : [],
      logo:
        logo && logoUrl
          ? {
              url: logoUrl,
              alt: logo.alt || name,
              width: logo.width ?? null,
              height: logo.height ?? null,
            }
          : platformBrand
            ? { url: '/brand/fmkj-logo.svg', alt: APP_NAME, width: 436, height: 120 }
            : null,
      qrCode: resolveCompanyQr(qr, qrUrl, qrCaption),
    }
  },
)

type RawUserCompanyProfile = {
  name?: string | null
  slogan?: string | null
  phone?: string | null
  email?: string | null
  address?: string | null
  qrCaption?: string | null
  quoteNotes?: string | null
  contractTerms?: string | null
  printProductImages?: boolean | null
  documentDefaults?: unknown
  disabledPlugins?: unknown
  logo?: Media | string | number | null
  qrCode?: Media | string | number | null
}

/**
 * 获取抬头与默认配置：
 * - 传入 userId 时，优先读取该账号自己保存的 `companyProfile`（每个账号独立抬头）；
 *   若该账号尚未保存过自己的抬头，则回退到系统全局默认抬头；
 * - 全局 AI 模型列表（`aiModels`）始终来自系统全局配置。
 * - 结果按 userId 缓存在进程内（当 Users 或 CompanySettings 变更时由 hook 自动清除缓存）。
 */
export async function getCompanyInfo(userId?: string | number | null): Promise<CompanyInfo> {
  if (!userId) return getBaseCompanyInfo()
  const uid = String(userId)
  return memoize(
    `company-user-v2:${uid}`,
    [CACHE_TAGS.company, companyUserTag(uid)],
    TTL,
    async (): Promise<CompanyInfo> => {
      const [base, payload] = await Promise.all([getBaseCompanyInfo(), getPayloadClient()])
      const userDoc = await payload
        .findByID({
          collection: 'users',
          id: uid,
          depth: 1,
          overrideAccess: true,
          select: { name: true, phone: true, email: true, companyProfile: true } as never,
          populate: { media: { url: true, filename: true, alt: true, width: true, height: true } },
        })
        .catch(() => null)
      if (!userDoc) return base

      const p =
        (userDoc as unknown as { companyProfile?: RawUserCompanyProfile | null }).companyProfile ??
        null
      const hasCustomHeader = Boolean(p && typeof p.name === 'string' && p.name.trim())
      const userDocDefaults = p?.documentDefaults ? parseDocumentDefaults(p.documentDefaults) : {}
      const mergedDocDefaults = { ...base.documentDefaults, ...userDocDefaults }
      const disabledPlugins = Array.isArray(p?.disabledPlugins)
        ? p!.disabledPlugins.filter((v): v is string => typeof v === 'string')
        : base.disabledPlugins

      if (!hasCustomHeader || !p) {
        return {
          ...base,
          documentDefaults: mergedDocDefaults,
          disabledPlugins,
        }
      }

      const logo = p.logo && typeof p.logo === 'object' ? (p.logo as Media) : null
      const qr = p.qrCode && typeof p.qrCode === 'object' ? (p.qrCode as Media) : null
      const logoUrl = resolveMediaUrl(logo)
      const qrUrl = resolveMediaUrl(qr)
      const name = p.name!.trim()

      return {
        name,
        slogan: p.slogan ?? null,
        phone: p.phone ?? null,
        email: p.email ?? null,
        address: p.address ?? null,
        qrCaption: p.qrCaption ?? null,
        quoteNotes: p.quoteNotes ?? null,
        contractTerms: p.contractTerms ?? base.contractTerms,
        printProductImages: p.printProductImages !== false,
        documentDefaults: mergedDocDefaults,
        disabledPlugins,
        logo:
          logo && logoUrl
            ? {
                url: logoUrl,
                alt: logo.alt || name,
                width: logo.width ?? null,
                height: logo.height ?? null,
              }
            : null,
        qrCode: qr && qrUrl ? resolveCompanyQr(qr, qrUrl, p.qrCaption || '二维码') : base.qrCode,
        isCustom: true,
      }
    },
  )()
}
