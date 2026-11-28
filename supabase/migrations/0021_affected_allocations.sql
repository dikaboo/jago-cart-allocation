-- Preserve an allocation in history when its cart becomes unavailable, while
-- allowing the affected rider and cart to participate in a replacement
-- allocation during the same cycle.

alter table public.allocations
  drop constraint if exists allocations_allocation_cycle_id_cart_id_key;

alter table public.allocations
  drop constraint if exists allocations_allocation_cycle_id_user_id_key;

create unique index if not exists allocations_active_cycle_cart_unique
  on public.allocations (allocation_cycle_id, cart_id)
  where status in ('ALLOCATED', 'FINAL') and affected_at is null;

create unique index if not exists allocations_active_cycle_user_unique
  on public.allocations (allocation_cycle_id, user_id)
  where status in ('ALLOCATED', 'FINAL') and affected_at is null;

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

  if v_user.role = 'REGULAR'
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
    'CART_ALLOCATED',
    'ALLOCATION',
    v_allocation_id,
    jsonb_build_object(
      'cycle_id', p_cycle_id,
      'cart_id', p_cart_id,
      'allocation_type', v_type
    ),
    jsonb_build_object('source', 'allocation_rpc')
  );

  return query
  select v_allocation_id, v_cart.cart_number::text, v_type;
end;
$$;

revoke all on function public.allocate_cart(uuid, uuid) from public;
grant execute on function public.allocate_cart(uuid, uuid) to authenticated;

drop view if exists public.allocation_occupancy;
create view public.allocation_occupancy as
select allocation_cycle_id, cart_id, allocation_type, status
from public.allocations
where status in ('ALLOCATED', 'FINAL')
  and affected_at is null;

revoke all on public.allocation_occupancy from public;
grant select on public.allocation_occupancy to authenticated;

drop view if exists public.allocation_monitoring;
create view public.allocation_monitoring as
select
  a.allocation_cycle_id,
  a.cart_id,
  a.user_id,
  u.employee_id,
  u.email as user_email,
  u.name as user_name,
  a.allocation_type,
  a.status,
  a.allocated_at
from public.allocations as a
join public.users as u on u.id = a.user_id
where a.status in ('ALLOCATED', 'FINAL')
  and a.affected_at is null;

revoke all on public.allocation_monitoring from public;
grant select on public.allocation_monitoring to authenticated;

notify pgrst, 'reload schema';
