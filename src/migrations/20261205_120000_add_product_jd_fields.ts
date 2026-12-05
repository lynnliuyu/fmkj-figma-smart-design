import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * products 的京东商品预留字段（issue #297）。
 *
 * 三个列全部**可空**，存量产品不需要回填：读取端（产品库、点位图、报价、导出）
 * 不依赖它们也能正常工作。`jd_sku_id` 加索引是为了后续按商品号对账 / 同步价格。
 *
 * 同时给版本表 `_products_v` 加 `version_*` 列 —— products 开了版本，
 * 少了这几列后台保存草稿会 500。
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "jd_sku_id" varchar;
  ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "jd_url" varchar;
  ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "jd_price_synced_at" timestamp(3) with time zone;
  ALTER TABLE "_products_v" ADD COLUMN IF NOT EXISTS "version_jd_sku_id" varchar;
  ALTER TABLE "_products_v" ADD COLUMN IF NOT EXISTS "version_jd_url" varchar;
  ALTER TABLE "_products_v" ADD COLUMN IF NOT EXISTS "version_jd_price_synced_at" timestamp(3) with time zone;
  CREATE INDEX IF NOT EXISTS "products_jd_sku_id_idx" ON "products" USING btree ("jd_sku_id");
  CREATE INDEX IF NOT EXISTS "_products_v_version_version_jd_sku_id_idx" ON "_products_v" USING btree ("version_jd_sku_id");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX IF EXISTS "products_jd_sku_id_idx";
  DROP INDEX IF EXISTS "_products_v_version_version_jd_sku_id_idx";
  ALTER TABLE "products" DROP COLUMN IF EXISTS "jd_sku_id";
  ALTER TABLE "products" DROP COLUMN IF EXISTS "jd_url";
  ALTER TABLE "products" DROP COLUMN IF EXISTS "jd_price_synced_at";
  ALTER TABLE "_products_v" DROP COLUMN IF EXISTS "version_jd_sku_id";
  ALTER TABLE "_products_v" DROP COLUMN IF EXISTS "version_jd_url";
  ALTER TABLE "_products_v" DROP COLUMN IF EXISTS "version_jd_price_synced_at";`)
}
