import type { Access, CollectionConfig, FieldAccess } from 'payload'

import { cmsAdminOnly, isCmsAdmin, isMember, relId } from '@/lib/access'
import {
  INSTALL_CATEGORIES,
  INSTALL_CATEGORY_LABELS,
  INSTALL_ORDER_STATUSES,
  INSTALL_ORDER_STATUS_LABELS,
  PROCUREMENT_MODES,
  PROCUREMENT_MODE_LABELS,
  WARRANTY_PERIODS,
  WARRANTY_PERIOD_LABELS,
} from '@/lib/install-marketplace'

const ownerOrAdminRead: Access = ({ req }) => {
  if (isCmsAdmin(req)) return true
  if (isMember(req) && req.user) return { owner: { equals: req.user.id } }
  return false
}

const ownerOrAdminField: FieldAccess = ({ req, doc }) => {
  if (isCmsAdmin(req)) return true
  if (!isMember(req) || !req.user || !doc) return false
  return relId((doc as { owner?: unknown }).owner) === String(req.user.id)
}

/**
 * 业主自主出价安装调试需求单（Issue #787）。
 *
 * 隐私红线：
 * - `contactName` / `contactPhone` / `contactWechat` 严格字段级隔离（仅业主本人与 admin 可读）；
 * - 公开大厅与服务商只能通过服务端显式白名单 DTO 路由 `/api/install-hall` 读取，严禁直接放开 REST read。
 */
export const InstallOrders: CollectionConfig = {
  slug: 'install-orders',
  graphQL: false,
  lockDocuments: false,
  versions: false,
  authorship: false,
  labels: { singular: '安装调试需求单', plural: '安装调试需求单' },
  defaultSort: '-createdAt',
  admin: {
    useAsTitle: 'city',
    defaultColumns: [
      'city',
      'district',
      'budgetYuan',
      'procurementMode',
      'status',
      'pointCount',
      'owner',
      'createdAt',
    ],
    group: '装调撮合',
    description:
      '业主自主出价发布的安装调试需求单。contactName/contactPhone/contactWechat 仅平台管理员与业主本人可见，对服务商严格隐藏。',
  },
  access: {
    read: ownerOrAdminRead,
    // 全部创建/修改/删除经服务端校验路由或管理员后台执行，防止绕过归属校验与快照脱敏。
    create: cmsAdminOnly,
    update: cmsAdminOnly,
    delete: cmsAdminOnly,
  },
  fields: [
    {
      name: 'project',
      label: '关联项目',
      type: 'relationship',
      relationTo: 'projects',
      required: true,
      index: true,
    },
    {
      name: 'owner',
      label: '发布业主',
      type: 'relationship',
      relationTo: 'users',
      required: true,
      index: true,
    },
    {
      name: 'status',
      label: '撮合状态',
      type: 'select',
      required: true,
      defaultValue: 'open',
      index: true,
      options: INSTALL_ORDER_STATUSES.map((value) => ({
        value,
        label: INSTALL_ORDER_STATUS_LABELS[value],
      })),
    },
    {
      name: 'procurementMode',
      label: '设备采购方式',
      type: 'select',
      required: true,
      defaultValue: 'self_buy',
      index: true,
      options: PROCUREMENT_MODES.map((value) => ({
        value,
        label: PROCUREMENT_MODE_LABELS[value],
      })),
    },
    {
      name: 'installCategories',
      label: '需安装设备品类',
      type: 'select',
      hasMany: true,
      required: true,
      options: INSTALL_CATEGORIES.map((value) => ({
        value,
        label: INSTALL_CATEGORY_LABELS[value],
      })),
    },
    {
      name: 'includeFirstCommissioning',
      label: '含首次全屋调试与自动化',
      type: 'checkbox',
      defaultValue: true,
    },
    {
      name: 'warrantyPeriod',
      label: '期望售后质保周期',
      type: 'select',
      required: true,
      defaultValue: '1y',
      options: WARRANTY_PERIODS.map((value) => ({
        value,
        label: WARRANTY_PERIOD_LABELS[value],
      })),
    },
    {
      name: 'city',
      label: '省/市',
      type: 'text',
      required: true,
      maxLength: 32,
      index: true,
    },
    {
      name: 'district',
      label: '区/片区（不含门牌号）',
      type: 'text',
      required: true,
      maxLength: 40,
    },
    {
      name: 'areaSqm',
      label: '建筑面积（㎡）',
      type: 'number',
      min: 0,
    },
    {
      name: 'pointCount',
      label: '点位总数快照',
      type: 'number',
      required: true,
      defaultValue: 0,
      min: 0,
    },
    {
      name: 'categorySummary',
      label: '脱敏品类数量摘要',
      type: 'json',
      admin: { readOnly: true },
    },
    {
      name: 'maskedPointMapSnapshot',
      label: '脱敏 2D 点位几何快照',
      type: 'json',
      admin: {
        readOnly: true,
        description: '仅含墙框/房间名与设备类别相对坐标，不含图片链接、地址、业主信息或底价。',
      },
    },
    {
      name: 'budgetYuan',
      label: '业主心理出价（元）',
      type: 'number',
      required: true,
      min: 50,
      index: true,
    },
    {
      name: 'expectedSchedule',
      label: '期望进场时间',
      type: 'text',
      maxLength: 80,
    },
    {
      name: 'notes',
      label: '补充说明（勿填联系方式或门牌）',
      type: 'textarea',
      maxLength: 800,
    },
    {
      name: 'contactName',
      label: '业主称呼（仅平台可见）',
      type: 'text',
      required: true,
      maxLength: 40,
      access: {
        read: ownerOrAdminField,
        update: ownerOrAdminField,
      },
      admin: { description: '严禁对外暴露，仅平台撮合与业主本人可见。' },
    },
    {
      name: 'contactPhone',
      label: '业主手机号（仅平台可见）',
      type: 'text',
      maxLength: 32,
      access: {
        read: ownerOrAdminField,
        update: ownerOrAdminField,
      },
      admin: { description: '严禁对外暴露，仅平台撮合与业主本人可见。' },
    },
    {
      name: 'contactWechat',
      label: '业主微信号（仅平台可见）',
      type: 'text',
      maxLength: 64,
      access: {
        read: ownerOrAdminField,
        update: ownerOrAdminField,
      },
      admin: { description: '严禁对外暴露，仅平台撮合与业主本人可见。' },
    },
  ],
  timestamps: true,
}
