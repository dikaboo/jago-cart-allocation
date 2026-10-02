-- Restore least-privilege allocation reads and enable Supabase Realtime.

drop policy if exists "authenticated users can view cycle allocations" on public.allocations;
drop policy if exists "users can view own allocations" on public.allocations;

create policy "users can view own allocations"
on public.allocations for select
to authenticated
using (user_id = public.current_user_id() or public.is_active_admin());

-- Safe occupancy projection for Regular/Daily users. It exposes that a cart
-- is taken without exposing the other user's identity.
create or replace view public.allocation_occupancy as
select allocation_cycle_id, cart_id, allocation_type, status
from public.allocations
where status in ('ALLOCATED', 'FINAL');

revoke all on public.allocation_occupancy from public;
grant select on public.allocation_occupancy to authenticated;

-- Monitoring view: authenticated users may see who uses a cart, while direct
-- reads from public.allocations remain restricted by RLS.
create or replace view public.allocation_monitoring as
select
  a.allocation_cycle_id,
  a.cart_id,
  a.user_id,
  u.employee_id,
  u.name as user_name,
  a.allocation_type,
  a.status,
  a.allocated_at
from public.allocations as a
join public.users as u on u.id = a.user_id
where a.status in ('ALLOCATED', 'FINAL');

revoke all on public.allocation_monitoring from public;
grant select on public.allocation_monitoring to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'allocations'
  ) then
    alter publication supabase_realtime add table public.allocations;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'carts'
  ) then
    alter publication supabase_realtime add table public.carts;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'allocation_cycles'
  ) then
    alter publication supabase_realtime add table public.allocation_cycles;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'users'
  ) then
    alter publication supabase_realtime add table public.users;
  end if;
end;
$$;

notify pgrst, 'reload schema';
