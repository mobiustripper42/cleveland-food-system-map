-- Location file library, step A: every file gets a kind + friendly name, and
-- the profile image becomes a pointer (locations.profile_file_id) to one of
-- the location's library files. Step B (location_file_library_cleanup) drops
-- the old `type` column once nothing reads it.
CREATE TYPE "location_file_kind" AS ENUM('image', 'document');--> statement-breakpoint
ALTER TABLE "location_files" ADD COLUMN "kind" "location_file_kind";--> statement-breakpoint
ALTER TABLE "location_files" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "profile_file_id" text;--> statement-breakpoint
ALTER TABLE "location_files" ALTER COLUMN "type" DROP NOT NULL;--> statement-breakpoint
-- Backfill: every existing file is a profile image.
UPDATE "location_files" f SET
  "kind" = 'image',
  "name" = left(btrim(l."name"), 94) || ' photo'
FROM "locations" l
WHERE l."id" = f."location_id";--> statement-breakpoint
UPDATE "locations" l SET "profile_file_id" = f."id"
FROM "location_files" f
WHERE f."location_id" = l."id" AND f."type" = 'profile';--> statement-breakpoint
ALTER TABLE "location_files" ALTER COLUMN "kind" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "location_files" ALTER COLUMN "name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "location_files" ADD CONSTRAINT "location_files_location_id_id_key" UNIQUE("location_id","id");--> statement-breakpoint
ALTER TABLE "location_files" ADD CONSTRAINT "location_files_name_length" CHECK (char_length(btrim("name")) between 1 and 100);--> statement-breakpoint
-- A location can only point at its own files; deleting the file clears just
-- the pointer (PG15+ column list). Not in the Drizzle schema: it can't
-- express SET NULL (col).
ALTER TABLE "locations" ADD CONSTRAINT "locations_profile_file_fkey"
  FOREIGN KEY ("id", "profile_file_id")
  REFERENCES "location_files" ("location_id", "id")
  ON DELETE SET NULL ("profile_file_id");--> statement-breakpoint
CREATE POLICY "location_files_update_manager" ON "location_files" AS PERMISSIVE FOR UPDATE TO "app_user" USING (exists (select 1 from public.editors where user_id = (select public.current_user_id())) or exists (select 1 from public.location_owners o where o.location_id = "location_files"."location_id" and o.user_id = (select public.current_user_id()))) WITH CHECK (exists (select 1 from public.editors where user_id = (select public.current_user_id())) or exists (select 1 from public.location_owners o where o.location_id = "location_files"."location_id" and o.user_id = (select public.current_user_id())));--> statement-breakpoint
-- Rename is the only update: keys, kind, and sizes stay immutable.
GRANT UPDATE ("name") ON "location_files" TO app_user;
