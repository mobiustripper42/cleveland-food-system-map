create trigger events_set_audit_fields before insert or update on public.events
  for each row execute function public.set_audit_fields();
--> statement-breakpoint
-- Site-wide events (location_id null) are editor-only. The app checks too;
-- this catches a write in asUser() that forgot to. Covers creating one,
-- changing or deleting one, and moving a location's event to site-wide.
create or replace function public.events_site_editor_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.current_user_id() is not null
    and (
      (tg_op <> 'DELETE' and new.location_id is null)
      or (tg_op <> 'INSERT' and old.location_id is null)
    )
    and not exists (
      select 1 from public.editors where user_id = public.current_user_id()
    )
  then
    raise exception 'only editors can manage site-wide events'
      using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;
--> statement-breakpoint
create trigger events_site_editor_only before insert or update or delete on public.events
  for each row execute function public.events_site_editor_only();
