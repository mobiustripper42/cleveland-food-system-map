DROP INDEX "location_files_one_profile_idx";--> statement-breakpoint
ALTER TABLE "location_files" DROP COLUMN "type";--> statement-breakpoint
DROP TYPE "location_file_type";