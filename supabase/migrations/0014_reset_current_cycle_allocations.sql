-- Reset the current cycle's allocations without advancing the allocation date.
-- The cleared allocation snapshot is retained in audit_logs for traceability.

create or replace function public.reset_cycle_now(p_cycle_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_id uuid;
  v_cycle record;
  v_allocation_count bigint;
  v_allocation_snapshot jsonb;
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

  select c.id, c.allocation_date, c.status, c.regular_start, c.regular_end,
         c.daily_start, c.daily_end, c.finalization_time, c.override_expires_at
  into v_cycle
  from public.allocation_cycles as c
  where c.id = p_cycle_id
  for update;

  if not found then
    raise exception 'CYCLE_NOT_FOUND';
  end if;

  select
    count(*)::bigint,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'allocation_id', a.id,
          'cart_number', c.cart_number,
          'employee_id', u.employee_id,
          'user_name', u.name,
          'allocation_type', a.allocation_type,
          'status', a.status,
          'allocated_at', a.allocated_at
        )
        order by a.allocated_at
      ),
      '[]'::jsonb
    )
  into v_allocation_count, v_allocation_snapshot
  from public.allocations as a
  join public.carts as c on c.id = a.cart_id
  join public.users as u on u.id = a.user_id
  where a.allocation_cycle_id = p_cycle_id;

  delete from public.allocations as a
  where a.allocation_cycle_id = p_cycle_id;

  update public.allocation_cycles as c
  set
    status = 'REGULAR_OPEN',
    regular_start = now() - interval '5 minutes',
    regular_end = now() + interval '30 minutes',
    daily_start = now() + interval '31 minutes',
    daily_end = now() + interval '61 minutes',
    finalization_time = now() + interval '90 minutes',
    override_expires_at = now() + interval '30 minutes',
    finalized_at = null
  where c.id = p_cycle_id;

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
    'CYCLE_ALLOCATIONS_RESET_NOW',
    'ALLOCATION_CYCLE',
    p_cycle_id,
    jsonb_build_object(
      'status', v_cycle.status,
      'allocation_date', v_cycle.allocation_date,
      'regular_start', v_cycle.regular_start,
      'regular_end', v_cycle.regular_end,
      'daily_start', v_cycle.daily_start,
      'daily_end', v_cycle.daily_end
    ),
    jsonb_build_object(
      'status', 'REGULAR_OPEN',
      'allocation_date', v_cycle.allocation_date,
      'allocation_count', v_allocation_count,
      'cleared_allocations', v_allocation_snapshot,
      'changed_at', now()
    ),
    jsonb_build_object('source', 'admin_dashboard', 'mode', 'same_cycle_reset')
  );

  return p_cycle_id;
end;
$$;

revoke all on function public.reset_cycle_now(uuid) from public;
grant execute on function public.reset_cycle_now(uuid) to authenticated;

notify pgrst, 'reload schema';
