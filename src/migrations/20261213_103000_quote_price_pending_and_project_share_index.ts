import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-postgres'

/**
 * Issue #526（D1 + D5）：
 * 1. `quotes_items.price_pending` 与 `_quotes_v_version_items.price_pending`：显式区分「待报价」与「0 元赠品」；
 * 2. `projects.share_token`（及 `_projects_v.version_share_token`）+ btree 索引 + 历史 `share_config->>'token'` 回填：消除分享查询 `limit: 1000` 上限；
 * 3. `projects.invite_config`（及 `_projects_v.version_invite_config`）：拆分协作者 `/join` 邀请配置与业主只读 `/share` 配置（老数据无缝回退读取）。
 * 严格增量加列与加索引，不触碰或删除任何既有表与行数据，支持幂等回滚与重跑。
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "quotes_items"
    ADD COLUMN IF NOT EXISTS "price_pending" boolean DEFAULT false;

  ALTER TABLE "_quotes_v_version_items"
    ADD COLUMN IF NOT EXISTS "price_pending" boolean DEFAULT false;

  ALTER TABLE "projects"
    ADD COLUMN IF NOT EXISTS "share_token" varchar;

  ALTER TABLE "projects"
    ADD COLUMN IF NOT EXISTS "invite_config" jsonb;

  ALTER TABLE "_projects_v"
    ADD COLUMN IF NOT EXISTS "version_share_token" varchar;

  ALTER TABLE "_projects_v"
    ADD COLUMN IF NOT EXISTS "version_invite_config" jsonb;

  UPDATE "projects"
    SET "share_token" = LEFT(NULLIF(BTRIM("share_config"->>'token'), ''), 80)
    WHERE "share_token" IS NULL
      AND "share_config" IS NOT NULL
      AND jsonb_typeof("share_config") = 'object'
      AND LENGTH(COALESCE(BTRIM("share_config"->>'token'), '')) >= 12;

  UPDATE "_projects_v"
    SET "version_share_token" = LEFT(NULLIF(BTRIM("version_share_config"->>'token'), ''), 80)
    WHERE "version_share_token" IS NULL
      AND "version_share_config" IS NOT NULL
      AND jsonb_typeof("version_share_config") = 'object'
      AND LENGTH(COALESCE(BTRIM("version_share_config"->>'token'), '')) >= 12;

  CREATE INDEX IF NOT EXISTS "projects_share_token_idx"
    ON "projects" USING btree ("share_token");

  CREATE INDEX IF NOT EXISTS "_projects_v_version_version_share_token_idx"
    ON "_projects_v" USING btree ("version_share_token");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  DROP INDEX IF EXISTS "_projects_v_version_version_share_token_idx";
  DROP INDEX IF EXISTS "projects_share_token_idx";
  ALTER TABLE "_projects_v" DROP COLUMN IF EXISTS "version_share_token";
  ALTER TABLE "_projects_v" DROP COLUMN IF EXISTS "version_invite_config";
  ALTER TABLE "projects" DROP COLUMN IF EXISTS "share_token";
  ALTER TABLE "projects" DROP COLUMN IF EXISTS "invite_config";
  ALTER TABLE "_quotes_v_version_items" DROP COLUMN IF EXISTS "price_pending";
  ALTER TABLE "quotes_items" DROP COLUMN IF EXISTS "price_pending";`)
}
