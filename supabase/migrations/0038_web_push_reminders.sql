-- Additive Web Push subscriptions and deduplicated reminder delivery logs.
-- Safe alongside existing production tables: does not alter users, carts,
-- allocation_cycles, allocations, or existing RPCs.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions(user_id);

create table if not exists public.push_notification_logs (
  id uuid primary key default gen_random_uuid(),
  allocation_cycle_id uuid not null references public.allocation_cycles(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  reminder_kind text not null check (
    reminder_kind in (
      'REGULAR_OPEN_5M',
      'REGULAR_CLOSE_5M',
      'REPLACEMENT_OPEN_5M',
      'REPLACEMENT_CLOSE_5M',
      'DAILY_OPEN_5M',
      'DAILY_CLOSE_5M'
    )
  ),
  target_timestamp timestamptz not null,
  sent_at timestamptz not null default now(),
  unique (allocation_cycle_id, user_id, reminder_kind, target_timestamp)
);

create index if not exists push_notification_logs_cycle_idx
  on public.push_notification_logs(allocation_cycle_id, reminder_kind);

alter table public.push_subscriptions enable row level security;
alter table public.push_notification_logs enable row level security;

grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;
grant all on public.push_notification_logs to service_role;

drop policy if exists "users can view own push subscriptions" on public.push_subscriptions;
create policy "users can view own push subscriptions"
  on public.push_subscriptions for select
  to authenticated
  using (
    user_id = public.current_user_id()
    or exists (
      select 1 from public.users u
      where u.auth_user_id = auth.uid()
        and u.role = 'ADMIN'
        and u.status = 'ACTIVE'
    )
  );

drop policy if exists "users can insert own push subscriptions" on public.push_subscriptions;
create policy "users can insert own push subscriptions"
  on public.push_subscriptions for insert
  to authenticated
  with check (user_id = public.current_user_id());

drop policy if exists "users can update own push subscriptions" on public.push_subscriptions;
create policy "users can update own push subscriptions"
  on public.push_subscriptions for update
  to authenticated
  using (user_id = public.current_user_id())
  with check (user_id = public.current_user_id());

drop policy if exists "users can delete own push subscriptions" on public.push_subscriptions;
create policy "users can delete own push subscriptions"
  on public.push_subscriptions for delete
  to authenticated
  using (user_id = public.current_user_id());

-- Smart pg_cron schedule example: evaluates timestamps locally inside Postgres (0 Vercel CPU!)
-- and ONLY dispatches an HTTP request during the exact H-5m windows (~4-6 calls/day max):
-- select cron.schedule(
--   'jago-cart-push-reminders',
--   '* * * * *',
--   $$
--   do $job$
--   begin
--     if exists (select 1 from public.push_subscriptions limit 1)
--        and exists (
--          select 1
--          from public.allocation_cycles c
--          where c.status <> 'FINAL'
--            and c.finalization_time > now()
--            and (
--              (now() >= c.regular_start - interval '5 minutes' and now() < c.regular_start)
--              or (now() >= c.regular_end - interval '5 minutes' and now() < c.regular_end)
--              or (now() >= c.daily_start - interval '5 minutes' and now() < c.daily_start)
--              or (now() >= c.daily_end - interval '5 minutes' and now() < c.daily_end)
--            )
--        ) then
--       perform net.http_post(
--         url := 'https://<your-domain>/api/cron/push-reminders',
--         headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>')
--       );
--     end if;
--   end
--   $job$;
--   $$
-- );

notify pgrst, 'reload schema';
