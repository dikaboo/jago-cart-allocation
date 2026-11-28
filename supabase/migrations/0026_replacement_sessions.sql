-- Replacement sessions for users whose assigned/selected cart is unavailable.
-- A replacement is a separate, auditable allocation type and is only usable
-- during the session window created by an active Admin.

alter type public.allocation_type add value if not exists 'REPLACEMENT';

create table if not exists public.replacement_sessions (
  id uuid primary key default gen_random_uuid(),
  allocation_cycle_id uuid not null references public.allocation_cycles(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  source_cart_id uuid not null references public.carts(id),
  original_allocation_id uuid references public.allocations(id) on delete set null,
  replacement_allocation_id uuid references public.allocations(id) on delete set null,
  status text not null default 'OPEN' check (status in ('OPEN', 'COMPLETED', 'EXPIRED', 'CANCELLED')),
  reason text not null default 'MAINTENANCE',
  replacement_start timestamptz not null,
  replacement_end timestamptz not null,
  created_by uuid not null references public.users(id),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

alter table public.replacement_sessions enable row level security;

create index if not exists replacement_sessions_user_cycle_idx
  on public.replacement_sessions (user_id, allocation_cycle_id, status);

create unique index if not exists replacement_sessions_one_open_per_user_cycle
  on public.replacement_sessions (allocation_cycle_id, user_id)
  where status = 'OPEN';

drop policy if exists "users can view own replacement sessions" on public.replacement_sessions;
create policy "users can view own replacement sessions"
on public.replacement_sessions for select
to authenticated
using (user_id = public.current_user_id() or public.is_active_admin());

create or replace function public.create_replacement_session(
  p_cycle_id uuid,
  p_user_id uuid,
  p_source_cart_id uuid,
  p_reason text default 'MAINTENANCE'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_id uuid;
  v_user record;
  v_cycle record;
  v_cart record;
  v_existing record;
  v_start timestamptz;
  v_end timestamptz;
  v_now timestamptz := now();
  v_session_id uuid;
  v_has_existing boolean := false;
begin
  select u.id
  into v_actor_id
  from public.users as u
  where u.auth_user_id = auth.uid()
    and u.role = 'ADMIN'
    and u.status = 'ACTIVE'
  for update;

  if not found then
    raise exception 'ADMIN_ONLY';
  end if;

  select u.id, u.name, u.role, u.status
  into v_user
  from public.users as u
  where u.id = p_user_id
  for update;

  if not found or v_user.status <> 'ACTIVE' or v_user.role = 'ADMIN' then
    raise exception 'REPLACEMENT_USER_INVALID';
  end if;

  select c.id, c.status, c.regular_end, c.daily_start, c.daily_end, c.finalization_time
  into v_cycle
  from public.allocation_cycles as c
  where c.id = p_cycle_id
  for update;

  if not found or v_cycle.status = 'FINAL' then
    raise exception 'CYCLE_FINALIZED';
  end if;

  select c.id, c.cart_number, c.status
  into v_cart
  from public.carts as c
  where c.id = p_source_cart_id
  for update;

  if not found then
    raise exception 'CART_NOT_FOUND';
  end if;

  if v_cart.status <> 'UNAVAILABLE' then
    raise exception 'SOURCE_CART_MUST_BE_UNAVAILABLE';
  end if;

  update public.replacement_sessions
  set
    status = 'EXPIRED',
    completed_at = coalesce(completed_at, v_now)
  where allocation_cycle_id = p_cycle_id
    and user_id = p_user_id
    and status = 'OPEN'
    and replacement_end <= v_now;

  if exists (
    select 1
    from public.replacement_sessions as rs
    where rs.allocation_cycle_id = p_cycle_id
      and rs.user_id = p_user_id
      and rs.status = 'OPEN'
  ) then
    raise exception 'REPLACEMENT_SESSION_EXISTS';
  end if;

  -- Prefer the affected source allocation when one exists. This supports
  -- carts that became unavailable before the Admin created the session.
  select a.id, a.cart_id
  into v_existing
  from public.allocations as a
  where a.allocation_cycle_id = p_cycle_id
    and a.user_id = p_user_id
    and a.cart_id = p_source_cart_id
    and a.status in ('ALLOCATED', 'FINAL')
  order by a.allocated_at desc
  limit 1
  for update;

  if found then
    v_has_existing := true;
    update public.allocations
    set
      affected_at = coalesce(affected_at, v_now),
      affected_reason = coalesce(affected_reason, coalesce(nullif(trim(p_reason), ''), 'MAINTENANCE'))
    where id = v_existing.id;
  elsif exists (
    select 1
    from public.allocations as a
    where a.allocation_cycle_id = p_cycle_id
      and a.user_id = p_user_id
      and a.status in ('ALLOCATED', 'FINAL')
      and a.affected_at is null
  ) then
    raise exception 'USER_ALREADY_ALLOCATED';
  end if;

  -- Before Regular: wait for the fixed gap after Regular.
  -- During/after Daily: give the affected Daily user a short window after Daily.
  if v_now < v_cycle.regular_end then
    v_start := v_cycle.regular_end;
  elsif v_now < v_cycle.daily_end then
    v_start := v_cycle.daily_end;
  else
    v_start := v_now;
  end if;

  -- Give the affected user enough time to choose a replacement. Daily users
  -- remain blocked while this window is active and continue afterwards.
  v_end := least(v_start + interval '30 minutes', v_cycle.finalization_time);
  if v_end <= v_start then
    raise exception 'REPLACEMENT_WINDOW_UNAVAILABLE';
  end if;

  insert into public.replacement_sessions (
    allocation_cycle_id,
    user_id,
    source_cart_id,
    original_allocation_id,
    reason,
    replacement_start,
    replacement_end,
    created_by
  )
  values (
    p_cycle_id,
    p_user_id,
    p_source_cart_id,
    case when v_has_existing then v_existing.id else null end,
    coalesce(nullif(trim(p_reason), ''), 'MAINTENANCE'),
    v_start,
    v_end,
    v_actor_id
  )
  returning id into v_session_id;

  insert into public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    new_value,
    metadata
  )
  values (
    v_actor_id,
    'REPLACEMENT_SESSION_CREATED',
    'REPLACEMENT_SESSION',
    v_session_id,
    jsonb_build_object(
      'cycle_id', p_cycle_id,
      'user_id', p_user_id,
      'source_cart_id', p_source_cart_id,
      'replacement_start', v_start,
      'replacement_end', v_end
    ),
    jsonb_build_object('source', 'admin_dashboard')
  );

  return v_session_id;
end;
$$;

revoke all on function public.create_replacement_session(uuid, uuid, uuid, text) from public;
grant execute on function public.create_replacement_session(uuid, uuid, uuid, text) to authenticated;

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

  select c.id, c.cart_number, c.status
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

create or replace function public.broadcast_replacement_updated()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform realtime.send(
    jsonb_build_object(
      'sessionId', case when tg_op = 'DELETE' then old.id else new.id end,
      'cycleId', case when tg_op = 'DELETE' then old.allocation_cycle_id else new.allocation_cycle_id end,
      'userId', case when tg_op = 'DELETE' then old.user_id else new.user_id end
    ),
    'replacement_updated',
    'allocation-updates',
    true
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists replacement_sessions_broadcast_updated on public.replacement_sessions;
create trigger replacement_sessions_broadcast_updated
after insert or update or delete on public.replacement_sessions
for each row execute function public.broadcast_replacement_updated();

revoke all on function public.broadcast_replacement_updated() from public;

-- Expose only aggregate replacement state so unaffected users can see that
-- Daily is temporarily paused without learning who is affected.
drop view if exists public.replacement_window_status;
create view public.replacement_window_status as
select
  allocation_cycle_id,
  bool_or(
    status = 'OPEN'
    and now() >= replacement_start
    and now() < replacement_end
  ) as is_active
from public.replacement_sessions
group by allocation_cycle_id;

revoke all on public.replacement_window_status from public;
grant select on public.replacement_window_status to authenticated;

notify pgrst, 'reload schema';
