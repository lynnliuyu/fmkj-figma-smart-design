import { createHash } from 'node:crypto'
import { APIError, type Payload, type PayloadRequest } from 'payload'

import { withProjectLock } from '@/lib/project-lock'
import { canEditProject } from '@/lib/project-access'
import { ARCHIVED_MESSAGE, READONLY_COLLAB_MESSAGE } from '@/lib/project-guards'

export const pointMapRevision = (scene: unknown) =>
  createHash('sha256')
    .update(JSON.stringify(scene ?? null))
    .digest('hex')

export function withPointMapWrite<T>(
  payload: Payload,
  id: string,
  user: NonNullable<PayloadRequest['user']>,
  revision: string,
  save: (stored: unknown, req: Partial<PayloadRequest>) => Promise<T>,
) {
  return withProjectLock(payload, id, async (req) => {
    const project = await payload.findByID({
      collection: 'projects',
      id,
      depth: 0,
      user,
      overrideAccess: false,
      req,
      select: { owner: true, collaborators: true, status: true, pointMap: true },
    })
    if (!canEditProject(project as never, user.id)) throw new APIError(READONLY_COLLAB_MESSAGE, 403)
    if (project.status === 'archived') throw new APIError(ARCHIVED_MESSAGE, 403)
    if (revision !== pointMapRevision(project.pointMap))
      throw new APIError('点位图已在另一处更新，请保留当前修改并重新打开项目', 409)
    return save(project.pointMap, req)
  })
}
