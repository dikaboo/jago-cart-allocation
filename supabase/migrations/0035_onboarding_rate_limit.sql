-- Database-backed rate limit for the authenticated onboarding endpoint.
-- Signup itself remains protected by Supabase Auth rate limits; this protects
-- the profile creation endpoint from repeated authenticated submissions.

create table if not exists public.onboarding_rate_limits (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check (request_count >= 0)
);

alter table public.onboarding_rate_limits enable row level security;

create or replace function public.consume_onboarding_rate_limit()
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_auth_user_id uuid := auth.uid();
  v_now timestamptz := now();
  v_window_started_at timestamptz;
  v_request_count integer;
begin
  if v_auth_user_id is null then
    return false;
  end if;

  select window_started_at, request_count
  into v_window_started_at, v_request_count
  from public.onboarding_rate_limits
  where auth_user_id = v_auth_user_id
  for update;

  if not found then
    insert into public.onboarding_rate_limits (auth_user_id, window_started_at, request_count)
    values (v_auth_user_id, v_now, 1);
    return true;
  end if;

  if v_now >= v_window_started_at + interval '10 minutes' then
    update public.onboarding_rate_limits
    set window_started_at = v_now, request_count = 1
    where auth_user_id = v_auth_user_id;
    return true;
  end if;

  if v_request_count >= 5 then
    return false;
  end if;

  update public.onboarding_rate_limits
  set request_count = request_count + 1
  where auth_user_id = v_auth_user_id;

  return true;
end;
$$;

revoke all on public.onboarding_rate_limits from public, anon, authenticated;
revoke all on function public.consume_onboarding_rate_limit() from public, anon;
grant execute on function public.consume_onboarding_rate_limit() to authenticated;

notify pgrst, 'reload schema';
