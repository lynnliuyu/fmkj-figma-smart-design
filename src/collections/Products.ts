import type { CollectionConfig } from 'payload'

import { CACHE_TAGS, expireOnChange, expireOnDelete } from '@/lib/cache-tags'
import { categoryOfType, DEVICE_TYPE_OPTIONS, isDeviceType } from '@/lib/device-types'

import { cmsAdminOnly, cmsAdminOrMember, isAdminField } from '@/lib/access'
import { isValidJdItemId, isValidJdSku, isValidJdUrl, resolveJdFields } from '@/lib/product-jd'
import {
  isValidTbItemId,
  isValidTbTpwd,
  isValidTbUrl,
  normalizeTbTpwd,
  resolveTbFields,
} from '@/lib/product-tb'
import { PRODUCT_PLATFORMS } from '@/lib/product-platforms'

// 适用生态字典的唯一来源在 lib（服务端校验与单测共用），这里继续导出以兼容既有引用。
export { PRODUCT_PLATFORMS }

export const Products: CollectionConfig = {
  slug: 'products',
  graphQL: false,
  labels: { singular: '产品', plural: '产品' },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'sku', 'brand', 'deviceType', 'price', 'status'],
    group: '产品与模板',
  },
  defaultSort: 'name',
  // 所有常规字段成员可查看与新增/改价（2026-11-13 owner 批准），删除仅允许后台 CMS 管理员；
  // 内部 cost 字段仅管理员可读写，不向普通成员及接口开放（#349）。
  access: {
    read: cmsAdminOrMember,
    create: cmsAdminOrMember,
    update: cmsAdminOrMember,
    delete: cmsAdminOnly,
  },
  hooks: {
    beforeValidate: [
      // 分类由设备类型自动带出，保证产品库只有字典里的 11 个类别；
      // 京东商品编号 / 链接也在这里归一（后台表单与抽屉快捷编辑走同一条路径）：
      // 粘贴完整商品链接会抽出纯数字编号，只填编号会补出标准商品链接。
      async ({ data, originalDoc, req }) => {
        if (!data) return data
        const rawSku = data.jdSkuId === undefined ? originalDoc?.jdSkuId : data.jdSkuId
        const rawUrl = data.jdUrl === undefined ? originalDoc?.jdUrl : data.jdUrl
        if (rawSku || rawUrl) {
          const jd = resolveJdFields(rawSku, rawUrl)
          if (jd.ok) {
            data.jdSkuId = jd.jdSkuId
            data.jdUrl = jd.jdUrl
          }
        }
        const rawTbItemId = data.tbItemId === undefined ? originalDoc?.tbItemId : data.tbItemId
        const rawTbUrl = data.tbUrl === undefined ? originalDoc?.tbUrl : data.tbUrl
        if (rawTbItemId || rawTbUrl) {
          const tb = resolveTbFields(rawTbItemId, rawTbUrl)
          if (tb.ok) {
            data.tbItemId = tb.tbItemId
            data.tbUrl = tb.tbUrl
          }
        }
        if (data.tbTpwd !== undefined) {
          const normalizedTpwd = normalizeTbTpwd(data.tbTpwd)
          if (normalizedTpwd !== null || data.tbTpwd === '' || data.tbTpwd === null) {
            data.tbTpwd = normalizedTpwd
          }
        }
        const type = data.deviceType ?? originalDoc?.deviceType
        const slug = categoryOfType(type)?.slug
        if (!slug) return data
        const found = await req.payload.find({
          collection: 'categories',
          where: { slug: { equals: slug } },
          limit: 1,
          depth: 0,
          overrideAccess: true,
          req,
          select: { slug: true },
        })
        if (found.docs[0]) data.category = found.docs[0].id
        return data
      },
    ],
    afterChange: [expireOnChange(CACHE_TAGS.catalog)],
    afterDelete: [expireOnDelete(CACHE_TAGS.catalog)],
  },
  fields: [
    { name: 'name', label: '产品名称', type: 'text', required: true },
    {
      name: 'shortName',
      label: '短名',
      type: 'text',
      maxLength: 24,
      admin: {
        description:
          '选填，只用于报价列表、手机端等空间有限的地方（如「易来 T2 开关」）。产品名称仍是正式名称，会出现在打印报价单、合同和导出文件里；留空则列表直接显示产品名称。',
      },
    },
    { name: 'sku', label: '型号 / SKU', type: 'text', required: true, unique: true, index: true },
    {
      name: 'deviceType',
      label: '设备类型 *',
      type: 'select',
      index: true,
      options: DEVICE_TYPE_OPTIONS,
      // 必填由校验保证（数据库列保持可空，兼容整理前的存量数据）
      validate: (value: unknown) => (isDeviceType(value) ? true : '请选择设备类型'),
      admin: { description: '点位图和报价按设备类型匹配产品；分类会根据设备类型自动设置。' },
    },
    {
      type: 'row',
      fields: [
        {
          name: 'brand',
          label: '品牌',
          type: 'relationship',
          relationTo: 'brands',
          required: true,
        },
        {
          name: 'category',
          label: '分类（自动）',
          type: 'relationship',
          relationTo: 'categories',
          admin: { readOnly: true },
        },
      ],
    },
    {
      name: 'platforms',
      label: '适用平台',
      type: 'select',
      hasMany: true,
      options: PRODUCT_PLATFORMS.map((value) => ({ label: value, value })),
    },
    { name: 'image', label: '产品图片', type: 'upload', relationTo: 'media' },
    { name: 'description', label: '产品说明', type: 'textarea' },
    {
      type: 'row',
      fields: [
        { name: 'price', label: '售价（元）', type: 'number', required: true, min: 0 },
        {
          name: 'cost',
          label: '成本（元）',
          type: 'number',
          min: 0,
          access: { read: isAdminField, create: isAdminField, update: isAdminField },
        },
        { name: 'unit', label: '单位', type: 'text', required: true, defaultValue: '个' },
        { name: 'stock', label: '库存', type: 'number', min: 0, defaultValue: 0 },
      ],
    },
    // ── 价格参考（issue #195）────────────────────────────────────────
    // 京东/天猫到手价只写到这里，**绝不自动改写 price（对外售价）**。
    // 三者一起构成「参考价 + 来源 + 核对时间」，人工确认后才可能由人改 price。
    {
      type: 'collapsible',
      label: '价格参考（京东/天猫到手价，不自动改售价）',
      admin: { initCollapsed: true },
      fields: [
        {
          name: 'marketPrice',
          label: '参考价（到手价，元）',
          type: 'number',
          min: 0,
          admin: {
            description: '抓取或人工录入的电商到手价；留空表示未核对。不会写进对外售价。',
          },
        },
        {
          name: 'priceSource',
          label: '来源链接',
          type: 'text',
          admin: { description: '商品页 URL（京东自营 / 天猫官方旗舰店）。' },
        },
        {
          name: 'priceCheckedAt',
          label: '核对时间',
          type: 'date',
          admin: { description: '写入参考价的时间；留空表示未核对。' },
        },
      ],
    },
    // ── 京东商品信息（issue #297 预留，纯增量可空列）──────────────────
    // 现在只做人工录入与展示；后续接京东接口时用它自动拉图拉价，
    // `jdPriceSyncedAt` 由同步任务写入（后台与快捷编辑都只读）。
    {
      type: 'collapsible',
      label: '京东商品（为后续自动拉图 / 拉价预留）',
      admin: { initCollapsed: true },
      fields: [
        {
          name: 'jdSkuId',
          label: '京东商品编号',
          type: 'text',
          index: true,
          access: {
            read: isAdminField,
            create: isAdminField,
            update: isAdminField,
          },
          validate: (value: unknown) =>
            isValidJdSku(value) || '京东商品编号只能是 5~20 位数字，或直接粘贴京东商品链接',
          admin: {
            description:
              '纯数字商品号（如 100012345678）。直接粘贴 https://item.jd.com/100012345678.html 会自动提取编号并补出链接。',
          },
        },
        {
          name: 'jdUrl',
          label: '京东商品链接',
          type: 'text',
          access: {
            read: isAdminField,
            create: isAdminField,
            update: isAdminField,
          },
          validate: (value: unknown) =>
            isValidJdUrl(value) || '只能填写 https://*.jd.com 的京东商品链接',
          admin: { description: '只接受 https://*.jd.com 的链接；留空时按商品编号自动生成。' },
        },
        {
          name: 'jdPriceSyncedAt',
          label: '京东价格同步时间',
          type: 'date',
          admin: {
            readOnly: true,
            description: '接京东接口后由同步任务自动写入；人工录入不影响对外售价。',
          },
        },
        {
          name: 'jdItemId',
          label: '联盟专属商品 ID（仅管理员）',
          type: 'text',
          index: true,
          access: {
            read: isAdminField,
            create: isAdminField,
            update: isAdminField,
          },
          validate: (value: unknown) =>
            isValidJdItemId(value) || '联盟 itemId 格式无效（仅允许 4~128 位字母、数字、-、_）',
          admin: {
            description: '2024-12 起京东联盟推广与大图拉取使用的专属 itemId；普通成员不可读写。',
          },
        },
        {
          name: 'jdAffiliateUrl',
          label: '私有跳转链接（仅管理员）',
          type: 'text',
          access: {
            read: isAdminField,
            create: isAdminField,
            update: isAdminField,
          },
          validate: (value: unknown) => isValidJdUrl(value) || '只能填写 https://*.jd.com 的链接',
          admin: {
            description: '仅系统管理员与 /go/p/[id] 服务端跳转可见，绝不出现在成员或业主响应中。',
          },
        },
      ],
    },
    {
      type: 'collapsible',
      label: '淘宝商品与淘口令推广（仅管理员）',
      admin: { initCollapsed: true },
      fields: [
        {
          name: 'tbItemId',
          label: '淘宝/天猫商品 ID（仅管理员）',
          type: 'text',
          index: true,
          access: {
            read: isAdminField,
            create: isAdminField,
            update: isAdminField,
          },
          validate: (value: unknown) =>
            isValidTbItemId(value) ||
            '须为 5~24 位纯数字商品 ID，或直接粘贴 item.taobao.com / detail.tmall.com 链接',
          admin: {
            description:
              '淘宝/天猫商品 ID（支持直接粘贴 item.taobao.com / detail.tmall.com 链接自动提取纯数字 ID）；仅管理员可读写。',
          },
        },
        {
          name: 'tbUrl',
          label: '淘宝商品 / 推广链接（仅管理员）',
          type: 'text',
          access: {
            read: isAdminField,
            create: isAdminField,
            update: isAdminField,
          },
          validate: (value: unknown) =>
            isValidTbUrl(value) ||
            '只允许 https:// 的 taobao.com / tmall.com / s.click.taobao.com / uland.taobao.com / m.tb.cn 白名单链接',
          admin: {
            description:
              '淘宝商品或官方推广链接（严格白名单域名校验）；仅管理员可见，绝不出现在对外响应中。',
          },
        },
        {
          name: 'tbTpwd',
          label: '淘口令文本（仅管理员）',
          type: 'text',
          access: {
            read: isAdminField,
            create: isAdminField,
            update: isAdminField,
          },
          validate: (value: unknown) =>
            isValidTbTpwd(value) || '淘口令须为 4~256 个字符且不可包含脚本或未授权外链',
          admin: {
            description:
              '淘口令文本（如 ￥xxxx￥），支持管理员手工录入或调用淘宝联盟接口生成；业主端仅按需复制，不提前下发。',
          },
        },
        {
          name: 'tbSyncedAt',
          label: '淘宝同步时间（仅管理员）',
          type: 'date',
          access: {
            read: isAdminField,
            create: isAdminField,
            update: isAdminField,
          },
          admin: {
            readOnly: true,
            description: '调用淘宝联盟同步或后台更新口令后写入的时间；不影响对外售价。',
          },
        },
      ],
    },
    { name: 'tags', label: '标签', type: 'text', hasMany: true },
    {
      name: 'status',
      label: '状态',
      type: 'select',
      required: true,
      defaultValue: 'active',
      options: [
        { label: '在售', value: 'active' },
        { label: '下架', value: 'inactive' },
      ],
      admin: { position: 'sidebar' },
    },
  ],
}
