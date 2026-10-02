-- Automatically create the next allocation cycle when an authenticated user
-- opens the dashboard. The insert is idempotent by allocation_date.

drop function if exists public.ensure_next_allocation_cycle();

create or replace function public.ensure_next_allocation_cycle()
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_allocation_date date := timezone('Asia/Jakarta', now())::date + 1;
  v_cycle_id uuid;
begin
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
    v_allocation_date,
    'REGULAR_OPEN'::public.cycle_status,
    ((v_allocation_date::timestamp + time '20:00') at time zone 'Asia/Jakarta'),
    ((v_allocation_date::timestamp + time '22:00') at time zone 'Asia/Jakarta'),
    ((v_allocation_date::timestamp + time '22:00') at time zone 'Asia/Jakarta'),
    ((v_allocation_date::timestamp + time '23:00') at time zone 'Asia/Jakarta'),
    ((v_allocation_date::timestamp + time '23:59:59') at time zone 'Asia/Jakarta')
  )
  on conflict on constraint allocation_cycles_allocation_date_key do nothing;

  select c.id
  into v_cycle_id
  from public.allocation_cycles as c
  where c.allocation_date = v_allocation_date;

  return v_cycle_id;
end;
$$;

revoke all on function public.ensure_next_allocation_cycle() from public;
grant execute on function public.ensure_next_allocation_cycle() to authenticated;

notify pgrst, 'reload schema';
