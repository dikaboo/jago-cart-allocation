-- Regular Home Carts ("Cart Pegangan") & Mutual 1-Day Cart Swaps ("Tukar Cart 2 Pihak").
-- 1. Each REGULAR rider can be assigned 1 permanent home cart on public.carts(assigned_user_id).
--    Editable anytime by Admin (including when a rider resigns); automatically detached if
--    a user is deactivated/revoked or changed away from REGULAR.
-- 2. During the Regular window, REGULAR riders with a home cart can only confirm their own
--    home cart (preventing misclicks), while reserved home carts cannot be taken by others.
--    Unconfirmed home carts remain open for Replacement (21:00–21:30) and Daily (21:30–23:00).
-- 3. Mutual Swap Requests allow two REGULAR riders to swap carts for the active cycle only
--    upon mutual consent (no Admin approval required; full audit trail preserved).

alter table public.carts
  add column if not exists assigned_user_id uuid references public.users(id) on delete set null;

create unique index if not exists carts_assigned_user_id_unique
  on public.carts (assigned_user_id)
  where assigned_user_id is not null;

-- Automatically detach home cart if user resigns (INACTIVE) or changes role away from REGULAR
create or replace function public.sync_detached_home_cart_on_user_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status <> 'ACTIVE'::public.user_status or new.role <> 'REGULAR'::public.user_role then
    update public.carts
    set assigned_user_id = null, updated_at = now()
    where assigned_user_id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_detached_home_cart_on_user_change() from public, anon, authenticated;

drop trigger if exists users_detach_home_cart_on_inactive_or_role on public.users;
create trigger users_detach_home_cart_on_inactive_or_role
after update of status, role on public.users
for each row execute function public.sync_detached_home_cart_on_user_change();

-- Safe minimal view so authenticated riders can see whose Regular home cart a unit is
-- (for requesting swaps) without exposing email, employee_id, or talenta_id.
drop view if exists public.cart_home_assignments;
create view public.cart_home_assignments as
select
  c.id as cart_id,
  c.cart_number,
  c.assigned_user_id,
  u.name as assigned_user_name
from public.carts as c
join public.users as u on u.id = c.assigned_user_id
where u.status = 'ACTIVE'
  and u.role = 'REGULAR';

revoke all on public.cart_home_assignments from public;
grant select on public.cart_home_assignments to authenticated;

-- Admin RPC: set, replace (e.g. resign replacement), or clear a cart's Regular holder
create or replace function public.admin_set_cart_holder(
  p_cart_id uuid,
  p_user_id uuid default null
)
returns table (
  cart_id uuid,
  cart_number text,
  assigned_user_id uuid
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_id uuid;
  v_cart record;
  v_target_user record;
  v_prev_cart_id uuid;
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

  select c.id, c.cart_number, c.assigned_user_id
  into v_cart
  from public.carts as c
  where c.id = p_cart_id
  for update;

  if not found then
    raise exception 'CART_NOT_FOUND';
  end if;

  if p_user_id is not null then
    select u.id, u.name, u.role, u.status
    into v_target_user
    from public.users as u
    where u.id = p_user_id
    for update;

    if not found or v_target_user.status <> 'ACTIVE' or v_target_user.role <> 'REGULAR' then
      raise exception 'HOLDER_MUST_BE_ACTIVE_REGULAR';
    end if;

    -- If this Regular user previously held another cart, detach the old cart cleanly
    select c.id into v_prev_cart_id
    from public.carts as c
    where c.assigned_user_id = p_user_id
      and c.id <> p_cart_id
    for update;

    if found then
      update public.carts
      set assigned_user_id = null, updated_at = now()
      where id = v_prev_cart_id;
    end if;
  end if;

  update public.carts
  set assigned_user_id = p_user_id, updated_at = now()
  where id = p_cart_id;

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
    case when p_user_id is null then 'CART_HOLDER_CLEARED' else 'CART_HOLDER_ASSIGNED' end,
    'CART',
    p_cart_id,
    jsonb_build_object('assigned_user_id', v_cart.assigned_user_id),
    jsonb_build_object('assigned_user_id', p_user_id, 'previous_user_cart_id', v_prev_cart_id),
    jsonb_build_object('source', 'admin_dashboard')
  );

  return query select v_cart.id, v_cart.cart_number::text, p_user_id;
end;
$$;

revoke all on function public.admin_set_cart_holder(uuid, uuid) from public;
grant execute on function public.admin_set_cart_holder(uuid, uuid) to authenticated;

-- Upgrade allocate_cart to enforce Regular Home Cart lock during Regular window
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

  -- Enforce Home Cart Route Lock during REGULAR window (not during REPLACEMENT or DAILY)
  if v_type = 'REGULAR' then
    select c.id into v_home_cart_id
    from public.carts as c
    where c.assigned_user_id = v_user.id
    limit 1;

    if v_home_cart_id is not null and p_cart_id <> v_home_cart_id then
      raise exception 'NOT_ASSIGNED_HOME_CART';
    end if;

    if v_cart.assigned_user_id is not null and v_cart.assigned_user_id <> v_user.id then
      raise exception 'CART_RESERVED_FOR_HOLDER';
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

-- ─── Mutual 1-Day Cart Swap Requests ─────────────────────────────────────────
create table if not exists public.cart_swap_requests (
  id uuid primary key default gen_random_uuid(),
  allocation_cycle_id uuid not null references public.allocation_cycles(id) on delete cascade,
  requester_user_id uuid not null references public.users(id) on delete cascade,
  requester_cart_id uuid not null references public.carts(id) on delete cascade,
  target_user_id uuid not null references public.users(id) on delete cascade,
  target_cart_id uuid not null references public.carts(id) on delete cascade,
  note text,
  status text not null default 'PENDING' check (
    status in ('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'EXPIRED')
  ),
  resolution_mode text check (
    resolution_mode is null or resolution_mode in ('SWAP', 'LEND_OFFDAY')
  ),
  created_at timestamptz not null default now(),
  responded_at timestamptz
);

create unique index if not exists cart_swap_one_pending_per_requester_idx
  on public.cart_swap_requests (allocation_cycle_id, requester_user_id)
  where status = 'PENDING';

create index if not exists cart_swap_cycle_target_idx
  on public.cart_swap_requests (allocation_cycle_id, target_user_id, status);

alter table public.cart_swap_requests enable row level security;

drop policy if exists "participants and admins can view swap requests" on public.cart_swap_requests;
create policy "participants and admins can view swap requests"
  on public.cart_swap_requests for select
  to authenticated
  using (
    requester_user_id = public.current_user_id()
    or target_user_id = public.current_user_id()
    or public.is_active_admin()
  );

-- Realtime broadcast trigger for instant swap UI updates
create or replace function public.broadcast_swap_updated()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform realtime.send(
    jsonb_build_object(
      'swapId', case when tg_op = 'DELETE' then old.id else new.id end,
      'cycleId', case when tg_op = 'DELETE' then old.allocation_cycle_id else new.allocation_cycle_id end,
      'requesterUserId', case when tg_op = 'DELETE' then old.requester_user_id else new.requester_user_id end,
      'targetUserId', case when tg_op = 'DELETE' then old.target_user_id else new.target_user_id end,
      'status', case when tg_op = 'DELETE' then old.status else new.status end
    ),
    'swap_updated',
    'allocation-updates',
    true
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.broadcast_swap_updated() from public;

drop trigger if exists cart_swap_requests_broadcast_updated on public.cart_swap_requests;
create trigger cart_swap_requests_broadcast_updated
after insert or update or delete on public.cart_swap_requests
for each row execute function public.broadcast_swap_updated();

-- Create Swap Request RPC
create or replace function public.create_cart_swap_request(
  p_cycle_id uuid,
  p_target_cart_id uuid,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_requester record;
  v_cycle record;
  v_requester_cart_id uuid;
  v_requester_cart record;
  v_target_cart record;
  v_target_user_id uuid;
  v_target_user record;
  v_swap_id uuid;
begin
  select id, name, role, status
  into v_requester
  from public.users
  where auth_user_id = auth.uid()
    and status = 'ACTIVE'
  for update;

  if not found then
    raise exception 'ACTIVE_USER_NOT_FOUND';
  end if;

  if v_requester.role <> 'REGULAR' then
    raise exception 'SWAP_REGULAR_ONLY';
  end if;

  select id, status, regular_start, regular_end, finalization_time
  into v_cycle
  from public.allocation_cycles
  where id = p_cycle_id
  for update;

  if not found or v_cycle.status = 'FINAL' or now() >= v_cycle.finalization_time then
    raise exception 'CYCLE_FINALIZED';
  end if;

  if now() < v_cycle.regular_start or now() >= v_cycle.regular_end then
    raise exception 'SWAP_WINDOW_CLOSED';
  end if;

  -- Determine requester's effective cart (active allocation in this cycle, else assigned home cart)
  select a.cart_id into v_requester_cart_id
  from public.allocations as a
  where a.allocation_cycle_id = p_cycle_id
    and a.user_id = v_requester.id
    and a.status in ('ALLOCATED', 'FINAL')
    and a.affected_at is null
  limit 1;

  if v_requester_cart_id is null then
    select c.id into v_requester_cart_id
    from public.carts as c
    where c.assigned_user_id = v_requester.id
    limit 1;
  end if;

  if v_requester_cart_id is null then
    raise exception 'REQUESTER_HAS_NO_CART';
  end if;

  if v_requester_cart_id = p_target_cart_id then
    raise exception 'CANNOT_SWAP_SAME_CART';
  end if;

  select c.id, c.cart_number, c.status
  into v_requester_cart
  from public.carts as c
  where c.id = v_requester_cart_id;

  if v_requester_cart.status <> 'ACTIVE' then
    raise exception 'REQUESTER_CART_UNAVAILABLE';
  end if;

  select c.id, c.cart_number, c.status, c.assigned_user_id
  into v_target_cart
  from public.carts as c
  where c.id = p_target_cart_id;

  if not found then
    raise exception 'CART_NOT_FOUND';
  end if;

  if v_target_cart.status <> 'ACTIVE' then
    raise exception 'CART_UNAVAILABLE';
  end if;

  -- Determine target cart's current owner (active allocation in this cycle, else assigned home holder)
  select a.user_id into v_target_user_id
  from public.allocations as a
  where a.allocation_cycle_id = p_cycle_id
    and a.cart_id = p_target_cart_id
    and a.status in ('ALLOCATED', 'FINAL')
    and a.affected_at is null
  limit 1;

  if v_target_user_id is null then
    v_target_user_id := v_target_cart.assigned_user_id;
  end if;

  if v_target_user_id is null or v_target_user_id = v_requester.id then
    raise exception 'TARGET_CART_HAS_NO_OWNER';
  end if;

  select u.id, u.role, u.status
  into v_target_user
  from public.users as u
  where u.id = v_target_user_id;

  if not found or v_target_user.status <> 'ACTIVE' or v_target_user.role <> 'REGULAR' then
    raise exception 'TARGET_USER_INVALID';
  end if;

  if exists (
    select 1 from public.cart_swap_requests
    where allocation_cycle_id = p_cycle_id
      and requester_user_id = v_requester.id
      and status = 'PENDING'
  ) then
    raise exception 'SWAP_ALREADY_PENDING';
  end if;

  insert into public.cart_swap_requests (
    allocation_cycle_id,
    requester_user_id,
    requester_cart_id,
    target_user_id,
    target_cart_id,
    note
  )
  values (
    p_cycle_id,
    v_requester.id,
    v_requester_cart_id,
    v_target_user_id,
    p_target_cart_id,
    nullif(btrim(coalesce(p_note, '')), '')
  )
  returning id into v_swap_id;

  insert into public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    new_value,
    metadata
  )
  values (
    v_requester.id,
    'CART_SWAP_REQUESTED',
    'CART_SWAP',
    v_swap_id,
    jsonb_build_object(
      'cycle_id', p_cycle_id,
      'requester_user_id', v_requester.id,
      'requester_cart_id', v_requester_cart_id,
      'target_user_id', v_target_user_id,
      'target_cart_id', p_target_cart_id
    ),
    jsonb_build_object('source', 'swap_rpc')
  );

  return v_swap_id;
end;
$$;

revoke all on function public.create_cart_swap_request(uuid, uuid, text) from public;
grant execute on function public.create_cart_swap_request(uuid, uuid, text) to authenticated;

-- Respond to Swap Request RPC ('ACCEPT', 'ACCEPT_LEND', 'REJECT', 'CANCEL')
create or replace function public.respond_cart_swap_request(
  p_request_id uuid,
  p_decision text
)
returns table (
  swap_id uuid,
  new_status text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor record;
  v_swap record;
  v_cycle record;
  v_req_cart record;
  v_tgt_cart record;
  v_req_alloc_id uuid;
  v_tgt_alloc_id uuid;
  v_decision text := upper(btrim(coalesce(p_decision, '')));
begin
  if v_decision not in ('ACCEPT', 'ACCEPT_LEND', 'REJECT', 'CANCEL') then
    raise exception 'INVALID_SWAP_DECISION';
  end if;

  select id, role, status
  into v_actor
  from public.users
  where auth_user_id = auth.uid()
    and status = 'ACTIVE'
  for update;

  if not found then
    raise exception 'ACTIVE_USER_NOT_FOUND';
  end if;

  select *
  into v_swap
  from public.cart_swap_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'SWAP_NOT_FOUND';
  end if;

  if v_swap.status <> 'PENDING' then
    raise exception 'SWAP_NO_LONGER_PENDING';
  end if;

  if v_decision = 'CANCEL' then
    if v_actor.id <> v_swap.requester_user_id then
      raise exception 'ONLY_REQUESTER_CAN_CANCEL';
    end if;

    update public.cart_swap_requests
    set status = 'CANCELLED', responded_at = now()
    where id = p_request_id;

    return query select v_swap.id, 'CANCELLED'::text;
    return;
  end if;

  if v_actor.id <> v_swap.target_user_id then
    raise exception 'ONLY_TARGET_CAN_RESPOND';
  end if;

  if v_decision = 'REJECT' then
    update public.cart_swap_requests
    set status = 'REJECTED', responded_at = now()
    where id = p_request_id;

    insert into public.audit_logs (
      actor_id, action, entity_type, entity_id, new_value, metadata
    ) values (
      v_actor.id,
      'CART_SWAP_REJECTED',
      'CART_SWAP',
      v_swap.id,
      jsonb_build_object('cycle_id', v_swap.allocation_cycle_id),
      jsonb_build_object('source', 'swap_rpc')
    );

    return query select v_swap.id, 'REJECTED'::text;
    return;
  end if;

  -- v_decision = 'ACCEPT'
  select id, status, regular_start, regular_end, finalization_time
  into v_cycle
  from public.allocation_cycles
  where id = v_swap.allocation_cycle_id
  for update;

  if not found or v_cycle.status = 'FINAL' or now() >= v_cycle.finalization_time then
    update public.cart_swap_requests set status = 'EXPIRED', responded_at = now() where id = p_request_id;
    raise exception 'CYCLE_FINALIZED';
  end if;

  if now() < v_cycle.regular_start or now() >= v_cycle.regular_end then
    update public.cart_swap_requests set status = 'EXPIRED', responded_at = now() where id = p_request_id;
    raise exception 'SWAP_WINDOW_CLOSED';
  end if;

  -- Lock both carts in deterministic ID order to avoid deadlocks
  perform 1 from public.carts
  where id in (v_swap.requester_cart_id, v_swap.target_cart_id)
  order by id
  for update;

  select id, cart_number, status, assigned_user_id into v_req_cart
  from public.carts where id = v_swap.requester_cart_id;

  select id, cart_number, status, assigned_user_id into v_tgt_cart
  from public.carts where id = v_swap.target_cart_id;

  if v_tgt_cart.status <> 'ACTIVE' or (v_decision = 'ACCEPT' and v_req_cart.status <> 'ACTIVE') then
    raise exception 'CART_UNAVAILABLE';
  end if;

  -- Verify neither cart has been taken by a third party AND neither participant switched carts
  if (
    v_decision = 'ACCEPT' and exists (
      select 1 from public.allocations
      where allocation_cycle_id = v_swap.allocation_cycle_id
        and cart_id = v_swap.requester_cart_id
        and status in ('ALLOCATED', 'FINAL')
        and affected_at is null
        and user_id <> v_swap.requester_user_id
    )
  ) or exists (
    select 1 from public.allocations
    where allocation_cycle_id = v_swap.allocation_cycle_id
      and cart_id = v_swap.target_cart_id
      and status in ('ALLOCATED', 'FINAL')
      and affected_at is null
      and user_id <> v_swap.target_user_id
  ) or exists (
    select 1 from public.allocations
    where allocation_cycle_id = v_swap.allocation_cycle_id
      and user_id = v_swap.requester_user_id
      and status in ('ALLOCATED', 'FINAL')
      and affected_at is null
      and cart_id <> v_swap.requester_cart_id
  ) or exists (
    select 1 from public.allocations
    where allocation_cycle_id = v_swap.allocation_cycle_id
      and user_id = v_swap.target_user_id
      and status in ('ALLOCATED', 'FINAL')
      and affected_at is null
      and cart_id <> v_swap.target_cart_id
  ) then
    raise exception 'SWAP_CART_OWNERSHIP_CHANGED';
  end if;

  -- Archive any existing active allocations for both riders in this cycle so history stays intact
  -- (For ACCEPT_LEND, this also releases requester's original cart so Daily riders can use it!)
  update public.allocations
  set
    affected_at = now(),
    affected_reason = case when v_decision = 'ACCEPT_LEND' then 'CART_BORROW_OFFDAY' else 'MUTUAL_CART_SWAP' end
  where allocation_cycle_id = v_swap.allocation_cycle_id
    and user_id in (v_swap.requester_user_id, v_swap.target_user_id)
    and status in ('ALLOCATED', 'FINAL')
    and affected_at is null;

  -- Requester always receives target_cart_id for this cycle
  insert into public.allocations (allocation_cycle_id, cart_id, user_id, allocation_type)
  values (v_swap.allocation_cycle_id, v_swap.target_cart_id, v_swap.requester_user_id, 'REGULAR')
  returning id into v_req_alloc_id;

  -- Only allocate requester_cart_id to target if target is ALSO working tomorrow ('ACCEPT' swap);
  -- when 'ACCEPT_LEND' (target is off tomorrow), target stays unallocated and requester_cart_id stays FREE for Daily!
  if v_decision = 'ACCEPT' then
    insert into public.allocations (allocation_cycle_id, cart_id, user_id, allocation_type)
    values (v_swap.allocation_cycle_id, v_swap.requester_cart_id, v_swap.target_user_id, 'REGULAR')
    returning id into v_tgt_alloc_id;
  else
    v_tgt_alloc_id := null;
  end if;

  update public.cart_swap_requests
  set
    status = 'ACCEPTED',
    resolution_mode = case when v_decision = 'ACCEPT_LEND' then 'LEND_OFFDAY' else 'SWAP' end,
    responded_at = now()
  where id = p_request_id;

  -- Auto-cancel any other pending swap requests involving these users or target cart in this cycle
  update public.cart_swap_requests
  set status = 'CANCELLED', responded_at = now()
  where allocation_cycle_id = v_swap.allocation_cycle_id
    and id <> p_request_id
    and status = 'PENDING'
    and (
      requester_user_id in (v_swap.requester_user_id, v_swap.target_user_id)
      or target_user_id in (v_swap.requester_user_id, v_swap.target_user_id)
      or target_cart_id = v_swap.target_cart_id
      or (v_decision = 'ACCEPT' and (requester_cart_id = v_swap.requester_cart_id or target_cart_id = v_swap.requester_cart_id))
    );

  insert into public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    new_value,
    metadata
  )
  values (
    v_actor.id,
    case when v_decision = 'ACCEPT_LEND' then 'CART_LOANED_FOR_CYCLE' else 'CART_SWAP_ACCEPTED' end,
    'CART_SWAP',
    v_swap.id,
    jsonb_build_object(
      'cycle_id', v_swap.allocation_cycle_id,
      'mode', case when v_decision = 'ACCEPT_LEND' then 'LEND_OFFDAY' else 'SWAP' end,
      'requester_user_id', v_swap.requester_user_id,
      'requester_new_cart', v_tgt_cart.cart_number,
      'target_user_id', v_swap.target_user_id,
      'target_new_cart', case when v_decision = 'ACCEPT' then v_req_cart.cart_number else null end,
      'released_cart_for_daily', case when v_decision = 'ACCEPT_LEND' then v_req_cart.cart_number else null end,
      'requester_allocation_id', v_req_alloc_id,
      'target_allocation_id', v_tgt_alloc_id
    ),
    jsonb_build_object('source', 'swap_rpc')
  );

  return query select v_swap.id, (case when v_decision = 'ACCEPT_LEND' then 'ACCEPTED_LEND' else 'ACCEPTED' end)::text;
end;
$$;

revoke all on function public.respond_cart_swap_request(uuid, text) from public;
grant execute on function public.respond_cart_swap_request(uuid, text) to authenticated;
grant select on public.cart_swap_requests to authenticated;

notify pgrst, 'reload schema';
