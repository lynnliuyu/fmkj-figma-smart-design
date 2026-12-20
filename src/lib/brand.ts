/** 产品名称与页面标题。 */
export const APP_NAME = '繁梦空间'
/** 英文名（标识副标） */
export const APP_NAME_EN = 'Dream Space'
/** 公司名称（品牌标识与版权信息使用） */
export const COMPANY_NAME = '繁梦空间智能信息技术'
/** 网站 ICP 备案号（工信部备案链接与公开页脚展示使用；不渲染于打印稿与 3D iframe 内） */
export const ICP_FILING = '湘ICP备2026019710号-1'
/** 兼容别名，统一指向 ICP_FILING */
export const ICP_FILING_NUMBER = ICP_FILING
/** 工信部备案查询官网链接 */
export const ICP_FILING_URL = 'https://beian.miit.gov.cn/'
export const APP_TAGLINE = '全屋智能自己规划'
export const APP_DESCRIPTION =
  '上传你家户型图，免费画 2D 智能点位图、避坑体检、算清预算与水电参考图，新用户免费体验 1 次 3D 智能实景。'

export const pageTitle = (title: string) => `${title} · ${APP_NAME} ${APP_TAGLINE}`

/** 侧边栏字标：拉丁字母取前两个（FMKJ → FM），中文取第一个字。 */
export function brandInitials(name: string) {
  const trimmed = name.trim()
  const latin = trimmed.match(/^[A-Za-z]+/)?.[0]
  if (latin) return latin.slice(0, 2).toUpperCase()
  return trimmed.slice(0, 1) || 'FM'
}
