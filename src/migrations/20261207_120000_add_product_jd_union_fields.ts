import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * products 的京东联盟私密扩展字段（issue #327）。
 *
 * 两列均**可空**且仅 `admins` 集合可读写，绝不对现有 747 条存量产品造成任何破坏：
 *   - `jd_item_id`: 联盟专属 itemId（加索引，便于后续对账/同步）；
 *   - `jd_affiliate_url`: 私有返佣 ClickURL（仅 `/go/p/[id]` 服务端跳转读取，绝不序列化到前端/公开 API）。
 *
 * 与前序迁移保持一致：统一 `IF NOT EXISTS` / `IF EXISTS` 并条件兼容 `_products_v`，任意环境幂等重跑安全。
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "jd_item_id" varchar;
    ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "jd_affiliate_url" varchar;
    CREATE INDEX IF NOT EXISTS "products_jd_item_id_idx" ON "products" USING btree ("jd_item_id");
    DO $$
    BEGIN
      IF to_regclass('_products_v') IS NOT NULL THEN
        ALTER TABLE "_products_v" ADD COLUMN IF NOT EXISTS "version_jd_item_id" varchar;
        ALTER TABLE "_products_v" ADD COLUMN IF NOT EXISTS "version_jd_affiliate_url" varchar;
        CREATE INDEX IF NOT EXISTS "_products_v_version_version_jd_item_id_idx" ON "_products_v" USING btree ("version_jd_item_id");
      END IF;
    END $$;
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "products_jd_item_id_idx";
    DROP INDEX IF EXISTS "_products_v_version_version_jd_item_id_idx";
    ALTER TABLE "products" DROP COLUMN IF EXISTS "jd_item_id";
    ALTER TABLE "products" DROP COLUMN IF EXISTS "jd_affiliate_url";
    DO $$
    BEGIN
      IF to_regclass('_products_v') IS NOT NULL THEN
        ALTER TABLE "_products_v" DROP COLUMN IF EXISTS "version_jd_item_id";
        ALTER TABLE "_products_v" DROP COLUMN IF EXISTS "version_jd_affiliate_url";
      END IF;
    END $$;
  `)
}
