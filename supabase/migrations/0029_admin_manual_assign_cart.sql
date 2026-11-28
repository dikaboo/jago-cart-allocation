-- Admin-only manual assignment for correcting operations or assigning a rider
-- who could not use the normal allocation window.

alter type public.allocation_type add value if not exists 'REPLACEMENT';

create or replace function public.admin_assign_cart(
  p_cycle_id uuid,
  p_cart_id uuid,
  p_user_id uuid,
  p_reason text default 'ADMIN_MANUAL_ASSIGNMENT'
)
returns table (
  allocation_id uuid,
  cart_id uuid,
  cart_number text,
  user_id uuid,
  allocation_type public.allocation_type
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_id uuid;
  v_cycle record;
  v_target record;
  v_cart record;
  v_session_id uuid;
  v_allocation_id uuid;
  v_type public.allocation_type;
  v_reason text := coalesce(nullif(trim(p_reason), ''), 'ADMIN_MANUAL_ASSIGNMENT');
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

  select c.id, c.status, c.finalization_time
  into v_cycle
  from public.allocation_cycles as c
  where c.id = p_cycle_id
  for update;

  if not found then
    raise exception 'CYCLE_NOT_FOUND';
  end if;

  if v_cycle.status = 'FINAL' or now() >= v_cycle.finalization_time then
    raise exception 'CYCLE_FINALIZED';
  end if;

  select u.id, u.name, u.role, u.status
  into v_target
  from public.users as u
  where u.id = p_user_id
  for update;

  if not found or v_target.status <> 'ACTIVE' or v_target.role = 'ADMIN' then
    raise exception 'TARGET_USER_INVALID';
  end if;

  if exists (
    select 1
    from public.allocations as a
    where a.allocation_cycle_id = p_cycle_id
      and a.user_id = p_user_id
      and a.status in ('ALLOCATED', 'FINAL')
      and a.affected_at is null
  ) then
    raise exception 'USER_ALREADY_ALLOCATED';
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
    from public.allocations as a
    where a.allocation_cycle_id = p_cycle_id
      and a.cart_id = p_cart_id
      and a.status in ('ALLOCATED', 'FINAL')
      and a.affected_at is null
  ) then
    raise exception 'CART_ALREADY_ALLOCATED';
  end if;

  select rs.id
  into v_session_id
  from public.replacement_sessions as rs
  where rs.allocation_cycle_id = p_cycle_id
    and rs.user_id = p_user_id
    and rs.status = 'OPEN'
  order by rs.created_at desc
  limit 1
  for update;

  if v_session_id is not null then
    v_type := 'REPLACEMENT';
  elsif v_target.role = 'DAILY' then
    v_type := 'DAILY';
  else
    v_type := 'REGULAR';
  end if;

  insert into public.allocations (
    allocation_cycle_id,
    cart_id,
    user_id,
    allocation_type
  )
  values (
    p_cycle_id,
    p_cart_id,
    p_user_id,
    v_type
  )
  returning id into v_allocation_id;

  if v_session_id is not null then
    update public.replacement_sessions
    set
      status = 'COMPLETED',
      replacement_allocation_id = v_allocation_id,
      completed_at = now()
    where id = v_session_id;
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
    v_actor_id,
    'CART_MANUALLY_ASSIGNED',
    'ALLOCATION',
    v_allocation_id,
    jsonb_build_object(
      'cycle_id', p_cycle_id,
      'cart_id', p_cart_id,
      'user_id', p_user_id,
      'allocation_type', v_type,
      'reason', v_reason,
      'replacement_session_id', v_session_id
    ),
    jsonb_build_object('source', 'admin_manual_assignment')
  );

  return query
  select v_allocation_id, v_cart.id, v_cart.cart_number::text, p_user_id, v_type;
end;
$$;

revoke all on function public.admin_assign_cart(uuid, uuid, uuid, text) from public;
grant execute on function public.admin_assign_cart(uuid, uuid, uuid, text) to authenticated;

notify pgrst, 'reload schema';
