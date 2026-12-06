import { MigrateDownArgs, MigrateUpArgs, sql } from '@payloadcms/db-postgres'

/**
 * Projects.twin3d 可空 jsonb 字段（issue #316）。
 * 只存放纯空间白模壳（墙体、门窗、白模软装与环境预设），不存商品 SKU 或报价；
 * 老项目保持 NULL，前端分享页与工作台按 null 降级、零侵入。
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "twin3d" jsonb;
    ALTER TABLE "_projects_v" ADD COLUMN IF NOT EXISTS "version_twin3d" jsonb;
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "projects" DROP COLUMN IF EXISTS "twin3d";
    ALTER TABLE "_projects_v" DROP COLUMN IF EXISTS "version_twin3d";
  `)
}
