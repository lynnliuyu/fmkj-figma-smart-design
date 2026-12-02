import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  CREATE TYPE "public"."enum_mcp_api_keys_scope" AS ENUM('read', 'read_write');
  CREATE TABLE "mcp_api_keys" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "key_hash" varchar NOT NULL,
    "prefix" varchar NOT NULL,
    "user_id" uuid,
    "scope" "enum_mcp_api_keys_scope" NOT NULL,
    "revoked_at" timestamp(3) with time zone,
    "last_used_at" timestamp(3) with time zone,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );

  ALTER TABLE "mcp_api_keys" ADD CONSTRAINT "mcp_api_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE UNIQUE INDEX "mcp_api_keys_key_hash_idx" ON "mcp_api_keys" USING btree ("key_hash");
  CREATE INDEX "mcp_api_keys_user_idx" ON "mcp_api_keys" USING btree ("user_id");
  CREATE INDEX "mcp_api_keys_updated_at_idx" ON "mcp_api_keys" USING btree ("updated_at");
  CREATE INDEX "mcp_api_keys_created_at_idx" ON "mcp_api_keys" USING btree ("created_at");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  DROP TABLE "mcp_api_keys";
  DROP TYPE "public"."enum_mcp_api_keys_scope";`)
}
