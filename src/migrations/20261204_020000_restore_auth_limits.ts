import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "users" ADD COLUMN "login_attempts" numeric DEFAULT 0;
    ALTER TABLE "users" ADD COLUMN "lock_until" timestamp(3) with time zone;
    ALTER TABLE "_users_v" ADD COLUMN "version_login_attempts" numeric DEFAULT 0;
    ALTER TABLE "_users_v" ADD COLUMN "version_lock_until" timestamp(3) with time zone;
    ALTER TABLE "mp_sessions" ADD COLUMN "otp_failures" numeric;
    ALTER TABLE "_mp_sessions_v" ADD COLUMN "version_otp_failures" numeric;
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "_mp_sessions_v" DROP COLUMN "version_otp_failures";
    ALTER TABLE "mp_sessions" DROP COLUMN "otp_failures";
    ALTER TABLE "_users_v" DROP COLUMN "version_lock_until";
    ALTER TABLE "_users_v" DROP COLUMN "version_login_attempts";
    ALTER TABLE "users" DROP COLUMN "lock_until";
    ALTER TABLE "users" DROP COLUMN "login_attempts";
  `)
}
