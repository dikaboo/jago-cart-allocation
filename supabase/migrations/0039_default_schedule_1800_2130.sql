-- Update default operating cycle schedule to:
-- Regular:     18:00–21:00 WIB (previous evening)
-- Replacement: 21:00–21:30 WIB (automatic 30m after Regular end)
-- Daily:       21:30–23:00 WIB (previous evening)
-- Rollover:    15:00 WIB on allocation_date

create or replace function public.ensure_next_allocation_cycle()
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := timezone('Asia/Jakarta', now())::date;
  v_target_date date;
  v_window_date date;
  v_cycle_id uuid;
  v_now_local time := timezone('Asia/Jakarta', now())::time;
begin
  if v_now_local >= time '15:00' then
    update public.allocation_cycles as c
    set
      status = 'FINAL',
      finalization_time = least(c.finalization_time, now()),
      finalized_at = coalesce(c.finalized_at, now())
    where c.allocation_date = v_today
      and c.status <> 'FINAL';

    v_target_date := v_today + 1;
  else
    select c.id
    into v_cycle_id
    from public.allocation_cycles as c
    where c.allocation_date = v_today;

    if found then
      return v_cycle_id;
    end if;

    v_target_date := v_today + 1;
  end if;

  v_window_date := v_target_date - 1;

  insert into public.allocation_cycles (
    allocation_date,
    status,
    regular_start,
    regular_end,
    daily_start,
    daily_end,
    finalization_time
  )
  values (
    v_target_date,
    'REGULAR_OPEN'::public.cycle_status,
    ((v_window_date::timestamp + time '18:00') at time zone 'Asia/Jakarta'),
    ((v_window_date::timestamp + time '21:00') at time zone 'Asia/Jakarta'),
    ((v_window_date::timestamp + time '21:30') at time zone 'Asia/Jakarta'),
    ((v_window_date::timestamp + time '23:00') at time zone 'Asia/Jakarta'),
    ((v_target_date::timestamp + time '15:00') at time zone 'Asia/Jakarta')
  )
  on conflict on constraint allocation_cycles_allocation_date_key do nothing;

  select c.id
  into v_cycle_id
  from public.allocation_cycles as c
  where c.allocation_date = v_target_date;

  return v_cycle_id;
end;
$$;

revoke all on function public.ensure_next_allocation_cycle() from public;
grant execute on function public.ensure_next_allocation_cycle() to authenticated;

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
      regular_start = (((v_cycle.allocation_date - 1)::timestamp + time '18:00') at time zone 'Asia/Jakarta'),
      regular_end = (((v_cycle.allocation_date - 1)::timestamp + time '21:00') at time zone 'Asia/Jakarta'),
      daily_start = (((v_cycle.allocation_date - 1)::timestamp + time '21:30') at time zone 'Asia/Jakarta'),
      daily_end = (((v_cycle.allocation_date - 1)::timestamp + time '23:00') at time zone 'Asia/Jakarta'),
      finalization_time = ((v_cycle.allocation_date::timestamp + time '15:00') at time zone 'Asia/Jakarta'),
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

-- Upgrade any upcoming cycle that still holds the old untouched 20:00–22:00 / 22:00–23:00
-- default and has not started yet (before 18:00 WIB on window_date).
update public.allocation_cycles as c
set
  regular_start = (((c.allocation_date - 1)::timestamp + time '18:00') at time zone 'Asia/Jakarta'),
  regular_end = (((c.allocation_date - 1)::timestamp + time '21:00') at time zone 'Asia/Jakarta'),
  daily_start = (((c.allocation_date - 1)::timestamp + time '21:30') at time zone 'Asia/Jakarta'),
  daily_end = (((c.allocation_date - 1)::timestamp + time '23:00') at time zone 'Asia/Jakarta')
where c.status <> 'FINAL'
  and now() < (((c.allocation_date - 1)::timestamp + time '18:00') at time zone 'Asia/Jakarta')
  and c.regular_start = (((c.allocation_date - 1)::timestamp + time '20:00') at time zone 'Asia/Jakarta')
  and c.regular_end = (((c.allocation_date - 1)::timestamp + time '22:00') at time zone 'Asia/Jakarta')
  and c.daily_start = (((c.allocation_date - 1)::timestamp + time '22:00') at time zone 'Asia/Jakarta')
  and c.daily_end = (((c.allocation_date - 1)::timestamp + time '23:00') at time zone 'Asia/Jakarta');

notify pgrst, 'reload schema';
