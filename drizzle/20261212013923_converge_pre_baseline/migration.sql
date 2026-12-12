-- Brings a database built before the baseline (Supabase, via drizzle-archive/
-- then `npm run db:mark-baseline`) to the baseline's shape: no RLS, no
-- policies, no app_user-scoped functions, pgcrypto-free gen_ksuid, triggers
-- keyed on app.user_id. A no-op on databases built from the baseline.
-- The app_user role and its grants are left alone: unused, and harmless.
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies where schemaname = 'public'
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace
      and c.relkind = 'r' and c.relrowsecurity
  loop
    execute format('alter table public.%I disable row level security', r.relname);
  end loop;
end
$$;
--> statement-breakpoint
drop function if exists public.is_editor();
--> statement-breakpoint
drop function if exists public.owns_all_contact_locations(text);
--> statement-breakpoint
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
