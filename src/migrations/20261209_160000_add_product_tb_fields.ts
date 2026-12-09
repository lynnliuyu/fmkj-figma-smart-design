import { MigrateDownArgs, MigrateUpArgs, sql } from '@payloadcms/db-postgres'

/**
 * 产品库淘宝联盟推广与淘口令管理员私有栏位（Issue #388）。
 *
 * 全部新增列均可空、幂等（`ADD COLUMN IF NOT EXISTS`），老库无 `_products_v` 时同样安全，
 * 不影响任何存量产品读取与定价字段。
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "tb_item_id" varchar;
    ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "tb_url" varchar;
    ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "tb_tpwd" varchar;
    ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "tb_synced_at" timestamp(3) with time zone;
    CREATE INDEX IF NOT EXISTS "products_tb_item_id_idx" ON "products" USING btree ("tb_item_id");
    DO $$
    BEGIN
      IF to_regclass('_products_v') IS NOT NULL THEN
        ALTER TABLE "_products_v" ADD COLUMN IF NOT EXISTS "version_tb_item_id" varchar;
        ALTER TABLE "_products_v" ADD COLUMN IF NOT EXISTS "version_tb_url" varchar;
        ALTER TABLE "_products_v" ADD COLUMN IF NOT EXISTS "version_tb_tpwd" varchar;
        ALTER TABLE "_products_v" ADD COLUMN IF NOT EXISTS "version_tb_synced_at" timestamp(3) with time zone;
        CREATE INDEX IF NOT EXISTS "_products_v_version_version_tb_item_id_idx" ON "_products_v" USING btree ("version_tb_item_id");
      END IF;
    END $$;`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "products_tb_item_id_idx";
    DROP INDEX IF EXISTS "_products_v_version_version_tb_item_id_idx";
    ALTER TABLE "products" DROP COLUMN IF EXISTS "tb_item_id";
    ALTER TABLE "products" DROP COLUMN IF EXISTS "tb_url";
    ALTER TABLE "products" DROP COLUMN IF EXISTS "tb_tpwd";
    ALTER TABLE "products" DROP COLUMN IF EXISTS "tb_synced_at";
    DO $$
    BEGIN
      IF to_regclass('_products_v') IS NOT NULL THEN
        ALTER TABLE "_products_v" DROP COLUMN IF EXISTS "version_tb_item_id";
        ALTER TABLE "_products_v" DROP COLUMN IF EXISTS "version_tb_url";
        ALTER TABLE "_products_v" DROP COLUMN IF EXISTS "version_tb_tpwd";
        ALTER TABLE "_products_v" DROP COLUMN IF EXISTS "version_tb_synced_at";
      END IF;
    END $$;`)
}
