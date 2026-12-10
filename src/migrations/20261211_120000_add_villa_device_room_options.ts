import { MigrateUpArgs, sql } from '@payloadcms/db-postgres'

const DEVICE_ENUMS = [
  'enum_quotes_items_device_type',
  'enum__quotes_v_version_items_device_type',
  'enum_products_device_type',
  'enum__products_v_version_device_type',
  'enum_scenes_required_devices',
  'enum_scenes_any_devices',
  'enum__scenes_v_version_required_devices',
  'enum__scenes_v_version_any_devices',
]

const ROOM_ENUMS = ['enum_scenes_room_types', 'enum__scenes_v_version_room_types']

export async function up({ db }: MigrateUpArgs): Promise<void> {
  for (const enumName of DEVICE_ENUMS) {
    const type = sql.identifier(enumName)
    await db.execute(
      sql`ALTER TYPE "public".${type} ADD VALUE IF NOT EXISTS 'ev-charger' BEFORE 'other'`,
    )
    await db.execute(
      sql`ALTER TYPE "public".${type} ADD VALUE IF NOT EXISTS 'garage-door-ctrl' BEFORE 'other'`,
    )
  }
  for (const enumName of ROOM_ENUMS) {
    const type = sql.identifier(enumName)
    await db.execute(
      sql`ALTER TYPE "public".${type} ADD VALUE IF NOT EXISTS 'terrace' BEFORE 'corridor'`,
    )
    await db.execute(
      sql`ALTER TYPE "public".${type} ADD VALUE IF NOT EXISTS 'porch' BEFORE 'corridor'`,
    )
    await db.execute(
      sql`ALTER TYPE "public".${type} ADD VALUE IF NOT EXISTS 'laundry' BEFORE 'corridor'`,
    )
  }
}

/** 应用回滚时保留追加的枚举值，避免丢失已保存的项目、报价和场景配置。 */
export async function down(): Promise<void> {}
