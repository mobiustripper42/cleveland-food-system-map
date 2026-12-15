ALTER TABLE "locations" ADD COLUMN "sprout" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_sprout_garden_only" CHECK (not "sprout" or "category" = 'garden');--> statement-breakpoint
-- Owners may update their locations, but sprout is editor-only. The app
-- checks too; this catches a write in asUser() that forgot to. A non-editor
-- may clear it only by moving the location out of `garden` (the check above
-- would reject the row otherwise).
create or replace function public.locations_sprout_editor_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.current_user_id() is not null
    and new.sprout is distinct from old.sprout
    and not (not new.sprout and new.category <> 'garden')
    and not exists (
      select 1 from public.editors where user_id = public.current_user_id()
    )
  then
    raise exception 'only editors can change a location''s Sprout program flag'
      using errcode = '42501';
  end if;
  return new;
end
$$;
--> statement-breakpoint
create trigger locations_sprout_editor_only before update on public.locations
  for each row execute function public.locations_sprout_editor_only();
