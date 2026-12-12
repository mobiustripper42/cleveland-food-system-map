-- notes (plain text) becomes about (rich text, sanitized HTML). Existing
-- notes are escaped and wrapped in one paragraph, line breaks kept as <br>.
ALTER TABLE "locations" RENAME COLUMN "notes" TO "about";
--> statement-breakpoint
UPDATE "locations"
SET "about" = '<p>' || replace(
  replace(replace(replace(replace(btrim("about"), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), E'\r\n', E'\n'),
  E'\n', '<br>'
) || '</p>'
WHERE nullif(btrim("about"), '') IS NOT NULL;
--> statement-breakpoint
UPDATE "locations" SET "about" = NULL WHERE nullif(btrim("about"), '') IS NULL;
