import type { Access, CollectionConfig, FieldAccess } from 'payload'

import { cmsAdminOnly, isAdminField, isCmsAdmin, isMember, relId } from '@/lib/access'
import {
  INSTALL_CATEGORIES,
  INSTALL_CATEGORY_LABELS,
  PARTNER_APPROVAL_LABELS,
  PARTNER_APPROVAL_STATUSES,
  PARTNER_ECOSYSTEMS,
  PARTNER_ECOSYSTEM_LABELS,
} from '@/lib/install-marketplace'

const selfOrAdminRead: Access = ({ req }) => {
  if (isCmsAdmin(req)) return true
  if (isMember(req) && req.user) return { user: { equals: req.user.id } }
  return false
}

const selfOrAdminField: FieldAccess = ({ req, doc }) => {
  if (isCmsAdmin(req)) return true
  if (!isMember(req) || !req.user || !doc) return false
  return relId((doc as { user?: unknown }).user) === String(req.user.id)
}

/**
 * 合作安装调试服务商入驻与审核集合（Issue #787）。
 *
 * 权限红线：
 * - `approvalStatus` 仅管理员可写（客户端传参自批 `approved` 一律被服务端丢弃）；
 * - 联系方式仅服务商本人与管理员可读。
 */
export const ServicePartners: CollectionConfig = {
  slug: 'service-partners',
  graphQL: false,
  lockDocuments: false,
  versions: false,
  authorship: false,
  labels: { singular: '合作服务商', plural: '合作服务商' },
  defaultSort: '-createdAt',
  admin: {
    useAsTitle: 'companyOrName',
    defaultColumns: [
      'companyOrName',
      'approvalStatus',
      'cityList',
      'ecosystems',
      'experienceYears',
      'contactPhone',
      'createdAt',
    ],
    group: '装调撮合',
    description:
      '审核合作安装调试服务商。将 approvalStatus 改为 approved 后，该服务商即可查看脱敏大厅 2D 几何图并发起应标。',
  },
  access: {
    read: selfOrAdminRead,
    create: cmsAdminOnly,
    update: cmsAdminOnly,
    delete: cmsAdminOnly,
  },
  fields: [
    {
      name: 'user',
      label: '关联账号',
      type: 'relationship',
      relationTo: 'users',
      unique: true,
      index: true,
    },
    {
      name: 'companyOrName',
      label: '师傅 / 团队名称',
      type: 'text',
      required: true,
      maxLength: 60,
    },
    {
      name: 'cityList',
      label: '覆盖城市',
      type: 'json',
      required: true,
      admin: { description: '字符串数组，如 ["上海","苏州","杭州"]' },
    },
    {
      name: 'ecosystems',
      label: '擅长生态',
      type: 'select',
      hasMany: true,
      required: true,
      options: PARTNER_ECOSYSTEMS.map((value) => ({
        value,
        label: PARTNER_ECOSYSTEM_LABELS[value],
      })),
    },
    {
      name: 'experienceYears',
      label: '从业年限（年）',
      type: 'number',
      min: 0,
      max: 60,
    },
    {
      name: 'serviceScopes',
      label: '可承接设备品类',
      type: 'select',
      hasMany: true,
      options: INSTALL_CATEGORIES.map((value) => ({
        value,
        label: INSTALL_CATEGORY_LABELS[value],
      })),
    },
    {
      name: 'contactPhone',
      label: '服务商手机号（仅本人与平台可见）',
      type: 'text',
      maxLength: 32,
      access: {
        read: selfOrAdminField,
        update: selfOrAdminField,
      },
    },
    {
      name: 'contactWechat',
      label: '服务商微信号（仅本人与平台可见）',
      type: 'text',
      maxLength: 64,
      access: {
        read: selfOrAdminField,
        update: selfOrAdminField,
      },
    },
    {
      name: 'intro',
      label: '服务优势与案例简介',
      type: 'textarea',
      maxLength: 800,
    },
    {
      name: 'approvalStatus',
      label: '审核状态',
      type: 'select',
      required: true,
      defaultValue: 'pending',
      index: true,
      options: PARTNER_APPROVAL_STATUSES.map((value) => ({
        value,
        label: PARTNER_APPROVAL_LABELS[value],
      })),
      access: {
        read: selfOrAdminField,
        create: isAdminField,
        update: isAdminField,
      },
      admin: { description: '仅平台管理员可修改。approved 后方可应标接单。' },
    },
  ],
  timestamps: true,
}
