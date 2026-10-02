-- Allow Admin to define custom Regular and Daily windows for the current cycle.

create or replace function public.set_cycle_custom_window(
  p_cycle_id uuid,
  p_regular_start timestamptz,
  p_regular_end timestamptz,
  p_daily_start timestamptz,
  p_daily_end timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_id uuid;
  v_cycle record;
  v_status public.cycle_status;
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

  if p_regular_start is null
     or p_regular_end is null
     or p_daily_start is null
     or p_daily_end is null
     or p_regular_start >= p_regular_end
     or p_regular_end > p_daily_start
     or p_daily_start >= p_daily_end then
    raise exception 'INVALID_CUSTOM_WINDOW';
  end if;

  if p_daily_end <= now() then
    raise exception 'CUSTOM_WINDOW_IN_PAST';
  end if;

  select c.id, c.status
  into v_cycle
  from public.allocation_cycles as c
  where c.id = p_cycle_id
  for update;

  if not found then
    raise exception 'CYCLE_NOT_FOUND';
  end if;

  if now() >= p_regular_start and now() < p_regular_end then
    v_status := 'REGULAR_OPEN';
  elsif now() >= p_daily_start and now() < p_daily_end then
    v_status := 'DAILY_OPEN';
  else
    v_status := 'REGULAR_OPEN';
  end if;

  update public.allocation_cycles as c
  set
    status = v_status,
    regular_start = p_regular_start,
    regular_end = p_regular_end,
    daily_start = p_daily_start,
    daily_end = p_daily_end,
    finalization_time = p_daily_end,
    override_expires_at = null,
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
    'CYCLE_CUSTOM_WINDOW',
    'ALLOCATION_CYCLE',
    p_cycle_id,
    jsonb_build_object('status', v_cycle.status),
    jsonb_build_object(
      'regular_start', p_regular_start,
      'regular_end', p_regular_end,
      'daily_start', p_daily_start,
      'daily_end', p_daily_end
    ),
    jsonb_build_object('source', 'admin_dashboard')
  );

  return p_cycle_id;
end;
$$;

revoke all on function public.set_cycle_custom_window(uuid, timestamptz, timestamptz, timestamptz, timestamptz) from public;
grant execute on function public.set_cycle_custom_window(uuid, timestamptz, timestamptz, timestamptz, timestamptz) to authenticated;

notify pgrst, 'reload schema';
