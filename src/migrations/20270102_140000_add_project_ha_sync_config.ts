import { MigrateDownArgs, MigrateUpArgs, sql } from '@payloadcms/db-postgres'

/**
 * Projects.haSyncConfig 可空 jsonb 字段（issue #902）。
 * 仅存放 pointId <-> ha_entity_id 映射与可撤销只读同步令牌的 SHA-256 摘要，
 * 严禁存放任何用户 Home Assistant 长期访问令牌（Long-Lived Access Token）。
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "ha_sync_config" jsonb;
    ALTER TABLE "_projects_v" ADD COLUMN IF NOT EXISTS "version_ha_sync_config" jsonb;
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "projects" DROP COLUMN IF EXISTS "ha_sync_config";
    ALTER TABLE "_projects_v" DROP COLUMN IF EXISTS "version_ha_sync_config";
  `)
}
