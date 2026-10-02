-- Email-based self signup. Legacy employee_id values remain supported, but new
-- self-registered users use their verified email as the account identity.

alter table public.users
  add column if not exists email text;

alter table public.users
  alter column employee_id drop not null;

update public.users as u
set email = lower(a.email)
from auth.users as a
where a.id = u.auth_user_id
  and u.email is null
  and a.email is not null;

create unique index if not exists users_email_lower_unique
  on public.users (lower(email))
  where email is not null;

drop view if exists public.allocation_monitoring;

create view public.allocation_monitoring as
select
  a.allocation_cycle_id,
  a.cart_id,
  a.user_id,
  u.employee_id,
  u.email as user_email,
  u.name as user_name,
  a.allocation_type,
  a.status,
  a.allocated_at
from public.allocations as a
join public.users as u on u.id = a.user_id
where a.status in ('ALLOCATED', 'FINAL');

revoke all on public.allocation_monitoring from public;
grant select on public.allocation_monitoring to authenticated;

drop view if exists public.allocation_history;

create view public.allocation_history
with (security_invoker = true)
as
select
  a.id,
  a.allocation_cycle_id,
  c.allocation_date,
  cart.cart_number,
  u.employee_id,
  u.email as user_email,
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
