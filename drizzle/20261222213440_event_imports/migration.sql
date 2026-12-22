CREATE TYPE "event_source" AS ENUM('manual', 'eventbrite');--> statement-breakpoint
CREATE TABLE "location_event_syncs" (
	"location_id" text PRIMARY KEY,
	"synced_at" timestamp with time zone NOT NULL,
	"error" text
);
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "source" "event_source" DEFAULT 'manual'::"event_source" NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "external_url" text;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "hidden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "events_url" text;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "eventbrite_organizer_id" text;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_source_external_id_key" UNIQUE("source","external_id");--> statement-breakpoint
ALTER TABLE "location_event_syncs" ADD CONSTRAINT "location_event_syncs_location_id_locations_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_external_id_source" CHECK (("source" = 'manual') = ("external_id" is null));--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_eventbrite_organizer_format" CHECK ("eventbrite_organizer_id" ~ '^[0-9]{1,20}$');