import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-postgres'

/**
 * 增量新增 B2C 安装调试撮合市场三张表（Issue #787）：
 * - `install_orders`（+ `install_orders_install_categories`）
 * - `service_partners`（+ `service_partners_ecosystems`、`service_partners_service_scopes`）
 * - `install_bids`
 * 仅增表、枚举与索引，不改动或删除任何既有业务表及历史数据。
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  DO $$ BEGIN
    CREATE TYPE "public"."enum_install_orders_status" AS ENUM('open', 'matched', 'in_progress', 'completed', 'closed');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  DO $$ BEGIN
    CREATE TYPE "public"."enum_install_orders_procurement_mode" AS ENUM('self_buy', 'full_managed');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  DO $$ BEGIN
    CREATE TYPE "public"."enum_install_orders_install_categories" AS ENUM('switches', 'light_strips', 'curtain_tracks', 'cameras', 'sensors', 'locks', 'panels', 'network', 'lighting', 'other');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  DO $$ BEGIN
    CREATE TYPE "public"."enum_install_orders_warranty_period" AS ENUM('none', '6m', '1y', '2y');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  DO $$ BEGIN
    CREATE TYPE "public"."enum_service_partners_ecosystems" AS ENUM('mijia', 'aqara', 'apple_home', 'home_assistant', 'tuya', 'huawei', 'other');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  DO $$ BEGIN
    CREATE TYPE "public"."enum_service_partners_service_scopes" AS ENUM('switches', 'light_strips', 'curtain_tracks', 'cameras', 'sensors', 'locks', 'panels', 'network', 'lighting', 'other');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  DO $$ BEGIN
    CREATE TYPE "public"."enum_service_partners_approval_status" AS ENUM('pending', 'approved', 'suspended');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  DO $$ BEGIN
    CREATE TYPE "public"."enum_install_bids_status" AS ENUM('submitted', 'shortlisted', 'selected', 'rejected');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  CREATE TABLE IF NOT EXISTS "install_orders" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "project_id" uuid NOT NULL,
    "owner_id" uuid NOT NULL,
    "status" "enum_install_orders_status" DEFAULT 'open' NOT NULL,
    "procurement_mode" "enum_install_orders_procurement_mode" DEFAULT 'self_buy' NOT NULL,
    "include_first_commissioning" boolean DEFAULT true,
    "warranty_period" "enum_install_orders_warranty_period" DEFAULT '1y' NOT NULL,
    "city" varchar NOT NULL,
    "district" varchar NOT NULL,
    "area_sqm" numeric,
    "point_count" numeric DEFAULT 0 NOT NULL,
    "category_summary" jsonb,
    "masked_point_map_snapshot" jsonb,
    "budget_yuan" numeric NOT NULL,
    "expected_schedule" varchar,
    "notes" varchar,
    "contact_name" varchar NOT NULL,
    "contact_phone" varchar,
    "contact_wechat" varchar,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );

  CREATE TABLE IF NOT EXISTS "install_orders_install_categories" (
    "order" integer NOT NULL,
    "parent_id" uuid NOT NULL,
    "value" "enum_install_orders_install_categories",
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL
  );

  CREATE TABLE IF NOT EXISTS "service_partners" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "user_id" uuid,
    "company_or_name" varchar NOT NULL,
    "city_list" jsonb NOT NULL,
    "experience_years" numeric,
    "contact_phone" varchar,
    "contact_wechat" varchar,
    "intro" varchar,
    "approval_status" "enum_service_partners_approval_status" DEFAULT 'pending' NOT NULL,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );

  CREATE TABLE IF NOT EXISTS "service_partners_ecosystems" (
    "order" integer NOT NULL,
    "parent_id" uuid NOT NULL,
    "value" "enum_service_partners_ecosystems",
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL
  );

  CREATE TABLE IF NOT EXISTS "service_partners_service_scopes" (
    "order" integer NOT NULL,
    "parent_id" uuid NOT NULL,
    "value" "enum_service_partners_service_scopes",
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL
  );

  CREATE TABLE IF NOT EXISTS "install_bids" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "order_id" uuid NOT NULL,
    "partner_id" uuid NOT NULL,
    "proposed_price_yuan" numeric NOT NULL,
    "can_full_managed" boolean DEFAULT false,
    "message" varchar,
    "status" "enum_install_bids_status" DEFAULT 'submitted' NOT NULL,
    "platform_fee_yuan" numeric,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );

  DO $$ BEGIN
    ALTER TABLE "install_orders"
      ADD CONSTRAINT "install_orders_project_id_projects_id_fk"
      FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id")
      ON DELETE set null ON UPDATE no action;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  DO $$ BEGIN
    ALTER TABLE "install_orders"
      ADD CONSTRAINT "install_orders_owner_id_users_id_fk"
      FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id")
      ON DELETE set null ON UPDATE no action;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  DO $$ BEGIN
    ALTER TABLE "install_orders_install_categories"
      ADD CONSTRAINT "install_orders_install_categories_parent_fk"
      FOREIGN KEY ("parent_id") REFERENCES "public"."install_orders"("id")
      ON DELETE cascade ON UPDATE no action;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  DO $$ BEGIN
    ALTER TABLE "service_partners"
      ADD CONSTRAINT "service_partners_user_id_users_id_fk"
      FOREIGN KEY ("user_id") REFERENCES "public"."users"("id")
      ON DELETE set null ON UPDATE no action;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  DO $$ BEGIN
    ALTER TABLE "service_partners_ecosystems"
      ADD CONSTRAINT "service_partners_ecosystems_parent_fk"
      FOREIGN KEY ("parent_id") REFERENCES "public"."service_partners"("id")
      ON DELETE cascade ON UPDATE no action;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  DO $$ BEGIN
    ALTER TABLE "service_partners_service_scopes"
      ADD CONSTRAINT "service_partners_service_scopes_parent_fk"
      FOREIGN KEY ("parent_id") REFERENCES "public"."service_partners"("id")
      ON DELETE cascade ON UPDATE no action;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  DO $$ BEGIN
    ALTER TABLE "install_bids"
      ADD CONSTRAINT "install_bids_order_id_install_orders_id_fk"
      FOREIGN KEY ("order_id") REFERENCES "public"."install_orders"("id")
      ON DELETE set null ON UPDATE no action;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  DO $$ BEGIN
    ALTER TABLE "install_bids"
      ADD CONSTRAINT "install_bids_partner_id_service_partners_id_fk"
      FOREIGN KEY ("partner_id") REFERENCES "public"."service_partners"("id")
      ON DELETE set null ON UPDATE no action;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  CREATE INDEX IF NOT EXISTS "install_orders_project_idx" ON "install_orders" USING btree ("project_id");
  CREATE INDEX IF NOT EXISTS "install_orders_owner_idx" ON "install_orders" USING btree ("owner_id");
  CREATE INDEX IF NOT EXISTS "install_orders_status_idx" ON "install_orders" USING btree ("status");
  CREATE INDEX IF NOT EXISTS "install_orders_procurement_mode_idx" ON "install_orders" USING btree ("procurement_mode");
  CREATE INDEX IF NOT EXISTS "install_orders_city_idx" ON "install_orders" USING btree ("city");
  CREATE INDEX IF NOT EXISTS "install_orders_budget_yuan_idx" ON "install_orders" USING btree ("budget_yuan");
  CREATE INDEX IF NOT EXISTS "install_orders_updated_at_idx" ON "install_orders" USING btree ("updated_at");
  CREATE INDEX IF NOT EXISTS "install_orders_created_at_idx" ON "install_orders" USING btree ("created_at");

  CREATE INDEX IF NOT EXISTS "install_orders_install_categories_order_idx" ON "install_orders_install_categories" USING btree ("order");
  CREATE INDEX IF NOT EXISTS "install_orders_install_categories_parent_idx" ON "install_orders_install_categories" USING btree ("parent_id");

  CREATE UNIQUE INDEX IF NOT EXISTS "service_partners_user_idx" ON "service_partners" USING btree ("user_id");
  CREATE INDEX IF NOT EXISTS "service_partners_approval_status_idx" ON "service_partners" USING btree ("approval_status");
  CREATE INDEX IF NOT EXISTS "service_partners_updated_at_idx" ON "service_partners" USING btree ("updated_at");
  CREATE INDEX IF NOT EXISTS "service_partners_created_at_idx" ON "service_partners" USING btree ("created_at");

  CREATE INDEX IF NOT EXISTS "service_partners_ecosystems_order_idx" ON "service_partners_ecosystems" USING btree ("order");
  CREATE INDEX IF NOT EXISTS "service_partners_ecosystems_parent_idx" ON "service_partners_ecosystems" USING btree ("parent_id");

  CREATE INDEX IF NOT EXISTS "service_partners_service_scopes_order_idx" ON "service_partners_service_scopes" USING btree ("order");
  CREATE INDEX IF NOT EXISTS "service_partners_service_scopes_parent_idx" ON "service_partners_service_scopes" USING btree ("parent_id");

  CREATE INDEX IF NOT EXISTS "install_bids_order_idx" ON "install_bids" USING btree ("order_id");
  CREATE INDEX IF NOT EXISTS "install_bids_partner_idx" ON "install_bids" USING btree ("partner_id");
  CREATE UNIQUE INDEX IF NOT EXISTS "install_bids_order_partner_uniq_idx" ON "install_bids" USING btree ("order_id", "partner_id");
  CREATE INDEX IF NOT EXISTS "install_bids_status_idx" ON "install_bids" USING btree ("status");
  CREATE INDEX IF NOT EXISTS "install_bids_updated_at_idx" ON "install_bids" USING btree ("updated_at");
  CREATE INDEX IF NOT EXISTS "install_bids_created_at_idx" ON "install_bids" USING btree ("created_at");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  DROP TABLE IF EXISTS "install_bids";
  DROP TABLE IF EXISTS "service_partners_service_scopes";
  DROP TABLE IF EXISTS "service_partners_ecosystems";
  DROP TABLE IF EXISTS "service_partners";
  DROP TABLE IF EXISTS "install_orders_install_categories";
  DROP TABLE IF EXISTS "install_orders";
  DROP TYPE IF EXISTS "public"."enum_install_bids_status";
  DROP TYPE IF EXISTS "public"."enum_service_partners_approval_status";
  DROP TYPE IF EXISTS "public"."enum_service_partners_service_scopes";
  DROP TYPE IF EXISTS "public"."enum_service_partners_ecosystems";
  DROP TYPE IF EXISTS "public"."enum_install_orders_warranty_period";
  DROP TYPE IF EXISTS "public"."enum_install_orders_install_categories";
  DROP TYPE IF EXISTS "public"."enum_install_orders_procurement_mode";
  DROP TYPE IF EXISTS "public"."enum_install_orders_status";`)
}
