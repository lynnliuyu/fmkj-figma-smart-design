import type { Access, CollectionConfig } from 'payload'

import { isMember } from '@/lib/access'
import { isMcpKeyOperation } from '@/lib/mcp-key-access'

const manageOwnKeys: Access = ({ req }) =>
  isMcpKeyOperation(req.context, 'manage') && isMember(req) && req.user
    ? { user: { equals: req.user.id } }
    : false

export const McpApiKeys: CollectionConfig = {
  slug: 'mcp-api-keys',
  graphQL: false,
  lockDocuments: false,
  versions: false,
  authorship: false,
  admin: { hidden: true },
  access: {
    read: (args) => {
      const { context } = args.req
      const target = context?.mcpKeyTarget as { hash?: string } | undefined
      if (isMcpKeyOperation(context, 'authenticate') && target?.hash) {
        return { and: [{ keyHash: { equals: target.hash } }, { revokedAt: { exists: false } }] }
      }
      return manageOwnKeys(args)
    },
    create: ({ req }) => isMcpKeyOperation(req.context, 'manage') && isMember(req),
    update: (args) =>
      isMcpKeyOperation(args.req.context, 'touch') && isMember(args.req) && args.req.user
        ? { and: [{ user: { equals: args.req.user.id } }, { revokedAt: { exists: false } }] }
        : manageOwnKeys(args),
    delete: () => false,
  },
  hooks: {
    beforeValidate: [
      ({ data, operation, req }) => {
        if (operation === 'create' && data && isMcpKeyOperation(req.context, 'manage')) {
          data.user = req.user?.id
        }
        return data
      },
    ],
  },
  fields: [
    {
      name: 'keyHash',
      type: 'text',
      required: true,
      unique: true,
      hidden: true,
      validate: (value: string | null | undefined) =>
        /^[a-f0-9]{64}$/.test(value ?? '') || '密钥哈希格式无效',
      access: {
        read: () => false,
        update: () => false,
      },
    },
    { name: 'prefix', type: 'text', required: true, access: { update: () => false } },
    {
      name: 'user',
      type: 'relationship',
      relationTo: 'users',
      index: true,
      access: { update: () => false },
    },
    {
      name: 'scope',
      type: 'select',
      required: true,
      options: ['read', 'read_write'],
      access: { update: () => false },
    },
    {
      name: 'revokedAt',
      type: 'date',
      access: {
        create: () => false,
        update: ({ req }) => isMcpKeyOperation(req.context, 'manage'),
      },
    },
    {
      name: 'lastUsedAt',
      type: 'date',
      access: { create: () => false, update: ({ req }) => isMcpKeyOperation(req.context, 'touch') },
    },
  ],
}
