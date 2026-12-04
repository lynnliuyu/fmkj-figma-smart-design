import { sql } from '@payloadcms/db-postgres'
import { APIError, type Payload, type PayloadRequest } from 'payload'

import { lockRow, withPostgresTransaction } from '@/lib/pg-row-lock'

export function withProjectLock<T>(
  payload: Payload,
  id: string,
  run: (req: Pick<PayloadRequest, 'transactionID'>) => Promise<T>,
) {
  return withPostgresTransaction(payload, async (req) => {
    const rows = await lockRow(
      payload,
      req.transactionID,
      sql`SELECT id FROM projects WHERE id = ${id} FOR UPDATE`,
    )
    if (!rows.length) throw new APIError('项目不存在或已被删除', 404)
    return run(req)
  })
}
