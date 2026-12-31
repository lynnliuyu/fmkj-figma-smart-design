import { relId } from '@/lib/access'
import { getCompanyInfo } from '@/lib/cached-data'
import {
  DEFAULT_CONTRACT_TERMS,
  DEFAULT_DURATION_DAYS,
  DEFAULT_PAYMENTS,
  DEFAULT_WARRANTY_MONTHS,
  isContractStatus,
  paymentPercentTotal,
} from '@/lib/contracts'
import { getPayloadClient } from '@/lib/payload'
import type { User } from '@/payload-types'

import {
  deleteDocById,
  finiteNum,
  parseShanghaiDay,
  round2,
  serviceFailure,
  trimText,
} from './service-helpers'

/** 合同业务规则（网页 Server Action 和小程序接口共用）。 */
export type ContractResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

export const contractFailure = (error: unknown, fallback: string) =>
  serviceFailure('contracts', error, fallback, {
    forbidden: '没有权限修改这份合同',
    notFound: '合同不存在或已被删除',
  })

/** 构造从报价新建草稿合同的默认字段（Web Server Action 与 AI 工具共用）。 */
export function buildDefaultContractData(
  project: {
    id: string | number
    customerName?: string | null
    customerPhone?: string | null
    community?: string | null
    address?: string | null
  },
  quote: { id: string | number; total?: number | null },
  contractTerms?: string | null,
) {
  return {
    project: project.id,
    quote: quote.id,
    status: 'draft' as const,
    amount: quote.total ?? 0,
    customerName: project.customerName ?? null,
    customerPhone: project.customerPhone ?? null,
    address: [project.community, project.address].filter(Boolean).join(' ') || null,
    durationDays: DEFAULT_DURATION_DAYS,
    warrantyMonths: DEFAULT_WARRANTY_MONTHS,
    payments: DEFAULT_PAYMENTS.map((p) => ({ name: p.name, percent: p.percent, received: false })),
    terms: contractTerms?.trim() || DEFAULT_CONTRACT_TERMS,
  }
}

/** 用项目里的一份报价生成合同：金额、甲方信息、地址、付款方式、工期、质保和条款都带上默认值。 */
export async function createContractFromQuote(
  user: User,
  projectId: string,
  quoteId: string,
): Promise<ContractResult<{ id: string }>> {
  const payload = await getPayloadClient()
  const [project, quote, company] = await Promise.all([
    payload
      .findByID({
        collection: 'projects',
        id: projectId,
        depth: 0,
        user,
        overrideAccess: false,
        select: {
          owner: true,
          customerName: true,
          customerPhone: true,
          community: true,
          address: true,
        },
      })
      .catch(() => null),
    payload
      .findByID({
        collection: 'quotes',
        id: quoteId,
        depth: 0,
        user,
        overrideAccess: false,
        select: { project: true, total: true },
      })
      .catch(() => null),
    getCompanyInfo(user.id),
  ])
  if (!project) return { ok: false, error: '项目不存在或已被删除' }
  if (!quote || relId(quote.project) !== String(project.id))
    return { ok: false, error: '请选择这个项目里的报价' }
  const ownerCompany =
    relId(project.owner) && relId(project.owner) !== String(user.id)
      ? await getCompanyInfo(relId(project.owner))
      : company
  try {
    const doc = await payload.create({
      collection: 'contracts',
      data: buildDefaultContractData(project, quote, ownerCompany.contractTerms) as never,
      user,
      overrideAccess: false,
      depth: 0,
      select: { number: true },
    })
    return { ok: true, id: String(doc.id) }
  } catch (error) {
    return { ok: false, error: contractFailure(error, '生成合同失败，请稍后重试') }
  }
}

export type ContractInput = {
  number: string
  quoteId: string
  amount: number
  customerName: string
  customerPhone: string
  address: string
  durationDays: number | null
  warrantyMonths: number | null
  terms: string
  payments: { name: string; percent: number; received: boolean }[]
}

const intOrNull = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null

/** 保存合同：逐项校验白名单字段。已签订的合同只接受收款登记（其他内容由集合 hook 锁定）。 */
export async function saveContractInput(
  user: User,
  id: string,
  input: ContractInput,
): Promise<ContractResult> {
  const payload = await getPayloadClient()
  const stored = await payload
    .findByID({ collection: 'contracts', id, depth: 0, user, overrideAccess: false })
    .catch(() => null)
  if (!stored) return { ok: false, error: '合同不存在或已被删除' }
  if (!Array.isArray(input?.payments) || input.payments.length > 6)
    return { ok: false, error: '付款方式最多 6 期' }

  let data: Record<string, unknown>
  if (stored.status === 'signed') {
    const received = input.payments.map((p) => Boolean(p?.received))
    data = {
      payments: (stored.payments ?? []).map((p, i) => ({
        id: p.id,
        name: p.name,
        percent: p.percent,
        received: received[i] ?? Boolean(p.received),
      })),
    }
  } else {
    const number = trimText(input.number, 40)
    if (!number) return { ok: false, error: '请填写合同编号' }
    const rawAmount = finiteNum(input.amount)
    const amount = rawAmount >= 0 ? round2(rawAmount) : NaN
    if (Number.isNaN(amount)) return { ok: false, error: '合同金额需为非负数字' }
    const payments = []
    for (const [i, p] of input.payments.entries()) {
      const name = trimText(p?.name, 40)
      const rawPct = finiteNum(p?.percent)
      const percent = Number.isNaN(rawPct) ? NaN : round2(rawPct)
      if (!name) return { ok: false, error: `第 ${i + 1} 期款项缺少名称` }
      if (!(percent >= 0 && percent <= 100))
        return { ok: false, error: `「${name}」的比例需在 0–100 之间` }
      payments.push({ name, percent, received: Boolean(p?.received) })
    }
    if (payments.length && Math.abs(paymentPercentTotal(payments) - 100) > 0.001) {
      return { ok: false, error: `付款比例合计需为 100%（当前 ${paymentPercentTotal(payments)}%）` }
    }
    data = {
      number,
      quote: trimText(input.quoteId, 64) || relId(stored.quote),
      amount,
      customerName: trimText(input.customerName, 60) || null,
      customerPhone: trimText(input.customerPhone, 30) || null,
      address: trimText(input.address, 200) || null,
      durationDays: intOrNull(input.durationDays, 1, 365),
      warrantyMonths: intOrNull(input.warrantyMonths, 0, 120),
      terms: trimText(input.terms, 5000) || null,
      payments,
    }
  }
  try {
    await payload.update({
      collection: 'contracts',
      id,
      data: data as never,
      user,
      overrideAccess: false,
      depth: 0,
      select: { number: true },
    })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: contractFailure(error, '保存失败，请稍后重试') }
  }
}

/** 标记签订 / 撤销签订。签订日期默认当天，也可以传入实际签订日期（YYYY-MM-DD）。 */
export async function setContractStatusFor(
  user: User,
  id: string,
  status: unknown,
  signedAt?: unknown,
): Promise<ContractResult> {
  if (!isContractStatus(status)) return { ok: false, error: '状态无效' }
  let date: string | undefined
  if (status === 'signed' && signedAt != null && signedAt !== '') {
    const parsed = parseShanghaiDay(signedAt, true)
    if (!parsed) return { ok: false, error: '签订日期无效' }
    date = parsed
  }
  try {
    const payload = await getPayloadClient()
    await payload.update({
      collection: 'contracts',
      id,
      data: { status, ...(date ? { signedAt: date } : {}) },
      user,
      overrideAccess: false,
      depth: 0,
      select: { number: true },
    })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: contractFailure(error, '操作失败，请稍后重试') }
  }
}

/** 读取带项目名称/平台和依据报价明细的合同（合同预览页与打印页共用）。 */
export async function findPopulatedContract(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  id: string | number,
  user: User,
) {
  return payload
    .findByID({
      collection: 'contracts',
      id,
      depth: 1,
      user,
      overrideAccess: false,
      populate: {
        projects: { name: true, platform: true, owner: true },
        quotes: {
          title: true,
          items: true,
          fees: true,
          discount: true,
          productTotal: true,
          feeTotal: true,
          total: true,
        },
      },
    })
    .catch(() => null)
}

export const deleteContractById = (user: User, id: string): Promise<ContractResult> =>
  deleteDocById('contracts', user, id, (e) => contractFailure(e, '删除失败，请稍后重试'), {
    number: true,
  })
