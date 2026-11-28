-- Replacement starts after the configured Regular window, including when
-- Admin uses a custom window. The affected user gets a fixed 30-minute
-- window; Daily users remain blocked by replacement_window_status meanwhile.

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

  -- The start is anchored to the configured Regular end. This means a
  -- custom Regular 19:00-21:00 produces a Replacement window 21:00-21:30,
  -- regardless of when the Admin creates the session during that window.
  v_start := v_cycle.regular_end;
  v_end := least(v_start + interval '30 minutes', v_cycle.finalization_time);

  if v_end <= v_start or v_now >= v_end then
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

notify pgrst, 'reload schema';
