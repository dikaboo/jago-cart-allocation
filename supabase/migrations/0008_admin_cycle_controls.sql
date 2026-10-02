-- Admin-only allocation window presets.

create or replace function public.set_cycle_override(
  p_cycle_id uuid,
  p_action text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_id uuid;
  v_cycle record;
  v_old_value jsonb;
  v_new_value jsonb;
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

  if p_action not in ('OPEN_REGULAR_NOW', 'OPEN_DAILY_NOW', 'CLOSE_NOW', 'RESTORE_NORMAL') then
    raise exception 'INVALID_CYCLE_ACTION';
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

  v_old_value := jsonb_build_object(
    'status', v_cycle.status,
    'regular_start', v_cycle.regular_start,
    'regular_end', v_cycle.regular_end,
    'daily_start', v_cycle.daily_start,
    'daily_end', v_cycle.daily_end,
    'finalization_time', v_cycle.finalization_time,
    'override_expires_at', v_cycle.override_expires_at
  );

  if p_action = 'OPEN_REGULAR_NOW' then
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
  elsif p_action = 'OPEN_DAILY_NOW' then
    update public.allocation_cycles as c
    set
      status = 'DAILY_OPEN',
      regular_end = now(),
      daily_start = now() - interval '5 minutes',
      daily_end = now() + interval '30 minutes',
      finalization_time = now() + interval '60 minutes',
      override_expires_at = now() + interval '30 minutes',
      finalized_at = null
    where c.id = p_cycle_id;
  elsif p_action = 'CLOSE_NOW' then
    update public.allocation_cycles as c
    set
      status = 'FINAL',
      finalization_time = now(),
      override_expires_at = null,
      finalized_at = now()
    where c.id = p_cycle_id;
  else
    update public.allocation_cycles as c
    set
      status = 'REGULAR_OPEN',
      regular_start = ((v_cycle.allocation_date::timestamp + time '20:00') at time zone 'Asia/Jakarta'),
      regular_end = ((v_cycle.allocation_date::timestamp + time '22:00') at time zone 'Asia/Jakarta'),
      daily_start = ((v_cycle.allocation_date::timestamp + time '22:00') at time zone 'Asia/Jakarta'),
      daily_end = ((v_cycle.allocation_date::timestamp + time '23:00') at time zone 'Asia/Jakarta'),
      finalization_time = ((v_cycle.allocation_date::timestamp + time '23:59:59') at time zone 'Asia/Jakarta'),
      override_expires_at = null,
      finalized_at = null
    where c.id = p_cycle_id;
  end if;

  v_new_value := jsonb_build_object(
    'action', p_action,
    'changed_at', now()
  );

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
    'CYCLE_OVERRIDE',
    'ALLOCATION_CYCLE',
    p_cycle_id,
    v_old_value,
    v_new_value,
    jsonb_build_object('source', 'admin_dashboard')
  );

  return p_cycle_id;
end;
$$;

revoke all on function public.set_cycle_override(uuid, text) from public;
grant execute on function public.set_cycle_override(uuid, text) to authenticated;

notify pgrst, 'reload schema';
