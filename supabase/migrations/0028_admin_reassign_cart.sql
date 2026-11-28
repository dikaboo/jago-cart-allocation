-- Temporary Admin-only correction path for an accidental cart selection.
-- The original allocation remains in history and is marked affected.

create or replace function public.admin_reassign_cart(
  p_cycle_id uuid,
  p_allocation_id uuid,
  p_target_user_id uuid,
  p_reason text default 'ADMIN_REASSIGNMENT'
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
  v_source record;
  v_target record;
  v_cart record;
  v_new_allocation_id uuid;
  v_reason text := coalesce(nullif(trim(p_reason), ''), 'ADMIN_REASSIGNMENT');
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

  if not found or v_cycle.status = 'FINAL' or now() >= v_cycle.finalization_time then
    raise exception 'CYCLE_FINALIZED';
  end if;

  select a.id, a.cart_id, a.user_id, a.allocation_type, a.status, a.affected_at
  into v_source
  from public.allocations as a
  where a.id = p_allocation_id
    and a.allocation_cycle_id = p_cycle_id
  for update;

  if not found then
    raise exception 'ALLOCATION_NOT_FOUND';
  end if;

  if v_source.status not in ('ALLOCATED', 'FINAL') or v_source.affected_at is not null then
    raise exception 'ALLOCATION_NOT_ACTIVE';
  end if;

  if v_source.user_id = p_target_user_id then
    raise exception 'TARGET_USER_INVALID';
  end if;

  select u.id, u.name, u.role, u.status
  into v_target
  from public.users as u
  where u.id = p_target_user_id
  for update;

  if not found or v_target.status <> 'ACTIVE' or v_target.role = 'ADMIN' then
    raise exception 'TARGET_USER_INVALID';
  end if;

  if exists (
    select 1
    from public.allocations as a
    where a.allocation_cycle_id = p_cycle_id
      and a.user_id = p_target_user_id
      and a.status in ('ALLOCATED', 'FINAL')
      and a.affected_at is null
  ) then
    raise exception 'TARGET_ALREADY_ALLOCATED';
  end if;

  select c.id, c.cart_number, c.status
  into v_cart
  from public.carts as c
  where c.id = v_source.cart_id
  for update;

  if not found then
    raise exception 'ALLOCATION_NOT_FOUND';
  end if;

  if v_cart.status <> 'ACTIVE' then
    raise exception 'CART_UNAVAILABLE';
  end if;

  update public.allocations
  set
    affected_at = now(),
    affected_reason = v_reason
  where id = v_source.id;

  insert into public.allocations (
    allocation_cycle_id,
    cart_id,
    user_id,
    allocation_type
  )
  values (
    p_cycle_id,
    v_source.cart_id,
    p_target_user_id,
    v_source.allocation_type
  )
  returning id into v_new_allocation_id;

  insert into public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    old_value,
    new_value,
    metadata
  )
  values (
    v_actor_id,
    'CART_REASSIGNED',
    'ALLOCATION',
    v_new_allocation_id,
    jsonb_build_object(
      'allocation_id', v_source.id,
      'user_id', v_source.user_id,
      'cart_id', v_source.cart_id
    ),
    jsonb_build_object(
      'allocation_id', v_new_allocation_id,
      'user_id', p_target_user_id,
      'cart_id', v_source.cart_id,
      'reason', v_reason
    ),
    jsonb_build_object('source', 'admin_reassign')
  );

  return query
  select v_new_allocation_id, v_cart.id, v_cart.cart_number::text, p_target_user_id, v_source.allocation_type;
end;
$$;

revoke all on function public.admin_reassign_cart(uuid, uuid, uuid, text) from public;
grant execute on function public.admin_reassign_cart(uuid, uuid, uuid, text) to authenticated;

-- Notify every open dashboard when an allocation is corrected directly in SQL.
create or replace function public.broadcast_allocation_updated()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform realtime.send(
    jsonb_build_object(
      'allocationId', new.id,
      'cartId', new.cart_id,
      'cycleId', new.allocation_cycle_id
    ),
    'allocation_updated',
    'allocation-updates',
    true
  );
  return new;
end;
$$;

drop trigger if exists allocations_broadcast_updated on public.allocations;
create trigger allocations_broadcast_updated
after update on public.allocations
for each row execute function public.broadcast_allocation_updated();

revoke all on function public.broadcast_allocation_updated() from public;

notify pgrst, 'reload schema';
