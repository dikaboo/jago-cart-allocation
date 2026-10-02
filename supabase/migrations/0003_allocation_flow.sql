-- Allocation flow for the MVP.
-- The RPC is the only write path used by regular/daily users so the
-- one-user/one-cart rules are checked atomically in the database.

drop policy if exists "users can view own allocations" on public.allocations;
drop policy if exists "authenticated users can view cycle allocations" on public.allocations;

create policy "authenticated users can view cycle allocations"
on public.allocations for select
to authenticated
using (true);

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

-- Give the local MVP a real upcoming cycle after this migration is run.
-- The business windows remain controlled by the timestamps below.
with cycle_window as (
  select (timezone('Asia/Jakarta', now())::date + 1) as allocation_date
)
insert into public.allocation_cycles (
  allocation_date,
  status,
  regular_start,
  regular_end,
  daily_start,
  daily_end,
  finalization_time
)
select
  allocation_date,
  'REGULAR_OPEN'::public.cycle_status,
  ((allocation_date::timestamp + time '20:00') at time zone 'Asia/Jakarta'),
  ((allocation_date::timestamp + time '22:00') at time zone 'Asia/Jakarta'),
  ((allocation_date::timestamp + time '22:00') at time zone 'Asia/Jakarta'),
  ((allocation_date::timestamp + time '23:00') at time zone 'Asia/Jakarta'),
  ((allocation_date::timestamp + time '23:59:59') at time zone 'Asia/Jakarta')
from cycle_window
on conflict (allocation_date) do nothing;
