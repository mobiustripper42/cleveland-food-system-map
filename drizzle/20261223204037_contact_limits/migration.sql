CREATE TABLE "contact_limits" (
	"key" text PRIMARY KEY,
	"count" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "contact_limits_expires_at_idx" ON "contact_limits" ("expires_at");