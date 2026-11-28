-- Ensure replacement sessions use a 30-minute window even when migration 0026
-- was already executed with the original 5-minute duration.

create or replace function public.enforce_replacement_window_duration()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_finalization_time timestamptz;
begin
  if new.status = 'OPEN' then
    select finalization_time
    into v_finalization_time
    from public.allocation_cycles
    where id = new.allocation_cycle_id;

    new.replacement_end := least(
      new.replacement_start + interval '30 minutes',
      v_finalization_time
    );
  end if;

  return new;
end;
$$;

drop trigger if exists replacement_sessions_apply_duration on public.replacement_sessions;
create trigger replacement_sessions_apply_duration
before insert or update of status, replacement_start, replacement_end
on public.replacement_sessions
for each row execute function public.enforce_replacement_window_duration();

-- Extend still-active sessions created by the previous 5-minute function.
-- Expired sessions are intentionally left expired and are not resurrected.
update public.replacement_sessions as rs
set replacement_end = least(rs.replacement_start + interval '30 minutes', c.finalization_time)
from public.allocation_cycles as c
where c.id = rs.allocation_cycle_id
  and rs.status = 'OPEN'
  and rs.replacement_end > now()
  and rs.replacement_end < rs.replacement_start + interval '30 minutes';

update public.replacement_sessions
set
  status = 'EXPIRED',
  completed_at = coalesce(completed_at, now())
where status = 'OPEN'
  and replacement_end <= now();

revoke all on function public.enforce_replacement_window_duration() from public;

notify pgrst, 'reload schema';
