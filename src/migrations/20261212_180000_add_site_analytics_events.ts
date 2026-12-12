import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-postgres'

/**
 * 增量新增自家轻量无隐私泄露的站点与客户端体验事件表 `site_analytics_events`。
 * 仅增表与索引，不改动或删除任何既有业务表及历史数据。
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  DO $$ BEGIN
    CREATE TYPE "public"."enum_site_analytics_events_event_type" AS ENUM('pageview', 'heartbeat', 'download', 'funnel', 'client_error');
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$;

  DO $$ BEGIN
    CREATE TYPE "public"."enum_site_analytics_events_platform" AS ENUM('web', 'desktop-win', 'desktop-mac', 'mobile');
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$;

  CREATE TABLE IF NOT EXISTS "site_analytics_events" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "event_type" "enum_site_analytics_events_event_type" NOT NULL,
    "path" varchar NOT NULL,
    "platform" "enum_site_analytics_events_platform" DEFAULT 'web' NOT NULL,
    "app_version" varchar,
    "visitor_hash" varchar NOT NULL,
    "user_id" uuid,
    "meta" jsonb,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );

  DO $$ BEGIN
    ALTER TABLE "site_analytics_events"
      ADD CONSTRAINT "site_analytics_events_user_id_users_id_fk"
      FOREIGN KEY ("user_id") REFERENCES "public"."users"("id")
      ON DELETE set null ON UPDATE no action;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$;

  CREATE INDEX IF NOT EXISTS "site_analytics_events_event_type_idx" ON "site_analytics_events" USING btree ("event_type");
  CREATE INDEX IF NOT EXISTS "site_analytics_events_path_idx" ON "site_analytics_events" USING btree ("path");
  CREATE INDEX IF NOT EXISTS "site_analytics_events_platform_idx" ON "site_analytics_events" USING btree ("platform");
  CREATE INDEX IF NOT EXISTS "site_analytics_events_visitor_hash_idx" ON "site_analytics_events" USING btree ("visitor_hash");
  CREATE INDEX IF NOT EXISTS "site_analytics_events_user_idx" ON "site_analytics_events" USING btree ("user_id");
  CREATE INDEX IF NOT EXISTS "site_analytics_events_updated_at_idx" ON "site_analytics_events" USING btree ("updated_at");
  CREATE INDEX IF NOT EXISTS "site_analytics_events_created_at_idx" ON "site_analytics_events" USING btree ("created_at");
  CREATE INDEX IF NOT EXISTS "site_analytics_events_created_type_visitor_idx" ON "site_analytics_events" USING btree ("created_at", "event_type", "visitor_hash");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  DROP TABLE IF EXISTS "site_analytics_events";
  DROP TYPE IF EXISTS "public"."enum_site_analytics_events_event_type";
  DROP TYPE IF EXISTS "public"."enum_site_analytics_events_platform";`)
}
