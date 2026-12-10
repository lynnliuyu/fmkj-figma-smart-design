import {
  AUTOMATION_SCRIPTS,
  LINKABLE_HOME_APPLIANCES,
  PAYMENT_MILESTONES,
  QUOTE_ECOSYSTEM_PLANS,
  ROUGH_IN_STANDARDS,
  computeEcosystemGrandTotal,
  computeEcosystemHardwareTotal,
  computeEcosystemServiceTotal,
  getQuoteEcosystemPlan,
  groupEcosystemItemsBySystem,
  type QuoteEcosystemId,
  type StageQuoteLineItem,
} from '@/components/home-stage/proposal-catalog'
import {
  REFERENCE_RESIDENCE_META,
  REFERENCE_RESIDENCE_ROOMS,
  type QuoteViewMode,
} from '@/components/home-stage/stage-data'
import { analyzeProject, roomKey } from '@/lib/area-analysis'
import { inferAreaType } from '@/lib/area-types'
import { APP_NAME, APP_TAGLINE } from '@/lib/brand'
import type { CatalogProduct, CompanyInfo } from '@/lib/cached-data'
import { paymentAmounts, rmbUpper } from '@/lib/contracts'
import { categoryOfType, DEVICE_CATEGORIES, deviceTypeOf } from '@/lib/device-types'
import type { AreaInfo, SheetInfo } from '@/lib/point-scene'
import type { DocPoint, ProjectDocsData, Room } from '@/lib/project-docs'
import type { ManagedScene } from '@/lib/scenes'

const ECOSYSTEMS = {
  mijia_practical: { slug: 'mijia', number: 'FMKJ-Q-DEMO-MJ', platform: '米家' },
  aqara_flagship: { slug: 'aqara', number: 'FMKJ-Q-DEMO-AQ', platform: 'Aqara Home' },
} as const

export const DEMO_PRINT_ECOSYSTEMS = QUOTE_ECOSYSTEM_PLANS.map(({ id, shortName }) => ({
  id,
  value: ECOSYSTEMS[id].slug,
  label: shortName,
}))

export function demoEcosystemId(value: unknown): QuoteEcosystemId {
  return value === 'aqara' ? 'aqara_flagship' : 'mijia_practical'
}

export function demoQuoteNumber(id: QuoteEcosystemId) {
  return ECOSYSTEMS[id].number
}

export function demoPrintLinks(id: QuoteEcosystemId, mode: QuoteViewMode) {
  const { slug } = ECOSYSTEMS[id]
  return {
    quote: `/demo/print/quote?eco=${slug}&mode=${mode}`,
    proposal: `/demo/print/proposal?eco=${slug}`,
  }
}

export const DEMO_DOC_COMPANY: CompanyInfo = {
  name: APP_NAME,
  slogan: APP_TAGLINE,
  phone: null,
  email: null,
  address: null,
  qrCaption: null,
  quoteNotes: null,
  contractTerms: null,
  printProductImages: false,
  documentDefaults: {},
  disabledPlugins: [],
  logo: { url: '/brand/fmkj-logo.svg', alt: APP_NAME, width: 96, height: 96 },
  qrCode: null,
}

const COMPILED_AT = '2026-12-10T00:00:00+08:00'
export const DEMO_COMPILED_DATE = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'long',
  timeZone: 'Asia/Shanghai',
}).format(new Date(COMPILED_AT))
const project = REFERENCE_RESIDENCE_META

const paymentTerms = PAYMENT_MILESTONES.map(({ trigger, ratio }) => ({
  name: trigger,
  percent: Number.parseInt(ratio, 10),
}))

export function buildDemoQuoteDocs(id: QuoteEcosystemId, mode: QuoteViewMode) {
  const plan = getQuoteEcosystemPlan(id)
  const hardware = computeEcosystemHardwareTotal(plan)
  const total = computeEcosystemGrandTotal(plan)
  const amounts = paymentAmounts(total, paymentTerms)
  const owner = mode === 'owner'
  const amount = (value: number) => (owner ? value : null)
  const row = (item: StageQuoteLineItem, quantity: number, placement?: string) => ({
    key: item.id,
    name: item.productName,
    brand: item.brand,
    model: item.catalogSku ?? '按现场复尺定制',
    spec: item.spec,
    quantity,
    unit: item.unit,
    placement,
    unitPrice: amount(item.referenceUnitPrice),
    subtotal: amount(item.referenceUnitPrice * quantity),
  })
  return {
    number: demoQuoteNumber(id),
    date: DEMO_COMPILED_DATE,
    project: { name: project.name, areaSqm: project.areaSqm, dimensions: project.dimensionsLabel },
    ecosystem: plan.name,
    warranty: plan.warrantyLabel,
    items: plan.items.map((item) => row(item, item.qty)),
    systems: groupEcosystemItemsBySystem(plan).map(({ systemName, items, subtotal }) => ({
      name: systemName,
      rows: items.map((item) => row(item, item.qty)),
      subtotal: amount(subtotal),
    })),
    rooms: REFERENCE_RESIDENCE_ROOMS.map(({ id: roomId, name, areaSqm, sceneLabel }) => {
      const rows = plan.items.flatMap((item) =>
        item.roomAllocations
          .filter((allocation) => allocation.roomId === roomId)
          .map(({ qty, note }) => row(item, qty, note)),
      )
      return {
        name,
        areaSqm,
        sceneLabel,
        rows,
        subtotal: owner ? rows.reduce((sum, item) => sum + (item.subtotal ?? 0), 0) : null,
      }
    }),
    services: plan.services.map(({ title, detail, unitLabel, referencePrice }) => ({
      title,
      detail,
      unitLabel,
      amount: amount(referencePrice),
    })),
    appliances: LINKABLE_HOME_APPLIANCES.map(({ name, roomName, linkageNote }) => ({
      name,
      roomName,
      linkageNote,
    })),
    payments: PAYMENT_MILESTONES.map(({ phase, ratio, trigger, deliverable }, index) => ({
      phase,
      ratio,
      trigger,
      deliverable,
      amount: amount(amounts[index]),
    })),
    hardware: amount(hardware),
    service: amount(computeEcosystemServiceTotal(plan)),
    total: amount(total),
    upperTotal: owner ? rmbUpper(total) : null,
  }
}

type DeviceType = NonNullable<NonNullable<ProjectDocsData['quote']>['items']>[number]['deviceType']

const DEVICE_BY_LINE: Record<string, DeviceType> = {
  'light-downlight': 'downlight',
  'light-strip': 'light-strip',
  'panel-10': 'touch-panel',
  'panel-4': 'touch-panel',
  'sw-1': 'switch-1',
  'sw-2': 'switch-2',
  'sw-3': 'switch-3',
  'sw-4': 'switch-4',
  'curtain-motor': 'curtain-track',
  'sensor-presence': 'motion-sensor',
  'sensor-leak': 'water-sensor',
  'sensor-smoke': 'smoke-sensor',
  'sensor-contact': 'contact-sensor',
  'hvac-vrf': 'vrf-controller',
  'net-router': 'ac-router',
  'net-ceiling-ap': 'ceiling-ap',
  'net-panel-ap': 'ap-node',
  lock: 'smart-lock',
  hub: 'gateway',
}

const ROUGH_IN_ROOM: Record<string, string> = {
  'ri-switch-box': 'dining_room',
  'ri-curtain-box': 'master_bedroom',
  'ri-lighting-cutout': 'living_room',
  'ri-network-ap': 'entrance_art',
  'ri-hvac-heating': 'homemaking_cloak',
}

const floorName = '全屋'
const referenceSheet: SheetInfo = {
  id: 'reference-plan',
  elementId: 'reference-plan',
  index: 0,
  name: '户型底图（定位待现场复核）',
  x: 0,
  y: 0,
  width: 736,
  height: 981,
  fileId: null,
  url: '/brand/reference-floorplan-2d.jpg',
  missing: false,
}

export function buildDemoProposalDocsData(id: QuoteEcosystemId): ProjectDocsData {
  const plan = getQuoteEcosystemPlan(id)
  const { number, platform } = ECOSYSTEMS[id]
  const productById = new Map<string, CatalogProduct>()
  const points: DocPoint[] = []
  const codesByCategory = new Map<string, number>()
  const sheets = [referenceSheet]
  const areas: AreaInfo[] = REFERENCE_RESIDENCE_ROOMS.map(({ id, name }) => ({
    id,
    name,
    areaType: id === 'multifunction_room' ? 'study' : inferAreaType(name),
    sheetId: null,
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    poly: null,
  }))
  const products = plan.items.map((item) => {
    const suffix = item.id.slice(3)
    const deviceType = DEVICE_BY_LINE[suffix] ?? 'other'
    const product: CatalogProduct = {
      id: item.id,
      name: item.productName,
      sku: item.catalogSku ?? '',
      price: item.referenceUnitPrice,
      unit: item.unit,
      stock: null,
      description: item.spec,
      platforms: [platform],
      status: 'active',
      deviceType,
      tags: [],
      updatedAt: COMPILED_AT,
      brand: { id: item.brand, name: item.brand, slug: item.brand, logo: null },
      category: null,
      image: null,
    }
    productById.set(product.id, product)
    const prefix = categoryOfType(deviceType)?.code ?? 'Q'
    const isLinearMaterial = item.unit === '米' || suffix === 'light-strip'
    if (!isLinearMaterial) {
      for (const allocation of item.roomAllocations) {
        for (let index = 0; index < allocation.qty; index++) {
          const next = (codesByCategory.get(prefix) ?? 0) + 1
          codesByCategory.set(prefix, next)
          const code = `${prefix}${String(next).padStart(2, '0')}`
          points.push({
            id: code,
            code,
            productId: product.id,
            deviceType,
            source: 'point',
            areaId: allocation.roomId,
            sheetId: null,
            cx: 0,
            cy: 0,
            rx: null,
            ry: null,
          })
        }
      }
    }
    return {
      product,
      deviceType,
      count: item.qty,
      subtotal: item.qty * item.referenceUnitPrice,
      rooms: item.roomAllocations.map(
        ({ roomId }) => areas.find((area) => area.id === roomId)?.name ?? '',
      ),
    }
  })
  const analysis = analyzeProject(areas, points, sheets)
  const sceneLibrary: ManagedScene[] = AUTOMATION_SCRIPTS.map((script) => ({
    id: script.id,
    name: script.title,
    summary: script.trigger,
    headline: null,
    subtitle: null,
    tagline: script.tag,
    steps: [...script.actions],
    image: null,
    scope: 'room',
    chapter: 'arrive',
    roomTypes: [],
    requiredDevices: [],
    anyDevices: [],
  }))
  const rooms: Room[] = analysis.areas.map((area) => {
    const roomPoints = points.filter((point) => point.areaId === area.areaId)
    const lines = plan.items.flatMap((item) =>
      item.roomAllocations
        .filter(({ roomId }) => roomId === area.areaId)
        .map(({ qty }) => {
          const product = productById.get(item.id)!
          const deviceType = product.deviceType ?? 'other'
          return {
            deviceType,
            typeName: deviceTypeOf(deviceType)?.name ?? '设备',
            product,
            count: qty,
            unitPrice: item.referenceUnitPrice,
            subtotal: qty * item.referenceUnitPrice,
            codes: roomPoints
              .filter((point) => point.productId === item.id)
              .map(({ code }) => code),
          }
        }),
    )
    return {
      ...area,
      floorName,
      displayName: area.name,
      sheets: [],
      points: roomPoints,
      lines,
      subtotal: lines.reduce((sum, line) => sum + line.subtotal, 0),
      scenes: AUTOMATION_SCRIPTS.filter((script) => script.focusRoomId === area.areaId).map(
        (script) => `${script.title}：${script.trigger}`,
      ),
      warnings: ROUGH_IN_STANDARDS.filter(
        (standard) => ROUGH_IN_ROOM[standard.id] === area.areaId,
      ).flatMap(({ trade, title, hardSpecs, pitfallNote }) => [
        `${trade} · ${title}`,
        ...hardSpecs,
        pitfallNote,
      ]),
    }
  })
  const hardware = computeEcosystemHardwareTotal(plan)
  const total = computeEcosystemGrandTotal(plan)
  const dates = { createdAt: COMPILED_AT, updatedAt: COMPILED_AT }
  const quote = {
    ...dates,
    id: number,
    project: project.id,
    title: `${plan.shortName} · ${number}`,
    status: 'draft' as const,
    items: plan.items.map((item) => ({
      product: item.id,
      name: item.productName,
      sku: item.catalogSku ?? '',
      unit: item.unit,
      deviceType: DEVICE_BY_LINE[item.id.slice(3)] ?? 'other',
      price: item.referenceUnitPrice,
      quantity: item.qty,
    })),
    fees: plan.services.map(({ title, referencePrice }) => ({
      name: title,
      amount: referencePrice,
    })),
    productTotal: hardware,
    feeTotal: computeEcosystemServiceTotal(plan),
    total,
  }
  return {
    project: {
      ...dates,
      id: project.id,
      name: `${project.name} · ${project.areaSqm} m² 十区示范`,
      customerName: '示范业主',
      platform,
      status: 'active',
    },
    owner: null,
    company: DEMO_DOC_COMPANY,
    sceneLibrary,
    sceneSource: 'builtin',
    sheets,
    areas,
    points,
    rooms,
    floors: [
      {
        sheetId: referenceSheet.id,
        sheetName: referenceSheet.name,
        floorName,
        roomCount: rooms.length,
        pointCount: points.length,
        subtotal: hardware,
      },
    ],
    roomKey,
    analysis: {
      ...analysis,
      warnings: [
        '示范方案仅按房间分配设备。安装位置、尺寸及布线须在现场复核。',
        ...analysis.warnings,
      ],
    },
    products,
    productById,
    categories: DEVICE_CATEGORIES.map((category) => ({
      ...category,
      count: points.filter((point) => categoryOfType(point.deviceType)?.slug === category.slug)
        .length,
      amount: products
        .filter((row) => categoryOfType(row.deviceType)?.slug === category.slug)
        .reduce((sum, row) => sum + row.subtotal, 0),
    })).filter(({ count }) => count > 0),
    total: hardware,
    pending: 0,
    quote,
    quotes: [],
    contract: {
      ...dates,
      id: `${number}-terms`,
      number,
      status: 'draft',
      project: project.id,
      quote: number,
      amount: total,
      payments: paymentTerms,
    },
    projectList: [],
    scope: 'all',
    finalQuoteId: null,
    finalQuoteSource: null,
    proposalTemplate: null,
  }
}
