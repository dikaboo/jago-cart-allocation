-- Bind one existing application account to one stable Talenta ID.
-- Existing users remain valid until Admin maps their Talenta ID.

alter table public.users
  add column if not exists talenta_id text;

create unique index if not exists users_talenta_id_lower_unique
  on public.users (lower(trim(talenta_id)))
  where talenta_id is not null and trim(talenta_id) <> '';

-- Keep the profile email in sync after Supabase Auth confirms an email change.
create or replace function public.sync_profile_email_from_auth()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.email is distinct from old.email then
    update public.users
    set email = lower(new.email), updated_at = now()
    where auth_user_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_profile_email_after_auth_update on auth.users;
create trigger sync_profile_email_after_auth_update
after update of email on auth.users
for each row execute function public.sync_profile_email_from_auth();

revoke all on function public.sync_profile_email_from_auth() from public;

notify pgrst, 'reload schema';
