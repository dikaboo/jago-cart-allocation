-- Fix the allocation RPC response.
-- cart_number belongs to public.carts, not public.allocations.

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
  ) then
    raise exception 'CART_ALREADY_ALLOCATED';
  end if;

  if exists (
    select 1
    from public.allocations
    where allocation_cycle_id = p_cycle_id
      and user_id = v_user.id
      and status in ('ALLOCATED', 'FINAL')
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

  return query
  select v_allocation_id, v_cart.cart_number::text, v_type;
end;
$$;

revoke all on function public.allocate_cart(uuid, uuid) from public;
grant execute on function public.allocate_cart(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
