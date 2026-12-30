import { describe, expect, it } from 'vitest'

import { AiConversations } from './AiConversations'

type BeforeChangeHook = (args: {
  data: Record<string, unknown>
  req: { user?: { id: string | number; collection?: string } | null }
  operation: 'create' | 'update'
  originalDoc?: Record<string, unknown>
}) => Record<string, unknown>

const beforeChange = AiConversations.hooks?.beforeChange?.[0] as unknown as BeforeChangeHook

describe('AiConversations beforeChange owner guard (#858)', () => {
  it('create 时锁定 owner 为当前登录成员', () => {
    const result = beforeChange({
      data: { title: '新会话', owner: 'spoofed-user' },
      req: { user: { id: 'real-user', collection: 'users' } },
      operation: 'create',
    })
    expect(result.owner).toBe('real-user')
  })

  it('update 绑定项目时保留原字符串 owner，不触发必填校验失败', () => {
    const result = beforeChange({
      data: { project: 'proj-94m2' },
      req: { user: { id: 'owner-1', collection: 'users' } },
      operation: 'update',
      originalDoc: { id: 'conv-1', owner: 'owner-1' },
    })
    expect(result).toEqual({ project: 'proj-94m2', owner: 'owner-1' })
  })

  it('update 时即使传入篡改的 owner 或已展开对象也锁定为 originalDoc.owner', () => {
    const result = beforeChange({
      data: { project: 'proj-94m2', owner: 'attacker-id' },
      req: { user: { id: 'owner-1', collection: 'users' } },
      operation: 'update',
      originalDoc: { id: 'conv-1', owner: { id: 'owner-1', email: 'owner@example.com' } },
    })
    expect(result.owner).toBe('owner-1')
  })

  it('update 且 originalDoc 缺少 owner 时删除客户端传入的 owner', () => {
    const result = beforeChange({
      data: { project: 'proj-94m2', owner: 'attacker-id' },
      req: { user: { id: 'owner-1', collection: 'users' } },
      operation: 'update',
      originalDoc: { id: 'conv-1' },
    })
    expect(result).not.toHaveProperty('owner')
    expect(result.project).toBe('proj-94m2')
  })
})
