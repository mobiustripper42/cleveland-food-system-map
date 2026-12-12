-- Baseline: the whole schema as of December 2026, replacing 28 migrations
-- (kept in drizzle-archive/) that only replayed on Supabase. Builds on any
-- Postgres 15+ (NULLS NOT DISTINCT, ON DELETE SET NULL (col)) with no
-- extensions and no extra roles. Existing databases skip it:
-- `npm run db:mark-baseline`.
--
-- No RLS: the app has full access and authorizes in code (lib/db/queries.ts
-- isEditor / canEditLocation). asUser() (lib/db/index.ts) sets app.user_id for
-- each user-initiated write; the triggers below read it through
-- public.current_user_id() to record who wrote and to guard status and
-- contact linking. Writes outside asUser (scripts, BetterAuth hooks) have no
-- user and skip the guards.
--
-- Hand-written parts (Drizzle can't express them): functions, triggers, the
-- locations → location_files composite FK, the site_sections seed. Tables
-- and constraints are generated from lib/db/schema.ts.

create or replace function public.current_user_id()
returns text
language sql
stable
set search_path = ''
as $$
  select nullif(current_setting('app.user_id', true), '')
$$;
--> statement-breakpoint
-- KSUID: 4-byte timestamp (epoch 1400000000) + 16 random bytes, base62, 27
-- chars. Random bytes come from two gen_random_uuid() (core since PG13, no
-- pgcrypto), skipping the version/variant bytes (7, 9) so all 128 bits are random.
create or replace function public.gen_ksuid()
returns text
language plpgsql
set search_path = ''
as $$
declare
  alphabet constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  ts bigint := floor(extract(epoch from clock_timestamp()))::bigint - 1400000000;
  u1 bytea := uuid_send(gen_random_uuid());
  u2 bytea := uuid_send(gen_random_uuid());
  bytes bytea := substring(int8send(ts) from 5 for 4)
    || substring(u1 from 1 for 6) || substring(u1 from 11 for 2)
    || substring(u2 from 1 for 6) || substring(u2 from 11 for 2);
  n numeric := 0;
  result text := '';
begin
  for i in 0..19 loop
    n := n * 256 + get_byte(bytes, i);
  end loop;
  for i in 1..27 loop
    result := substr(alphabet, mod(n, 62)::int + 1, 1) || result;
    n := div(n, 62);
  end loop;
  return result;
end;
$$;
--> statement-breakpoint
-- created_*/updated_* come from asUser()'s app.user_id, never the client.
-- Writes outside asUser (scripts, server-side linking) leave *_by null.
create or replace function public.set_audit_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := public.current_user_id();
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  end if;
  new.updated_at := now();
  new.updated_by := public.current_user_id();
  return new;
end;
$$;
--> statement-breakpoint
-- Owners may update their locations, but status is editor-only. The app
-- checks too; this catches a write in asUser() that forgot to.
create or replace function public.locations_status_editor_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.current_user_id() is not null
    and new.status is distinct from old.status
    and not exists (
      select 1 from public.editors where user_id = public.current_user_id()
    )
  then
    raise exception 'only editors can change a location''s status'
      using errcode = '42501';
  end if;
  return new;
end
$$;
--> statement-breakpoint
-- Contacts are linked to users only by proof of email (lib/db/contacts.ts,
-- outside asUser). Inside asUser, no setting user_id or changing a claimed
-- contact's email.
create or replace function public.contacts_link_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.current_user_id() is not null then
    if tg_op = 'INSERT' then
      if new.user_id is not null then
        raise exception 'contacts are linked to users by sign-in, not by hand'
          using errcode = '42501';
      end if;
    else
      if new.user_id is distinct from old.user_id then
        raise exception 'contacts are linked to users by sign-in, not by hand'
          using errcode = '42501';
      end if;
      if old.user_id is not null and new.email is distinct from old.email then
        raise exception 'a claimed contact''s email follows its sign-in email'
          using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end
$$;
--> statement-breakpoint
CREATE TYPE "contact_role" AS ENUM('leader', 'co_leader', 'volunteer', 'member');--> statement-breakpoint
CREATE TYPE "location_category" AS ENUM('garden', 'farm', 'market');--> statement-breakpoint
CREATE TYPE "location_file_kind" AS ENUM('image', 'document');--> statement-breakpoint
CREATE TYPE "location_status" AS ENUM('draft', 'published', 'archived');--> statement-breakpoint
CREATE TABLE "contacts" (
	"id" text PRIMARY KEY DEFAULT public.gen_ksuid(),
	"name" text,
	"phone" text,
	"email" text CONSTRAINT "contacts_email_key" UNIQUE,
	"user_id" text CONSTRAINT "contacts_user_id_key" UNIQUE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	"updated_by" text
);
--> statement-breakpoint
CREATE TABLE "editors" (
	"user_id" text PRIMARY KEY,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "location_contacts" (
	"location_id" text,
	"contact_id" text,
	"is_primary" boolean DEFAULT false NOT NULL,
	"role" "contact_role",
	"public_name" text,
	"show_name" boolean DEFAULT false NOT NULL,
	"show_email" boolean DEFAULT false NOT NULL,
	"show_phone" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "location_contacts_pkey" PRIMARY KEY("location_id","contact_id")
);
--> statement-breakpoint
CREATE TABLE "location_files" (
	"id" text PRIMARY KEY DEFAULT public.gen_ksuid(),
	"location_id" text NOT NULL,
	"kind" "location_file_kind" NOT NULL,
	"name" text NOT NULL,
	"path" text NOT NULL,
	"thumb_path" text,
	"content_type" text NOT NULL,
	"bytes" integer NOT NULL,
	"width" smallint,
	"height" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	"updated_by" text,
	CONSTRAINT "location_files_location_id_id_key" UNIQUE("location_id","id"),
	CONSTRAINT "location_files_path_relative" CHECK ("path" !~ '^(/|[a-z]+://)'),
	CONSTRAINT "location_files_thumb_path_relative" CHECK ("thumb_path" !~ '^(/|[a-z]+://)'),
	CONSTRAINT "location_files_bytes_positive" CHECK ("bytes" > 0),
	CONSTRAINT "location_files_name_length" CHECK (char_length(btrim("name")) between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "location_owners" (
	"location_id" text,
	"user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "location_owners_pkey" PRIMARY KEY("location_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "locations" (
	"id" text PRIMARY KEY DEFAULT public.gen_ksuid(),
	"name" text NOT NULL,
	"category" "location_category" NOT NULL,
	"status" "location_status" DEFAULT 'draft'::"location_status" NOT NULL,
	"lat" numeric(10,7),
	"lng" numeric(10,7),
	"street" text,
	"city" text,
	"state" text,
	"zip" text,
	"ward" smallint,
	"website" text,
	"social_links" text,
	"about" text,
	"history" text,
	"profile_file_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	"updated_by" text,
	CONSTRAINT "locations_name_lat_lng_key" UNIQUE NULLS NOT DISTINCT("name","lat","lng"),
	CONSTRAINT "locations_lat_range" CHECK ("lat" between -90 and 90),
	CONSTRAINT "locations_lng_range" CHECK ("lng" between -180 and 180),
	CONSTRAINT "locations_lat_lng_paired" CHECK (("lat" is null) = ("lng" is null)),
	CONSTRAINT "locations_ward_positive" CHECK ("ward" > 0),
	CONSTRAINT "locations_state_format" CHECK ("state" ~ '^[A-Z]{2}$'),
	CONSTRAINT "locations_zip_format" CHECK ("zip" ~ '^[0-9]{5}(-[0-9]{4})?$')
);
--> statement-breakpoint
CREATE TABLE "market_schedules" (
	"id" text PRIMARY KEY DEFAULT public.gen_ksuid(),
	"location_id" text NOT NULL,
	"day_of_week" smallint NOT NULL,
	"opens_at" time NOT NULL,
	"closes_at" time NOT NULL,
	"season_start" date,
	"season_end" date,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	"updated_by" text,
	CONSTRAINT "market_schedules_day_of_week_range" CHECK ("day_of_week" between 0 and 6),
	CONSTRAINT "market_schedules_hours_order" CHECK ("closes_at" > "opens_at"),
	CONSTRAINT "market_schedules_season_paired" CHECK (("season_start" is null) = ("season_end" is null)),
	CONSTRAINT "market_schedules_season_order" CHECK ("season_end" >= "season_start")
);
--> statement-breakpoint
CREATE TABLE "site_sections" (
	"key" text PRIMARY KEY,
	"html" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	"updated_by" text,
	CONSTRAINT "site_sections_key_format" CHECK ("key" ~ '^[a-z][a-z0-9_-]*$')
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "passkey" (
	"id" text PRIMARY KEY,
	"name" text,
	"public_key" text NOT NULL,
	"user_id" text NOT NULL,
	"credential_id" text NOT NULL,
	"counter" integer NOT NULL,
	"device_type" text NOT NULL,
	"backed_up" boolean NOT NULL,
	"transports" text,
	"created_at" timestamp,
	"aaguid" text
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL UNIQUE,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"email" text NOT NULL UNIQUE,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "location_contacts_contact_id_idx" ON "location_contacts" ("contact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "location_contacts_one_primary_idx" ON "location_contacts" ("location_id") WHERE "is_primary";--> statement-breakpoint
CREATE INDEX "location_files_location_id_idx" ON "location_files" ("location_id");--> statement-breakpoint
CREATE INDEX "location_owners_user_id_idx" ON "location_owners" ("user_id");--> statement-breakpoint
CREATE INDEX "market_schedules_location_id_idx" ON "market_schedules" ("location_id");--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON "account" ("user_id");--> statement-breakpoint
CREATE INDEX "passkey_userId_idx" ON "passkey" ("user_id");--> statement-breakpoint
CREATE INDEX "passkey_credentialID_idx" ON "passkey" ("credential_id");--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON "session" ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" ("identifier");--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_created_by_user_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_updated_by_user_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "editors" ADD CONSTRAINT "editors_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "location_contacts" ADD CONSTRAINT "location_contacts_location_id_locations_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "location_contacts" ADD CONSTRAINT "location_contacts_contact_id_contacts_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "location_files" ADD CONSTRAINT "location_files_location_id_locations_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "location_files" ADD CONSTRAINT "location_files_created_by_user_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "location_files" ADD CONSTRAINT "location_files_updated_by_user_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "location_owners" ADD CONSTRAINT "location_owners_location_id_locations_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "location_owners" ADD CONSTRAINT "location_owners_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_created_by_user_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_updated_by_user_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "market_schedules" ADD CONSTRAINT "market_schedules_location_id_locations_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "market_schedules" ADD CONSTRAINT "market_schedules_created_by_user_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "market_schedules" ADD CONSTRAINT "market_schedules_updated_by_user_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "site_sections" ADD CONSTRAINT "site_sections_created_by_user_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "site_sections" ADD CONSTRAINT "site_sections_updated_by_user_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "passkey" ADD CONSTRAINT "passkey_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;
--> statement-breakpoint
-- The profile image points at one of the location's own files; deleting the
-- file clears only the pointer (PG15+ column list). Drizzle can't express it.
ALTER TABLE "locations" ADD CONSTRAINT "locations_profile_file_fkey"
  FOREIGN KEY ("id", "profile_file_id")
  REFERENCES "location_files" ("location_id", "id")
  ON DELETE SET NULL ("profile_file_id");
--> statement-breakpoint
create trigger contacts_set_audit_fields before insert or update on public.contacts
  for each row execute function public.set_audit_fields();
--> statement-breakpoint
create trigger location_files_set_audit_fields before insert or update on public.location_files
  for each row execute function public.set_audit_fields();
--> statement-breakpoint
create trigger locations_set_audit_fields before insert or update on public.locations
  for each row execute function public.set_audit_fields();
--> statement-breakpoint
create trigger market_schedules_set_audit_fields before insert or update on public.market_schedules
  for each row execute function public.set_audit_fields();
--> statement-breakpoint
create trigger site_sections_set_audit_fields before insert or update on public.site_sections
  for each row execute function public.set_audit_fields();
--> statement-breakpoint
create trigger locations_status_editor_only before update on public.locations
  for each row execute function public.locations_status_editor_only();
--> statement-breakpoint
create trigger contacts_link_guard before insert or update on public.contacts
  for each row execute function public.contacts_link_guard();
--> statement-breakpoint
-- Slots the app renders (SECTION_KEYS in lib/sections.ts).
insert into public.site_sections (key) values ('top'), ('footer') on conflict do nothing;
