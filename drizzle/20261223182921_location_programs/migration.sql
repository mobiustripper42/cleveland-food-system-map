ALTER TABLE "locations" ADD COLUMN "payment_programs" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "programs_verified_on" date;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_programs_known" CHECK ("payment_programs" <@ array['snap', 'produce_perks', 'wic', 'senior_fmnp']::text[]);--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_programs_not_garden" CHECK (cardinality("payment_programs") = 0 or "category" <> 'garden');--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_programs_verified" CHECK ((cardinality("payment_programs") = 0) = ("programs_verified_on" is null));