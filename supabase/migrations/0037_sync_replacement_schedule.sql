-- Keep unfinished replacement sessions aligned when an Admin changes the
-- cycle schedule, regardless of whether the sessions or schedule came first.
-- OPEN sessions (including ones already running) follow the new Regular end.
-- Completed/cancelled/expired sessions and existing allocations are preserved.

create or replace function public.sync_replacement_sessions_with_cycle()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_end timestamptz;
  v_session record;
  v_actor_id uuid := public.current_user_id();
begin
  v_end := least(new.regular_end + interval '30 minutes', new.finalization_time);

  -- Closing/rolling over a cycle must not reschedule historical sessions.
  if new.status = 'FINAL'
     or new.finalization_time <= now()
     or v_end <= new.regular_end then
    return new;
  end if;

  -- The cycle row is already locked by the triggering UPDATE. Allocation RPCs
  -- also lock that row before using a session, so they see one atomic schedule.
  for v_session in
    select rs.id, rs.replacement_start, rs.replacement_end
    from public.replacement_sessions as rs
    where rs.allocation_cycle_id = new.id
      and rs.status = 'OPEN'
      and rs.completed_at is null
      and rs.replacement_allocation_id is null
      and (
        rs.replacement_start is distinct from new.regular_end
        or rs.replacement_end is distinct from v_end
      )
      and not exists (
        select 1 from public.allocations as a
        where a.allocation_cycle_id = new.id
          and a.user_id = rs.user_id
          and a.status in ('ALLOCATED', 'FINAL')
          and a.affected_at is null
      )
    order by rs.id
    for update of rs
  loop
    update public.replacement_sessions
    set replacement_start = new.regular_end, replacement_end = v_end
    where id = v_session.id;

    -- Existing replacement_updated triggers notify the dashboards on commit.
    insert into public.audit_logs (
      actor_id, action, entity_type, entity_id, old_value, new_value, metadata
    ) values (
      v_actor_id,
      'REPLACEMENT_SESSION_RESCHEDULED',
      'REPLACEMENT_SESSION',
      v_session.id,
      jsonb_build_object(
        'replacement_start', v_session.replacement_start,
        'replacement_end', v_session.replacement_end
      ),
      jsonb_build_object(
        'replacement_start', new.regular_end,
        'replacement_end', v_end
      ),
      jsonb_build_object('source', 'cycle_schedule_sync', 'cycle_id', new.id)
    );
  end loop;

  return new;
end;
$$;

revoke all on function public.sync_replacement_sessions_with_cycle() from public, anon, authenticated;

drop trigger if exists allocation_cycles_sync_replacement_schedule on public.allocation_cycles;
create trigger allocation_cycles_sync_replacement_schedule
after update of regular_end, finalization_time, status
on public.allocation_cycles
for each row execute function public.sync_replacement_sessions_with_cycle();

-- Repair sessions created before this migration using the schedule already
-- saved by the Admin. A same-value cycle update deliberately runs the same
-- synchronization and audit logic, and does not change the cycle's schedule.
-- Reapplying this repair creates no extra audit rows when times already match.
update public.allocation_cycles as c
set regular_end = c.regular_end
where c.status <> 'FINAL'
  and c.finalization_time > now()
  and least(c.regular_end + interval '30 minutes', c.finalization_time) > c.regular_end
  and exists (
    select 1 from public.replacement_sessions as rs
    where rs.allocation_cycle_id = c.id
      and rs.status = 'OPEN'
      and rs.completed_at is null
      and rs.replacement_allocation_id is null
      and (
        rs.replacement_start is distinct from c.regular_end
        or rs.replacement_end is distinct from least(c.regular_end + interval '30 minutes', c.finalization_time)
      )
      and not exists (
        select 1 from public.allocations as a
        where a.allocation_cycle_id = c.id
          and a.user_id = rs.user_id
          and a.status in ('ALLOCATED', 'FINAL')
          and a.affected_at is null
      )
  );

notify pgrst, 'reload schema';
