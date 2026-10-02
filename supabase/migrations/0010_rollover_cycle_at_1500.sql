-- Rollover the allocation cycle at 15:00 Asia/Jakarta.
-- Before 15:00, keep showing today's cycle for checking. After 15:00,
-- create/select tomorrow's cycle so allocations naturally reset by cycle.

create or replace function public.ensure_next_allocation_cycle()
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := timezone('Asia/Jakarta', now())::date;
  v_target_date date;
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

notify pgrst, 'reload schema';
