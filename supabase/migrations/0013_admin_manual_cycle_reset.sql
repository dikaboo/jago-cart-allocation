-- Allow an Admin to start a fresh, empty cycle immediately.
-- The previous cycle remains finalized for history and audit purposes.

create or replace function public.reset_cycle_now(p_cycle_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_id uuid;
  v_cycle record;
  v_target_date date;
  v_new_cycle_id uuid;
  v_target_status public.cycle_status;
  v_has_allocations boolean;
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

  select c.id, c.allocation_date, c.status, c.finalization_time
  into v_cycle
  from public.allocation_cycles as c
  where c.id = p_cycle_id
  for update;

  if not found then
    raise exception 'CYCLE_NOT_FOUND';
  end if;

  update public.allocation_cycles as c
  set
    status = 'FINAL',
    finalization_time = least(c.finalization_time, now()),
    override_expires_at = null,
    finalized_at = coalesce(c.finalized_at, now())
  where c.id = p_cycle_id;

  v_target_date := v_cycle.allocation_date + 1;

  loop
    select
      c.id,
      c.status,
      exists (
        select 1
        from public.allocations as a
        where a.allocation_cycle_id = c.id
      )
    into v_new_cycle_id, v_target_status, v_has_allocations
    from public.allocation_cycles as c
    where c.allocation_date = v_target_date;

    if not found then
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
        ((v_target_date::timestamp + time '20:00') at time zone 'Asia/Jakarta'),
        ((v_target_date::timestamp + time '22:00') at time zone 'Asia/Jakarta'),
        ((v_target_date::timestamp + time '22:00') at time zone 'Asia/Jakarta'),
        ((v_target_date::timestamp + time '23:00') at time zone 'Asia/Jakarta'),
        ((v_target_date::timestamp + time '23:59:59') at time zone 'Asia/Jakarta')
      )
      on conflict on constraint allocation_cycles_allocation_date_key do nothing
      returning id into v_new_cycle_id;

      if v_new_cycle_id is null then
        select c.id
        into v_new_cycle_id
        from public.allocation_cycles as c
        where c.allocation_date = v_target_date;
      end if;

      exit;
    end if;

    if v_target_status <> 'FINAL' and not v_has_allocations then
      exit;
    end if;

    v_target_date := v_target_date + 1;
  end loop;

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
    'CYCLE_RESET_NOW',
    'ALLOCATION_CYCLE',
    p_cycle_id,
    jsonb_build_object(
      'status', v_cycle.status,
      'allocation_date', v_cycle.allocation_date
    ),
    jsonb_build_object(
      'new_cycle_id', v_new_cycle_id,
      'allocation_date', v_target_date,
      'changed_at', now()
    ),
    jsonb_build_object('source', 'admin_dashboard')
  );

  return v_new_cycle_id;
end;
$$;

revoke all on function public.reset_cycle_now(uuid) from public;
grant execute on function public.reset_cycle_now(uuid) to authenticated;

notify pgrst, 'reload schema';
