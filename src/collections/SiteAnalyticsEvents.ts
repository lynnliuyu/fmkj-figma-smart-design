import type { CollectionConfig } from 'payload'

import { cmsAdminOnly } from '@/lib/access'

export const ANALYTICS_EVENT_TYPES = [
  'pageview',
  'heartbeat',
  'download',
  'funnel',
  'client_error',
] as const

export type AnalyticsEventType = (typeof ANALYTICS_EVENT_TYPES)[number]

export const ANALYTICS_PLATFORMS = ['web', 'desktop-win', 'desktop-mac', 'mobile'] as const

export type AnalyticsPlatform = (typeof ANALYTICS_PLATFORMS)[number]

/**
 * 自家轻量匿名站点与客户端体验事件（仅增量建表，绝不存明文 IP / 邮箱 / 密码 / 手机号）。
 * 所有写入必须经由 POST /api/analytics/event 严格校验与限流后通过 Local API 落库。
 */
export const SiteAnalyticsEvents: CollectionConfig = {
  slug: 'site-analytics-events',
  graphQL: false,
  lockDocuments: false,
  versions: false,
  authorship: false,
  labels: { singular: '访问与体验事件', plural: '访问与体验事件' },
  defaultSort: '-createdAt',
  admin: {
    useAsTitle: 'eventType',
    defaultColumns: ['createdAt', 'eventType', 'path', 'platform', 'appVersion', 'user'],
    group: '运维排查',
    description:
      '前台自动上报的脱敏访问、在线心跳、下载、体验漏斗与前端异常日志（只读，不含明文 IP/邮箱/手机号）。',
  },
  access: {
    read: cmsAdminOnly,
    create: () => false,
    update: () => false,
    delete: cmsAdminOnly,
  },
  fields: [
    {
      name: 'eventType',
      label: '事件类型',
      type: 'select',
      required: true,
      index: true,
      options: [
        { label: '页面访问', value: 'pageview' },
        { label: '在线心跳', value: 'heartbeat' },
        { label: '客户端下载', value: 'download' },
        { label: '体验漏斗', value: 'funnel' },
        { label: '前端异常', value: 'client_error' },
      ],
      admin: { readOnly: true },
    },
    {
      name: 'path',
      label: '页面路径',
      type: 'text',
      required: true,
      maxLength: 240,
      index: true,
      admin: { readOnly: true },
    },
    {
      name: 'platform',
      label: '终端平台',
      type: 'select',
      required: true,
      defaultValue: 'web',
      index: true,
      options: [
        { label: '网页端', value: 'web' },
        { label: 'Windows 客户端', value: 'desktop-win' },
        { label: 'macOS 客户端', value: 'desktop-mac' },
        { label: '移动端', value: 'mobile' },
      ],
      admin: { readOnly: true },
    },
    {
      name: 'appVersion',
      label: '客户端版本',
      type: 'text',
      maxLength: 32,
      admin: { readOnly: true },
    },
    {
      name: 'visitorHash',
      label: '匿名访客标识',
      type: 'text',
      required: true,
      maxLength: 64,
      index: true,
      admin: { readOnly: true },
    },
    {
      name: 'user',
      label: '关联成员',
      type: 'relationship',
      relationTo: 'users',
      index: true,
      admin: { readOnly: true },
    },
    {
      name: 'meta',
      label: '脱敏扩展信息',
      type: 'json',
      admin: { readOnly: true },
    },
  ],
}
