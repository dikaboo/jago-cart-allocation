-- Admin-only allocation history for monitoring and export.

create or replace view public.allocation_history
with (security_invoker = true)
as
select
  a.id,
  a.allocation_cycle_id,
  c.allocation_date,
  cart.cart_number,
  u.employee_id,
  u.name as user_name,
  u.role,
  a.allocation_type,
  a.status,
  a.allocated_at,
  a.affected_at,
  a.affected_reason
from public.allocations as a
join public.allocation_cycles as c on c.id = a.allocation_cycle_id
join public.carts as cart on cart.id = a.cart_id
join public.users as u on u.id = a.user_id
where public.is_active_admin();

revoke all on public.allocation_history from public;
grant select on public.allocation_history to authenticated;

notify pgrst, 'reload schema';
