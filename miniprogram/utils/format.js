const pad = (n) => (n < 10 ? '0' + n : String(n))

/** ¥12,345 / ¥12,345.50（整数不显示小数） */
function yuan(n, digits) {
  const v = Number(n) || 0
  const d = digits === undefined ? (Number.isInteger(v) ? 0 : 2) : digits
  const parts = Math.abs(v).toFixed(d).split('.')
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return (v < 0 ? '-¥' : '¥') + parts.join('.')
}

/**
 * 费用的三种状态（#228 / #242 共用唯一判定，避免两处各写一套文案而分叉）：
 *  - all-priced：全部设备都有参考价 → budget 就是全包价
 *  - mixed：部分设备有价、另有待查价 → budget 含已定价设备费，但缺一部分
 *  - labour-only：所有设备都待查价 → budget 只有人工费
 * budget 本身是 totals.total = 设备小计 + 安装合计，所以只有 labour-only 才能叫「人工费」。
 */
function feeKind(equipment, pendingCount) {
  if (!(Number(pendingCount) > 0)) return 'all-priced'
  return Number(equipment) > 0 ? 'mixed' : 'labour-only'
}

/**
 * 费用区展示（#228）：设备缺参考价时，设备费不能写成 ¥0，纯人工费也不能叫「合计」。
 * 只决定文案；金额仍来自 pricing，不参与计价，也不回填任何内部售价。
 */
function feeView(pricing) {
  const p = pricing || {}
  const totals = p.totals || {}
  const pendingCount = (p.pendingPrice || []).length
  const equipment = Number(totals.equipment) || 0
  const total = Number(totals.total) || 0
  const kind = feeKind(equipment, pendingCount)
  if (kind === 'all-priced') {
    return {
      hasPending: false,
      pendingCount: 0,
      kind,
      equipmentText: yuan(equipment),
      totalLabel: '合计',
      totalText: yuan(total),
      notice: '',
    }
  }
  return {
    hasPending: true,
    pendingCount,
    kind,
    // 缺价时设备费一行本身就说明「待报价」，不再显示 ¥0
    equipmentText:
      equipment > 0
        ? `${yuan(equipment)}（另有 ${pendingCount} 类待报价）`
        : `待报价（${pendingCount} 类设备需现场核价）`,
    totalLabel: kind === 'mixed' ? '合计（不含待查价设备）' : '人工费合计',
    totalText: yuan(total),
    notice:
      kind === 'mixed'
        ? '合计不含待查价设备，补齐参考价后自动更新。'
        : '以上为安装调试费，设备费需现场核价后补齐。',
  }
}

/**
 * 业主版「我的方案」卡片的一行摘要（#242）：
 * - community 为空时不能留前导「 · 」
 * - 预算文案必须和 feeView 同源：budget 是 totals.total，含已定价设备费，
 *   所以只有 labour-only 才能叫「人工费约」；mixed 要叫「合计约」（2026-12-01 独立验收发现
 *   旧实现把 mixed 也写成「人工费约」，把 1.87 万说成人工费，比原 bug 更误导）。
 */
function planMetaText(community, budget, pendingCount, equipment) {
  const parts = []
  const name = String(community || '').trim()
  if (name) parts.push(name)
  if (budget !== null && budget !== undefined && budget !== '') {
    const amount = yuan(Number(budget) || 0)
    const kind = feeKind(equipment, pendingCount)
    if (kind === 'labour-only') parts.push(`人工费约 ${amount}（不含待查价设备）`)
    else if (kind === 'mixed') parts.push(`合计约 ${amount}（不含待查价设备）`)
    else parts.push(`预算约 ${amount}`)
  }
  return parts.join(' · ')
}

function date(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

function dateTime(iso) {
  const day = date(iso)
  if (day === '—') return day
  const d = new Date(iso)
  return day + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

function relTime(iso) {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  const diff = (Date.now() - t) / 1000
  if (diff < 60) return '刚刚'
  if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前'
  if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前'
  if (diff < 86400 * 7) return Math.floor(diff / 86400) + ' 天前'
  return date(iso)
}

const quoteBadge = (status) => (status === 'accepted' ? 'badge-success' : status === 'sent' ? 'badge-warning' : '')
const contractBadge = (status) => (status === 'signed' ? 'badge-success' : 'badge-warning')

module.exports = { yuan, date, dateTime, relTime, quoteBadge, contractBadge, pad, feeView, feeKind, planMetaText }
