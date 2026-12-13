/**
 * 存量老用户宣传上线回馈一次性幂等补发脚本（+100 赠送积分）。
 *
 * 用法：
 *
 *   # 1. 默认安全只读空跑（绝不写库），输出脱敏统计摘要：
 *   pnpm exec payload run --input '{"scriptPath":"scripts/grant-launch-bonus-credits.ts","scriptArgs":["--dry-run"]}'
 *   # 或不带参数（默认等同 --dry-run）：
 *   pnpm exec payload run --input '{"scriptPath":"scripts/grant-launch-bonus-credits.ts"}'
 *
 *   # 2. 确认统计无误后，显式传入 --execute 与 --confirm-grant-100 才真正落库：
 *   pnpm exec payload run --input '{"scriptPath":"scripts/grant-launch-bonus-credits.ts","scriptArgs":["--execute","--confirm-grant-100"]}'
 *
 * 幂等与安全护栏：
 * - 仅针对 `status === 'active'` 的账号；停用账号一律跳过；
 * - 排除已领过新用户欢迎礼（`welcome_bonus_100`：「新用户注册赠送 +100 积分」）或已领过存量回馈
 *   （`launch_existing_bonus_100`：「宣传上线回馈 · 赠送 +100 积分」）的账号，确保任何用户最多只领一次 +100，
 *   绝不新老叠加双领 200；
 * - 写库阶段逐账号调用 `grantLaunchExistingBonusIfEligible`（幂等键 `promo:launch_20261214_bonus_100:<userId>`），
 *   在 Postgres 事务内先锁 `users` 行再二次查重写入流水，重跑第二次新增发放严格为 0；
 * - 全程输出脱敏统计摘要，不打印邮箱、手机号或姓名等个人隐私字段。
 */
import path from 'node:path'
import { getPayload, type Payload } from 'payload'

import { relId } from '@/lib/access'
import {
  classifyLaunchBonusReason,
  grantLaunchExistingBonusIfEligible,
  LAUNCH_EXISTING_BONUS_CREDITS,
  LAUNCH_EXISTING_BONUS_LEDGER_REASON,
  LAUNCH_EXISTING_BONUS_PROMO_KEY,
  WELCOME_BONUS_LEDGER_REASON,
  WELCOME_BONUS_TASK_ID,
} from '@/lib/credit-tasks'

export type GrantLaunchBonusOptions = {
  dryRun: boolean
  execute: boolean
  confirmed: boolean
}

export type GrantLaunchBonusSummary = {
  mode: 'dry-run' | 'execute'
  promoKey: typeof LAUNCH_EXISTING_BONUS_PROMO_KEY
  creditsPerUser: number
  totalUsers: number
  activeUsers: number
  disabledUsers: number
  alreadyClaimedTotal: number
  alreadyClaimedWelcome: number
  alreadyClaimedExisting: number
  eligibleCount: number
  pendingCredits: number
  grantedCount: number
  grantedCredits: number
  skippedDuringExecute: number
  failedCount: number
}

export function parseGrantLaunchBonusArgs(argv: string[]): GrantLaunchBonusOptions {
  const hasDryRun = argv.includes('--dry-run')
  const hasExecute = argv.includes('--execute')
  const hasConfirm = argv.includes('--confirm-grant-100')

  if (hasDryRun && hasExecute) {
    throw new Error('参数冲突：--dry-run 与 --execute 不能同时使用')
  }
  if (hasExecute && !hasConfirm) {
    throw new Error(
      '安全护栏：真写库必须同时传入 --execute --confirm-grant-100（默认只读空跑模式绝不写库）',
    )
  }
  if (!hasExecute && hasConfirm) {
    throw new Error('安全护栏：--confirm-grant-100 必须与 --execute 同时传入')
  }

  return {
    dryRun: !hasExecute,
    execute: hasExecute,
    confirmed: hasExecute && hasConfirm,
  }
}

async function fetchAllUsers(payload: Payload): Promise<Array<{ id: string; status: string }>> {
  const users: Array<{ id: string; status: string }> = []
  let page = 1
  for (;;) {
    const res = await payload.find({
      collection: 'users',
      limit: 100,
      page,
      sort: 'createdAt',
      depth: 0,
      overrideAccess: true,
      select: { status: true },
    })
    for (const doc of res.docs) {
      users.push({
        id: String(doc.id),
        status: String((doc as { status?: string }).status ?? 'active'),
      })
    }
    if (!res.hasNextPage || res.docs.length === 0) break
    page += 1
  }
  return users
}

async function fetchClaimedLaunchBonusUsers(payload: Payload): Promise<{
  welcomeIds: Set<string>
  existingIds: Set<string>
}> {
  const welcomeIds = new Set<string>()
  const existingIds = new Set<string>()
  let page = 1
  for (;;) {
    const res = await payload.find({
      collection: 'ai-credit-ledger',
      where: {
        or: [
          { reason: { like: `${WELCOME_BONUS_LEDGER_REASON}%` } },
          { reason: { like: `${LAUNCH_EXISTING_BONUS_LEDGER_REASON}%` } },
        ],
      },
      limit: 200,
      page,
      depth: 0,
      overrideAccess: true,
      select: { user: true, reason: true },
    })
    for (const doc of res.docs) {
      const uid = relId((doc as { user?: unknown }).user)
      if (!uid) continue
      const kind = classifyLaunchBonusReason(String((doc as { reason?: string }).reason ?? ''))
      if (kind === WELCOME_BONUS_TASK_ID) {
        welcomeIds.add(uid)
      } else if (kind) {
        existingIds.add(uid)
      }
    }
    if (!res.hasNextPage || res.docs.length === 0) break
    page += 1
  }
  return { welcomeIds, existingIds }
}

export async function runGrantLaunchBonus(
  payload: Payload,
  opts: GrantLaunchBonusOptions,
  hooks?: { log?: (msg: string) => void; error?: (msg: string) => void },
): Promise<GrantLaunchBonusSummary> {
  if (opts.execute && !opts.confirmed) {
    throw new Error('安全护栏：缺少 --confirm-grant-100 确认参数，已中止写库')
  }

  const log = hooks?.log ?? ((msg: string) => payload.logger.info(`[grant-launch-bonus] ${msg}`))
  const logErr =
    hooks?.error ?? ((msg: string) => payload.logger.error(`[grant-launch-bonus] ${msg}`))
  const mode: 'dry-run' | 'execute' = opts.dryRun ? 'dry-run' : 'execute'

  log(
    `开始扫描（模式=${mode === 'dry-run' ? '只读空跑 --dry-run，绝不写库' : '正式补发 --execute --confirm-grant-100'}，幂等前缀=${LAUNCH_EXISTING_BONUS_PROMO_KEY}）`,
  )

  const [allUsers, { welcomeIds, existingIds }] = await Promise.all([
    fetchAllUsers(payload),
    fetchClaimedLaunchBonusUsers(payload),
  ])

  const activeUsers = allUsers.filter((u) => u.status === 'active')
  const disabledUsers = allUsers.length - activeUsers.length

  let alreadyClaimedWelcome = 0
  let alreadyClaimedExisting = 0
  let alreadyClaimedTotal = 0
  const eligibleUserIds: string[] = []

  for (const user of activeUsers) {
    const hasWelcome = welcomeIds.has(user.id)
    const hasExisting = existingIds.has(user.id)
    if (hasWelcome || hasExisting) {
      alreadyClaimedTotal += 1
      if (hasWelcome) alreadyClaimedWelcome += 1
      if (hasExisting) alreadyClaimedExisting += 1
    } else {
      eligibleUserIds.push(user.id)
    }
  }

  const eligibleCount = eligibleUserIds.length
  const pendingCredits = eligibleCount * LAUNCH_EXISTING_BONUS_CREDITS

  let grantedCount = 0
  let grantedCredits = 0
  let skippedDuringExecute = 0
  let failedCount = 0

  if (!opts.dryRun) {
    for (const userId of eligibleUserIds) {
      try {
        const res = await grantLaunchExistingBonusIfEligible(userId, { payload })
        if (res.granted) {
          grantedCount += 1
          grantedCredits += res.credits
        } else {
          skippedDuringExecute += 1
        }
      } catch (err) {
        failedCount += 1
        const msg = err instanceof Error ? err.message : String(err)
        logErr(`用户补发失败（已脱敏，序号=${failedCount}）：${msg}`)
      }
    }
  }

  const summary: GrantLaunchBonusSummary = {
    mode,
    promoKey: LAUNCH_EXISTING_BONUS_PROMO_KEY,
    creditsPerUser: LAUNCH_EXISTING_BONUS_CREDITS,
    totalUsers: allUsers.length,
    activeUsers: activeUsers.length,
    disabledUsers,
    alreadyClaimedTotal,
    alreadyClaimedWelcome,
    alreadyClaimedExisting,
    eligibleCount,
    pendingCredits,
    grantedCount,
    grantedCredits,
    skippedDuringExecute,
    failedCount,
  }

  log(
    [
      '脱敏统计摘要：',
      `模式=${summary.mode}`,
      `总用户数=${summary.totalUsers}`,
      `活跃用户数=${summary.activeUsers}`,
      `停用跳过数=${summary.disabledUsers}`,
      `已领取跳过数=${summary.alreadyClaimedTotal}（新用户欢迎礼=${summary.alreadyClaimedWelcome}，老用户回馈=${summary.alreadyClaimedExisting}）`,
      `本次待发放人数=${summary.eligibleCount}`,
      `预计发放积分=${summary.pendingCredits}`,
      `实际发放人数=${summary.grantedCount}`,
      `实际发放积分=${summary.grantedCredits}`,
      `执行期并发跳过=${summary.skippedDuringExecute}`,
      `失败数=${summary.failedCount}`,
    ].join(' | '),
  )

  if (summary.failedCount > 0) {
    throw new Error(
      `存量老用户补发存在 ${summary.failedCount} 条失败记录，请排查后重跑（已成功账号将自动幂等跳过）`,
    )
  }

  return summary
}

/** 只在被 `payload run` 直接执行时跑；被 Vitest import 时不触发。 */
async function main() {
  const argv = process.argv.slice(2)
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(
      [
        '存量老用户宣传上线回馈补发脚本（+100 赠送积分）',
        '用法：',
        '  只读空跑（默认）：payload run scripts/grant-launch-bonus-credits.ts --dry-run',
        '  正式补发落库：    payload run scripts/grant-launch-bonus-credits.ts --execute --confirm-grant-100',
      ].join('\n'),
    )
    process.exit(0)
  }

  const opts = parseGrantLaunchBonusArgs(argv)
  const configPath = path.resolve(
    process.env.PAYLOAD_CONFIG_PATH || 'src/payload.selfhost.config.ts',
  )
  const payload = await getPayload({ config: (await import(configPath)).default })
  if (payload.db.name !== 'postgres') {
    console.error(`当前连的是 ${payload.db.name}，不是 PostgreSQL，已停止。`)
    process.exit(1)
  }

  const summary = await runGrantLaunchBonus(payload, opts)
  console.log(JSON.stringify(summary, null, 2))
  process.exit(0)
}

const invokedDirectly = /grant-launch-bonus-credits\.(ts|js)$/.test(process.argv[1] ?? '')
if (invokedDirectly) {
  await main()
}
