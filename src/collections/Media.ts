import { APIError, type CollectionConfig, type Where } from 'payload'

import { isCmsAdmin, isMember } from '@/lib/access'
import { CACHE_TAGS, expireOnChange, expireOnDelete } from '@/lib/cache-tags'
import {
  canReadMcpFloorFile,
  MCP_FLOOR_PREFIX,
  MCP_FLOOR_PROJECT_CONTEXT,
  mcpFloorFilenameProject,
} from '@/lib/mcp-floor-media'
import { revalidateTemplatePages } from '@/lib/revalidate-templates'

import { createFolderField, createTagField } from 'payload'

const publicMedia: Where = {
  or: [{ filename: { exists: false } }, { filename: { not_like: MCP_FLOOR_PREFIX } }],
}

export const Media: CollectionConfig = {
  slug: 'media',
  access: {
    create: ({ req }) =>
      isCmsAdmin(req) ||
      (isMember(req) && typeof req.context?.[MCP_FLOOR_PROJECT_CONTEXT] === 'string'),
    // 允许单文件下载（/api/media/file/:filename）与按 ID 读取，禁止未登录匿名请求直接列举 /api/media 全部媒体列表
    read: ({ req, id }) => {
      if (isCmsAdmin(req)) return true
      const filename = req.routeParams?.filename
      const projectId = typeof filename === 'string' ? mcpFloorFilenameProject(filename) : null
      if (projectId) return canReadMcpFloorFile(req, projectId)
      const scopedProject = req.context?.[MCP_FLOOR_PROJECT_CONTEXT]
      if (typeof scopedProject === 'string' && isMember(req))
        return { or: [publicMedia, { filename: { like: MCP_FLOOR_PREFIX + scopedProject + '-' } }] }
      return isMember(req) || id || filename ? publicMedia : false
    },
    update: ({ req }) => isCmsAdmin(req) || (req.user ? publicMedia : false),
    delete: ({ req }) => isCmsAdmin(req) || (req.user ? publicMedia : false),
  },
  hooks: {
    beforeChange: [
      ({ data, req }) => {
        const projectId =
          typeof data.filename === 'string' ? mcpFloorFilenameProject(data.filename) : null
        if (projectId && req.context?.[MCP_FLOOR_PROJECT_CONTEXT] !== projectId)
          throw new APIError('此图纸文件名由项目管理', 403)
        return data
      },
    ],
    afterChange: [
      expireOnChange(CACHE_TAGS.catalog),
      // 替换已有图片（模板封面、场景图片）时刷新公开模板库；新上传的图片还没被引用，不需要刷新
      ({ doc, operation }) => {
        if (operation === 'update') revalidateTemplatePages('all')
        return doc
      },
    ],
    afterDelete: [
      expireOnDelete(CACHE_TAGS.catalog),
      ({ doc }) => {
        revalidateTemplatePages('all')
        return doc
      },
    ],
  },
  fields: [
    {
      name: 'alt',
      type: 'text',
      required: true,
    },
    createFolderField({ relationTo: 'folders' }),
    createTagField({ relationTo: 'tags' }),
  ],
  upload: true,
}
