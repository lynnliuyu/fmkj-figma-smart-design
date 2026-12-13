import { sql, type MigrateUpArgs } from '@payloadcms/db-postgres'

import { HIGH_FREQ_REFERENCE_PRODUCTS } from '../lib/products-reference-catalog'

const REQUIRED_CATEGORIES = [
  { slug: 'lighting', name: '灯具', sortOrder: 30 },
  { slug: 'network', name: '全屋 WiFi', sortOrder: 90 },
  { slug: 'other', name: '其他', sortOrder: 110 },
] as const

/**
 * Issue #591：幂等补齐 5 类高频缺失品类参考型号（智能吊灯、室内/户外智能壁灯、
 * 86 型千兆网络面板、7kW 电动汽车智能充电桩、智能车库门控制器）。
 *
 * 规则：
 * - 全部带真实正市场参考零售价（严禁 ¥0 错价）；
 * - 按 `sku` / `slug` 严格 `ON CONFLICT DO NOTHING`，绝不覆盖运营已维护过的存量商品价格与品牌；
 * - 回滚 `down()` 保持无害空操作，避免误删已被报价单引用的产品记录。
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  for (const cat of REQUIRED_CATEGORIES) {
    await db.execute(sql`
      INSERT INTO "categories" ("name", "slug", "sort_order")
      VALUES (${cat.name}, ${cat.slug}, ${cat.sortOrder})
      ON CONFLICT ("slug") DO NOTHING;
    `)
  }

  for (const item of HIGH_FREQ_REFERENCE_PRODUCTS) {
    if (!(item.price > 0) || !(item.marketPrice > 0)) {
      throw new Error(`Refusing to seed zero-priced reference product: ${item.sku}`)
    }

    await db.execute(sql`
      INSERT INTO "brands" ("name", "slug")
      SELECT ${item.brandName}, ${item.brandSlug}
      WHERE NOT EXISTS (
        SELECT 1 FROM "brands"
        WHERE "slug" = ${item.brandSlug} OR LOWER("name") LIKE ${item.brandMatchPattern}
      )
      ON CONFLICT ("slug") DO NOTHING;
    `)

    await db.execute(sql`
      INSERT INTO "products" (
        "name",
        "short_name",
        "sku",
        "device_type",
        "brand_id",
        "category_id",
        "description",
        "price",
        "market_price",
        "unit",
        "stock",
        "status"
      )
      SELECT
        ${item.name},
        ${item.shortName},
        ${item.sku},
        ${item.deviceType}::"enum_products_device_type",
        (
          SELECT "id" FROM "brands"
          WHERE "slug" = ${item.brandSlug} OR LOWER("name") LIKE ${item.brandMatchPattern}
          ORDER BY CASE WHEN "slug" = ${item.brandSlug} THEN 0 ELSE 1 END
          LIMIT 1
        ),
        (SELECT "id" FROM "categories" WHERE "slug" = ${item.categorySlug} LIMIT 1),
        ${item.description},
        ${item.price},
        ${item.marketPrice},
        ${item.unit},
        ${item.stock},
        'active'::"enum_products_status"
      WHERE EXISTS (
        SELECT 1 FROM "brands"
        WHERE "slug" = ${item.brandSlug} OR LOWER("name") LIKE ${item.brandMatchPattern}
      )
      ON CONFLICT ("sku") DO NOTHING;
    `)

    for (let idx = 0; idx < item.platforms.length; idx++) {
      const platform = item.platforms[idx]!
      const order = idx + 1
      await db.execute(sql`
        INSERT INTO "products_platforms" ("order", "parent_id", "value")
        SELECT
          ${order},
          p."id",
          ${platform}::"enum_products_platforms"
        FROM "products" p
        WHERE p."sku" = ${item.sku}
          AND NOT EXISTS (
            SELECT 1 FROM "products_platforms" pp
            WHERE pp."parent_id" = p."id"
              AND pp."value" = ${platform}::"enum_products_platforms"
          );
      `)
    }
  }
}

/** 回滚时保留已补齐的参考商品，避免已生成的报价单产生悬空外键。 */
export async function down(): Promise<void> {}
