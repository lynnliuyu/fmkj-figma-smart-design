import type { CollectionConfig } from 'payload'

import { cmsAdminOnly, isAdminField } from '@/lib/access'
import { INSTALL_BID_STATUSES, INSTALL_BID_STATUS_LABELS } from '@/lib/install-marketplace'

/**
 * 合作服务商接单报名记录（Issue #787）。
 *
 * 权限红线：
 * - `platformFeeYuan`（平台合作手续费）严格仅平台管理员可读写，严禁泄露给业主、服务商或游客；
 * - 撮合状态 `status`（`submitted -> shortlisted -> selected / rejected`）仅管理员可改；
 * - 业主与服务商通过服务端显式白名单 DTO 路由读取自身脱敏视图。
 */
export const InstallBids: CollectionConfig = {
  slug: 'install-bids',
  graphQL: false,
  lockDocuments: false,
  versions: false,
  authorship: false,
  labels: { singular: '接单报名', plural: '接单报名' },
  defaultSort: '-createdAt',
  indexes: [{ fields: ['order', 'partner'], unique: true }],
  admin: {
    useAsTitle: 'proposedPriceYuan',
    defaultColumns: [
      'order',
      'partner',
      'proposedPriceYuan',
      'canFullManaged',
      'status',
      'platformFeeYuan',
      'createdAt',
    ],
    group: '装调撮合',
    description:
      '合作服务商对需求单的应标意向。platformFeeYuan 仅平台管理员可见与维护；撮合成功后可将 status 改为 selected 并同步更新需求单状态。',
  },
  access: {
    read: cmsAdminOnly,
    create: cmsAdminOnly,
    update: cmsAdminOnly,
    delete: cmsAdminOnly,
  },
  fields: [
    {
      name: 'order',
      label: '需求单',
      type: 'relationship',
      relationTo: 'install-orders',
      required: true,
      index: true,
    },
    {
      name: 'partner',
      label: '报名服务商',
      type: 'relationship',
      relationTo: 'service-partners',
      required: true,
      index: true,
    },
    {
      name: 'proposedPriceYuan',
      label: '服务商报价（元）',
      type: 'number',
      required: true,
      min: 50,
    },
    {
      name: 'canFullManaged',
      label: '支持全托管代买',
      type: 'checkbox',
      defaultValue: false,
    },
    {
      name: 'message',
      label: '服务承诺与可进场排期',
      type: 'textarea',
      maxLength: 600,
    },
    {
      name: 'status',
      label: '应标状态',
      type: 'select',
      required: true,
      defaultValue: 'submitted',
      index: true,
      options: INSTALL_BID_STATUSES.map((value) => ({
        value,
        label: INSTALL_BID_STATUS_LABELS[value],
      })),
      access: {
        create: isAdminField,
        update: isAdminField,
      },
    },
    {
      name: 'platformFeeYuan',
      label: '平台合作手续费（元 · 仅管理员）',
      type: 'number',
      min: 0,
      access: {
        read: isAdminField,
        create: isAdminField,
        update: isAdminField,
      },
      admin: { description: '仅平台后台管理员可见与记录，绝不透传给业主或服务商。' },
    },
  ],
  timestamps: true,
}
