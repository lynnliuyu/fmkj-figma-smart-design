/**
 * 业主 5 步规划台与安装调试发单共享常量（与 src/lib/owner-planner.ts 与 src/lib/install-marketplace.ts 口径一致）。
 * 严禁任何假商品、假 SKU（REF-*）或硬编码假价格。
 */

const ADVISOR_WECHAT = '智能玩家-L宇'
const TWIN3D_HINT = '3D 实景：首单免费体验 1 次，第 2 次起 ¥9.9 / 次'
const ADVISOR_REVIEW_HINT = '建议花 ¥20 请专属顾问 1 对 1 审方案、改报价'

const DEFAULT_MODULES = {
  lightingMode: 'no_main_light',
  securityCamera: true,
  wholeHomeWifi: true,
  electricCurtain: true,
  smartLock: true,
  sensors: true,
  ecosystem: 'mijia',
}

const LIGHTING_OPTIONS = [
  { key: 'no_main_light', label: '无主灯方案', subtitle: '射灯 + 磁吸轨道 + 氛围灯带' },
  { key: 'main_light', label: '有主灯方案', subtitle: '智能吸顶主灯 + 基础辅光' },
]

const MODULE_TOGGLES = [
  { key: 'securityCamera', label: '安防监控' },
  { key: 'wholeHomeWifi', label: '全屋 Wi-Fi' },
  { key: 'electricCurtain', label: '电动窗帘' },
  { key: 'smartLock', label: '智能门锁' },
  { key: 'sensors', label: '传感安防' },
]

const ECOSYSTEM_OPTIONS = [
  { key: 'mijia', label: '米家' },
  { key: 'aqara', label: 'Aqara' },
  { key: 'apple', label: 'Apple Home' },
  { key: 'harmony', label: '华为鸿蒙' },
]

const LAYER_LABELS = {
  all: '全部',
  lighting: '照明',
  switch: '开关',
  camera: '监控',
  wifi: 'Wi-Fi',
  curtain: '窗帘',
  lock: '门锁',
  sensor: '传感',
  gateway: '网关',
}

const MODULE_COLORS = {
  lighting: '#d97706',
  switch: '#2563eb',
  camera: '#dc2626',
  wifi: '#0d9488',
  curtain: '#10b981',
  lock: '#18181b',
  sensor: '#7c3aed',
  gateway: '#0284c7',
}

const PROCUREMENT_OPTIONS = [
  { key: 'self_buy', label: '设备自购', desc: '业主按清单自购，师傅仅负责安装调试' },
  { key: 'full_managed', label: '全托管代买', desc: '服务商统一采买、安装与全流程调试' },
]

const INSTALL_CATEGORY_OPTIONS = [
  { key: 'switches', label: '智能开关' },
  { key: 'lighting', label: '灯具射灯' },
  { key: 'light_strips', label: '灯带' },
  { key: 'curtain_tracks', label: '窗帘轨道' },
  { key: 'cameras', label: '摄像头' },
  { key: 'sensors', label: '传感器' },
  { key: 'locks', label: '智能门锁' },
  { key: 'panels', label: '中控屏' },
  { key: 'network', label: '网关路由' },
  { key: 'other', label: '其他' },
]

const WARRANTY_OPTIONS = [
  { key: 'none', label: '无额外售后' },
  { key: '6m', label: '半年质保' },
  { key: '1y', label: '1 年质保' },
  { key: '2y', label: '2 年质保' },
]

const ORDER_STATUS_LABELS = {
  open: '招募接单中',
  matched: '已撮合匹配',
  in_progress: '安装施工中',
  completed: '已完成验收',
  closed: '已关闭',
}

function formatYuan(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return '待选型'
  return '¥' + Math.round(n).toLocaleString('zh-CN')
}

function copyAdvisorWechat() {
  wx.setClipboardData({
    data: ADVISOR_WECHAT,
    success: () => wx.showToast({ title: '已复制微信号：' + ADVISOR_WECHAT, icon: 'none' }),
  })
}

module.exports = {
  ADVISOR_WECHAT,
  TWIN3D_HINT,
  ADVISOR_REVIEW_HINT,
  DEFAULT_MODULES,
  LIGHTING_OPTIONS,
  MODULE_TOGGLES,
  ECOSYSTEM_OPTIONS,
  LAYER_LABELS,
  MODULE_COLORS,
  PROCUREMENT_OPTIONS,
  INSTALL_CATEGORY_OPTIONS,
  WARRANTY_OPTIONS,
  ORDER_STATUS_LABELS,
  formatYuan,
  copyAdvisorWechat,
}
