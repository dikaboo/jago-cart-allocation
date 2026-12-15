-- Permanent User Deletion & Pending Signup Rejection RPC.
-- Allows Active Admins to permanently remove:
--   1. PENDING self-signups (Reject Signup -> cleanly deletes profile & Auth user).
--   2. INACTIVE / resigned riders (even if they had past allocations -> cleans historical
--      allocations, removes profile & Auth user, while logging a permanent summary in audit_logs).
-- Safety guards:
--   - Cannot permanently delete ACTIVE users (must be deactivated/archived first, or PENDING).
--   - Cannot delete ADMIN accounts or the acting admin.
--   - Cannot delete a user who holds an active allocation in an open (non-FINAL) cycle.

create or replace function public.admin_permanently_delete_user(
  p_actor_id uuid,
  p_user_id uuid,
  p_reason text default null
)
returns table (
  deleted_user_id uuid,
  deleted_auth_user_id uuid,
  previous_status public.user_status,
  deleted_allocations_count integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor record;
  v_target record;
  v_alloc_count integer := 0;
  v_action text;
begin
  select id, role, status
  into v_actor
  from public.users
  where id = p_actor_id
    and role = 'ADMIN'
    and status = 'ACTIVE'
  for update;

  if not found then
    raise exception 'ADMIN_ONLY';
  end if;

  if p_actor_id = p_user_id then
    raise exception 'SELF_MODIFICATION_NOT_ALLOWED';
  end if;

  select id, auth_user_id, email, name, employee_id, talenta_id, role, status
  into v_target
  from public.users
  where id = p_user_id
  for update;

  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;

  if v_target.role = 'ADMIN' then
    raise exception 'ADMIN_DELETE_NOT_ALLOWED';
  end if;

  if v_target.status not in ('INACTIVE'::public.user_status, 'PENDING'::public.user_status) then
    raise exception 'USER_MUST_BE_INACTIVE_OR_PENDING';
  end if;

  -- Prevent deleting a user currently holding an active cart in an open cycle
  if exists (
    select 1
    from public.allocations as a
    join public.allocation_cycles as c on c.id = a.allocation_cycle_id
    where a.user_id = p_user_id
      and a.status in ('ALLOCATED', 'FINAL')
      and a.affected_at is null
      and c.status <> 'FINAL'
      and now() < c.finalization_time
  ) then
    raise exception 'USER_HAS_ACTIVE_ALLOCATION';
  end if;

  -- Detach any home cart reference first (safety redundancy)
  update public.carts
  set assigned_user_id = null, updated_at = now()
  where assigned_user_id = p_user_id;

  -- Remove historical allocations belonging to this user
  delete from public.allocations
  where user_id = p_user_id;
  get diagnostics v_alloc_count = row_count;

  -- Delete the user profile (cascades push_subscriptions, swaps, off_days, replacement_sessions)
  delete from public.users
  where id = p_user_id;

  v_action := case
    when v_target.status = 'PENDING'::public.user_status then 'SELF_SIGNUP_REJECTED'
    else 'USER_PERMANENTLY_DELETED'
  end;

  insert into public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    old_value,
    metadata
  )
  values (
    p_actor_id,
    v_action,
    'USER',
    p_user_id,
    jsonb_build_object(
      'email', v_target.email,
      'name', v_target.name,
      'employee_id', v_target.employee_id,
      'talenta_id', v_target.talenta_id,
      'role', v_target.role,
      'status', v_target.status,
      'deleted_allocations_count', v_alloc_count
    ),
    jsonb_build_object(
      'source', 'admin_permanent_delete_rpc',
      'reason', nullif(trim(coalesce(p_reason, '')), '')
    )
  );

  return query select v_target.id, v_target.auth_user_id, v_target.status, v_alloc_count;
end;
$$;

revoke all on function public.admin_permanently_delete_user(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_permanently_delete_user(uuid, uuid, text) to service_role;
