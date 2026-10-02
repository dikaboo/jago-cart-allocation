-- Performance indexes for the dashboard and allocation monitoring.
-- The unique constraints already index (cycle, cart) and (cycle, user);
-- these additional indexes cover the access patterns used by admin history,
-- account deletion, and cart/user monitoring.

create index if not exists allocations_user_id_idx
  on public.allocations (user_id);

create index if not exists allocations_cart_id_idx
  on public.allocations (cart_id);

create index if not exists allocations_cycle_status_idx
  on public.allocations (allocation_cycle_id, status);

create index if not exists allocations_allocated_at_idx
  on public.allocations (allocated_at desc);

create index if not exists audit_logs_created_at_idx
  on public.audit_logs (created_at desc);

create index if not exists users_auth_user_id_idx
  on public.users (auth_user_id)
  where auth_user_id is not null;

notify pgrst, 'reload schema';
