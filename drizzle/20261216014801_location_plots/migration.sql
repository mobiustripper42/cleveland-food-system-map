CREATE TYPE "plot_availability" AS ENUM('yes', 'no', 'waitlist');--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "plots" "plot_availability";--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_plots_garden_only" CHECK ("plots" is null or "category" = 'garden');