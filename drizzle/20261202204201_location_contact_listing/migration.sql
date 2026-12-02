CREATE TYPE "contact_role" AS ENUM('leader', 'co_leader', 'volunteer', 'member');--> statement-breakpoint
ALTER TABLE "location_contacts" ADD COLUMN "is_primary" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "location_contacts" ADD COLUMN "role" "contact_role";--> statement-breakpoint
ALTER TABLE "location_contacts" ADD COLUMN "public_name" text;--> statement-breakpoint
ALTER TABLE "location_contacts" ADD COLUMN "show_name" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "location_contacts" ADD COLUMN "show_email" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "location_contacts" ADD COLUMN "show_phone" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "location_contacts_one_primary_idx" ON "location_contacts" ("location_id") WHERE "is_primary";--> statement-breakpoint
CREATE POLICY "location_contacts_update_owner" ON "location_contacts" AS PERMISSIVE FOR UPDATE TO "app_user" USING (exists (select 1 from public.location_owners o where o.location_id = "location_contacts"."location_id" and o.user_id = (select public.current_user_id()))) WITH CHECK (exists (select 1 from public.location_owners o where o.location_id = "location_contacts"."location_id" and o.user_id = (select public.current_user_id())));--> statement-breakpoint
-- Backfill: a location's only contact becomes its primary. Nothing is shown
-- publicly until someone turns on a show_* flag.
UPDATE "location_contacts" lc SET "is_primary" = true
WHERE (SELECT count(*) FROM "location_contacts" x WHERE x."location_id" = lc."location_id") = 1;
