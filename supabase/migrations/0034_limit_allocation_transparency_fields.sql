-- Keep allocation transparency for authenticated users while excluding
-- personal identifiers that are only needed by Admin operations.
-- Regular/Daily users can see which name owns a cart, but not email,
-- Employee ID, or Talenta ID.

drop view if exists public.allocation_monitoring;

create view public.allocation_monitoring as
select
  a.allocation_cycle_id,
  a.cart_id,
  a.user_id,
  u.name as user_name,
  a.allocation_type,
  a.status
from public.allocations as a
join public.users as u on u.id = a.user_id
where a.status in ('ALLOCATED', 'FINAL')
  and a.affected_at is null;

-- This view intentionally provides cross-user visibility for the
-- authenticated transparency requirement. It exposes only the minimum
-- display fields and remains unavailable to anonymous clients.
revoke all on public.allocation_monitoring from public;
grant select on public.allocation_monitoring to authenticated;

notify pgrst, 'reload schema';
