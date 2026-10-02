-- Role-aware access rules. Keep data closed to unauthenticated clients.

create or replace function public.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.users
    where auth_user_id = auth.uid()
      and role = 'ADMIN'
      and status = 'ACTIVE'
  );
$$;

create or replace function public.current_user_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id
  from public.users
  where auth_user_id = auth.uid()
    and status = 'ACTIVE'
  limit 1;
$$;

revoke all on function public.is_active_admin() from public;
revoke all on function public.current_user_id() from public;
grant execute on function public.is_active_admin() to authenticated;
grant execute on function public.current_user_id() to authenticated;

create policy "users can view own profile"
on public.users for select
to authenticated
using (auth_user_id = auth.uid() or public.is_active_admin());

create policy "admins can manage users"
on public.users for all
to authenticated
using (public.is_active_admin())
with check (public.is_active_admin());

create policy "authenticated users can view active carts"
on public.carts for select
to authenticated
using (status = 'ACTIVE' or public.is_active_admin());

create policy "admins can manage carts"
on public.carts for all
to authenticated
using (public.is_active_admin())
with check (public.is_active_admin());

create policy "authenticated users can view cycles"
on public.allocation_cycles for select
to authenticated
using (true);

create policy "admins can manage cycles"
on public.allocation_cycles for all
to authenticated
using (public.is_active_admin())
with check (public.is_active_admin());

create policy "users can view own allocations"
on public.allocations for select
to authenticated
using (user_id = public.current_user_id() or public.is_active_admin());

create policy "admins can manage allocations"
on public.allocations for all
to authenticated
using (public.is_active_admin())
with check (public.is_active_admin());

create policy "admins can view audit logs"
on public.audit_logs for select
to authenticated
using (public.is_active_admin());
