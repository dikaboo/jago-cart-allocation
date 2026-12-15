-- Depot Broadcast Announcements & Self-Declared Rider Off-Days ("Besok Saya Libur").
-- 1. public.depot_announcements: Admin can publish 1 active depot-wide banner
--    (info / warning / urgent) with optional Web Push broadcast to all active riders.
-- 2. public.rider_off_days: REGULAR riders who know they are off tomorrow can release
--    their home cart for the active cycle early so peers can borrow it immediately,
--    while keeping their permanent home cart assignment intact for future cycles.

-- ─── 1. Depot Announcements ──────────────────────────────────────────────────
create table if not exists public.depot_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 120),
  message text not null check (char_length(trim(message)) between 1 and 600),
  tone text not null default 'info' check (tone in ('info', 'warning', 'urgent')),
  is_active boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists depot_announcements_active_idx
  on public.depot_announcements (is_active, created_at desc);

alter table public.depot_announcements enable row level security;

drop policy if exists depot_announcements_select_authenticated on public.depot_announcements;
create policy depot_announcements_select_authenticated
  on public.depot_announcements
  for select
  to authenticated
  using (is_active = true);

-- ─── 2. Rider Self-Declared Off-Days ─────────────────────────────────────────
create table if not exists public.rider_off_days (
  id uuid primary key default gen_random_uuid(),
  allocation_cycle_id uuid not null references public.allocation_cycles(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  cart_id uuid references public.carts(id) on delete set null,
  reason text check (reason is null or char_length(trim(reason)) <= 200),
  created_at timestamptz not null default now(),
  unique (allocation_cycle_id, user_id)
);

create index if not exists rider_off_days_cycle_idx
  on public.rider_off_days (allocation_cycle_id);

alter table public.rider_off_days enable row level security;

drop policy if exists rider_off_days_select_authenticated on public.rider_off_days;
create policy rider_off_days_select_authenticated
  on public.rider_off_days
  for select
  to authenticated
  using (true);

-- ─── 3. RPC: Declare Off-Day (Release Home Cart for 1 Cycle) ─────────────────
create or replace function public.declare_off_day(
  p_cycle_id uuid,
  p_reason text default null
)
returns table (
  off_day_id uuid,
  released_cart_id uuid,
  released_cart_number text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user record;
  v_cycle record;
  v_home_cart record;
  v_off_day_id uuid;
  v_clean_reason text;
begin
  select id, role, status
  into v_user
  from public.users
  where auth_user_id = auth.uid()
    and status = 'ACTIVE'
  for update;

  if not found then
    raise exception 'ACTIVE_USER_NOT_FOUND';
  end if;

  if v_user.role <> 'REGULAR' then
    raise exception 'OFF_DAY_REGULAR_ONLY';
  end if;

  select id, status, finalization_time
  into v_cycle
  from public.allocation_cycles
  where id = p_cycle_id
  for update;

  if not found then
    raise exception 'CYCLE_NOT_FOUND';
  end if;

  if v_cycle.status = 'FINAL' or now() >= v_cycle.finalization_time then
    raise exception 'CYCLE_FINALIZED';
  end if;

  if exists (
    select 1
    from public.allocations
    where allocation_cycle_id = p_cycle_id
      and user_id = v_user.id
      and status in ('ALLOCATED', 'FINAL')
      and affected_at is null
  ) then
    raise exception 'ALREADY_ALLOCATED_FOR_CYCLE';
  end if;

  select c.id, c.cart_number
  into v_home_cart
  from public.carts as c
  where c.assigned_user_id = v_user.id
  limit 1;

  v_clean_reason := nullif(trim(coalesce(p_reason, '')), '');

  -- Cancel any pending swap requests involving this rider for the cycle
  update public.cart_swap_requests
  set status = 'CANCELLED', responded_at = now()
  where allocation_cycle_id = p_cycle_id
    and status = 'PENDING'
    and (requester_user_id = v_user.id or target_user_id = v_user.id);

  insert into public.rider_off_days (
    allocation_cycle_id,
    user_id,
    cart_id,
    reason
  )
  values (
    p_cycle_id,
    v_user.id,
    v_home_cart.id,
    v_clean_reason
  )
  on conflict (allocation_cycle_id, user_id)
  do update set
    cart_id = excluded.cart_id,
    reason = excluded.reason
  returning id into v_off_day_id;

  insert into public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    new_value,
    metadata
  )
  values (
    v_user.id,
    'RIDER_DECLARED_OFF_DAY',
    'OFF_DAY',
    v_off_day_id,
    jsonb_build_object(
      'cycle_id', p_cycle_id,
      'released_cart_id', v_home_cart.id,
      'reason', v_clean_reason
    ),
    jsonb_build_object('source', 'off_day_rpc')
  );

  return query select v_off_day_id, v_home_cart.id, v_home_cart.cart_number::text;
end;
$$;

revoke all on function public.declare_off_day(uuid, text) from public;
grant execute on function public.declare_off_day(uuid, text) to authenticated;

-- ─── 4. RPC: Cancel Off-Day (Reclaim Home Cart if Still Free) ────────────────
create or replace function public.cancel_off_day(
  p_cycle_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user record;
  v_cycle record;
  v_existing record;
begin
  select id, role, status
  into v_user
  from public.users
  where auth_user_id = auth.uid()
    and status = 'ACTIVE'
  for update;

  if not found then
    raise exception 'ACTIVE_USER_NOT_FOUND';
  end if;

  select id, status, finalization_time
  into v_cycle
  from public.allocation_cycles
  where id = p_cycle_id
  for update;

  if not found then
    raise exception 'CYCLE_NOT_FOUND';
  end if;

  if v_cycle.status = 'FINAL' or now() >= v_cycle.finalization_time then
    raise exception 'CYCLE_FINALIZED';
  end if;

  select id, cart_id
  into v_existing
  from public.rider_off_days
  where allocation_cycle_id = p_cycle_id
    and user_id = v_user.id
  for update;

  if not found then
    return false;
  end if;

  -- If someone else already took the released home cart for this cycle, cannot reclaim automatically
  if v_existing.cart_id is not null and exists (
    select 1
    from public.allocations
    where allocation_cycle_id = p_cycle_id
      and cart_id = v_existing.cart_id
      and status in ('ALLOCATED', 'FINAL')
      and affected_at is null
  ) then
    raise exception 'RELEASED_CART_ALREADY_TAKEN';
  end if;

  delete from public.rider_off_days where id = v_existing.id;

  insert into public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    old_value,
    metadata
  )
  values (
    v_user.id,
    'RIDER_CANCELLED_OFF_DAY',
    'OFF_DAY',
    v_existing.id,
    jsonb_build_object('cycle_id', p_cycle_id, 'cart_id', v_existing.cart_id),
    jsonb_build_object('source', 'off_day_rpc')
  );

  return true;
end;
$$;

revoke all on function public.cancel_off_day(uuid) from public;
grant execute on function public.cancel_off_day(uuid) to authenticated;

-- ─── 5. Upgrade allocate_cart to respect Self-Declared Off-Days ──────────────
create or replace function public.allocate_cart(p_cycle_id uuid, p_cart_id uuid)
returns table (
  allocation_id uuid,
  cart_number text,
  allocation_type public.allocation_type
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user record;
  v_cycle record;
  v_cart record;
  v_session record;
  v_home_cart_id uuid;
  v_holder_is_off boolean := false;
  v_allocation_id uuid;
  v_type public.allocation_type;
begin
  select id, role, status
  into v_user
  from public.users
  where auth_user_id = auth.uid()
    and status = 'ACTIVE'
  for update;

  if not found then
    raise exception 'ACTIVE_USER_NOT_FOUND';
  end if;

  if v_user.role = 'ADMIN' then
    raise exception 'ADMIN_CANNOT_ALLOCATE';
  end if;

  select id, status, regular_start, regular_end, daily_start, daily_end, finalization_time
  into v_cycle
  from public.allocation_cycles
  where id = p_cycle_id
  for update;

  if not found then
    raise exception 'CYCLE_NOT_FOUND';
  end if;

  if v_cycle.status = 'FINAL' or now() >= v_cycle.finalization_time then
    raise exception 'CYCLE_FINALIZED';
  end if;

  if exists (
    select 1
    from public.rider_off_days
    where allocation_cycle_id = p_cycle_id
      and user_id = v_user.id
  ) then
    raise exception 'USER_DECLARED_OFF_DAY';
  end if;

  select rs.id, rs.replacement_start, rs.replacement_end
  into v_session
  from public.replacement_sessions as rs
  where rs.allocation_cycle_id = p_cycle_id
    and rs.user_id = v_user.id
    and rs.status = 'OPEN'
  order by rs.created_at desc
  limit 1
  for update;

  if found then
    if now() < v_session.replacement_start or now() >= v_session.replacement_end then
      raise exception 'REPLACEMENT_WINDOW_CLOSED';
    end if;
    v_type := 'REPLACEMENT';
  elsif exists (
    select 1
    from public.replacement_sessions as rs
    where rs.allocation_cycle_id = p_cycle_id
      and rs.status = 'OPEN'
      and now() >= rs.replacement_start
      and now() < rs.replacement_end
  ) then
    raise exception 'REPLACEMENT_WINDOW_ACTIVE';
  elsif v_user.role = 'REGULAR'
        and now() >= v_cycle.regular_start
        and now() < v_cycle.regular_end then
    v_type := 'REGULAR';
  elsif v_user.role = 'DAILY'
        and now() >= v_cycle.daily_start
        and now() < v_cycle.daily_end then
    v_type := 'DAILY';
  else
    raise exception 'ALLOCATION_WINDOW_CLOSED';
  end if;

  select c.id, c.cart_number, c.status, c.assigned_user_id
  into v_cart
  from public.carts as c
  where c.id = p_cart_id
  for update;

  if not found then
    raise exception 'CART_NOT_FOUND';
  end if;

  if v_cart.status <> 'ACTIVE' then
    raise exception 'CART_UNAVAILABLE';
  end if;

  -- Enforce Home Cart Route Lock during REGULAR window, unless the cart's holder declared off-day
  if v_type = 'REGULAR' then
    select c.id into v_home_cart_id
    from public.carts as c
    where c.assigned_user_id = v_user.id
    limit 1;

    if v_home_cart_id is not null and p_cart_id <> v_home_cart_id then
      raise exception 'NOT_ASSIGNED_HOME_CART';
    end if;

    if v_cart.assigned_user_id is not null and v_cart.assigned_user_id <> v_user.id then
      select exists (
        select 1
        from public.rider_off_days as rod
        where rod.allocation_cycle_id = p_cycle_id
          and rod.user_id = v_cart.assigned_user_id
      ) into v_holder_is_off;

      if not v_holder_is_off then
        raise exception 'CART_RESERVED_FOR_HOLDER';
      end if;
    end if;
  end if;

  if exists (
    select 1
    from public.allocations
    where allocation_cycle_id = p_cycle_id
      and cart_id = p_cart_id
      and status in ('ALLOCATED', 'FINAL')
      and affected_at is null
  ) then
    raise exception 'CART_ALREADY_ALLOCATED';
  end if;

  if exists (
    select 1
    from public.allocations
    where allocation_cycle_id = p_cycle_id
      and user_id = v_user.id
      and status in ('ALLOCATED', 'FINAL')
      and affected_at is null
  ) then
    raise exception 'USER_ALREADY_ALLOCATED';
  end if;

  insert into public.allocations (
    allocation_cycle_id,
    cart_id,
    user_id,
    allocation_type
  )
  values (p_cycle_id, p_cart_id, v_user.id, v_type)
  returning id into v_allocation_id;

  if v_session.id is not null then
    update public.replacement_sessions
    set
      status = 'COMPLETED',
      replacement_allocation_id = v_allocation_id,
      completed_at = now()
    where id = v_session.id;
  end if;

  insert into public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    new_value,
    metadata
  )
  values (
    v_user.id,
    case when v_session.id is not null then 'CART_REPLACED' else 'CART_ALLOCATED' end,
    'ALLOCATION',
    v_allocation_id,
    jsonb_build_object(
      'cycle_id', p_cycle_id,
      'cart_id', p_cart_id,
      'allocation_type', v_type,
      'replacement_session_id', v_session.id
    ),
    jsonb_build_object('source', 'allocation_rpc')
  );

  return query select v_allocation_id, v_cart.cart_number::text, v_type;
end;
$$;

revoke all on function public.allocate_cart(uuid, uuid) from public;
grant execute on function public.allocate_cart(uuid, uuid) to authenticated;

-- ─── 6. Ensure explicit privileges for authenticated & service_role ──────────
grant select on public.cart_swap_requests to authenticated;
grant select on public.depot_announcements to authenticated;
grant select on public.rider_off_days to authenticated;
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;

