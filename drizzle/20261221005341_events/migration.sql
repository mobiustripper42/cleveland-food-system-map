CREATE TABLE "events" (
	"id" text PRIMARY KEY DEFAULT public.gen_ksuid(),
	"location_id" text,
	"title" text NOT NULL,
	"description" text,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"cancelled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	"updated_by" text,
	CONSTRAINT "events_title_length" CHECK (char_length(btrim("title")) between 1 and 120),
	CONSTRAINT "events_time_order" CHECK ("ends_at" >= "starts_at")
);
--> statement-breakpoint
CREATE INDEX "events_starts_at_idx" ON "events" ("starts_at");--> statement-breakpoint
CREATE INDEX "events_location_id_starts_at_idx" ON "events" ("location_id","starts_at");--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_location_id_locations_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_created_by_user_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_updated_by_user_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE SET NULL;