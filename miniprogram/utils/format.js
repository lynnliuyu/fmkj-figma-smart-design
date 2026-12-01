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
 * 费用区展示（#228）：设备缺参考价时，设备费不能写成 ¥0，纯人工费也不能叫「合计」。
 * 只决定文案；金额仍来自 pricing，不参与计价，也不回填任何内部售价。
 */
function feeView(pricing) {
  const p = pricing || {}
  const totals = p.totals || {}
  const pendingCount = (p.pendingPrice || []).length
  const equipment = Number(totals.equipment) || 0
  const total = Number(totals.total) || 0
  if (!pendingCount) {
    return {
      hasPending: false,
      pendingCount: 0,
      equipmentText: yuan(equipment),
      totalLabel: '合计',
      totalText: yuan(total),
      notice: '',
    }
  }
  return {
    hasPending: true,
    pendingCount,
    // 缺价时设备费一行本身就说明「待报价」，不再显示 ¥0
    equipmentText:
      equipment > 0
        ? `${yuan(equipment)}（另有 ${pendingCount} 类待报价）`
        : `待报价（${pendingCount} 类设备需现场核价）`,
    totalLabel: equipment > 0 ? '合计（不含待查价设备）' : '人工费合计',
    totalText: yuan(total),
    notice:
      equipment > 0
        ? '合计不含待查价设备，补齐参考价后自动更新。'
        : '以上为安装调试费，设备费需现场核价后补齐。',
  }
}

/**
 * 业主版「我的方案」卡片的一行摘要（#242）：
 * - community 为空时不能留前导「 · 」
 * - 有预算时标明是不是只含人工费，避免再被读成全包价
 */
function planMetaText(community, budget, pendingCount) {
  const parts = []
  const name = String(community || '').trim()
  if (name) parts.push(name)
  if (budget !== null && budget !== undefined && budget !== '') {
    const amount = yuan(Number(budget) || 0)
    parts.push(Number(pendingCount) > 0 ? `人工费约 ${amount}（不含待查价设备）` : `预算约 ${amount}`)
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

module.exports = { yuan, date, dateTime, relTime, quoteBadge, contractBadge, pad, feeView, planMetaText }
