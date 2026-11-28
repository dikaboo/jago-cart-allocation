-- Keep Admin user-management changes and their audit records atomic.
-- The RPCs are service-role-only because the API authenticates the caller
-- first, then passes the verified application user id into the transaction.

create or replace function public.admin_set_user_status(
  p_actor_id uuid,
  p_user_id uuid,
  p_status public.user_status
)
returns table (
  user_id uuid,
  previous_status public.user_status,
  current_status public.user_status
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_id uuid;
  v_target record;
  v_previous_status public.user_status;
begin
  select id into v_actor_id
  from public.users
  where id = p_actor_id and role = 'ADMIN' and status = 'ACTIVE'
  for update;

  if not found then
    raise exception 'ADMIN_ONLY';
  end if;

  if p_status::text not in ('ACTIVE', 'INACTIVE') then
    raise exception 'INVALID_USER_STATUS';
  end if;

  select id, auth_user_id, role, status, employee_id, talenta_id, name
  into v_target
  from public.users
  where id = p_user_id
  for update;

  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;

  if p_actor_id = p_user_id then
    raise exception 'SELF_MODIFICATION_NOT_ALLOWED';
  end if;

  if p_status = 'ACTIVE'::public.user_status
     and v_target.auth_user_id is null then
    raise exception 'USER_AUTH_NOT_LINKED';
  end if;

  if v_target.role = 'ADMIN'
     and v_target.status = 'ACTIVE'
     and p_status = 'INACTIVE'::public.user_status
     and (select count(*) from public.users where role = 'ADMIN' and status = 'ACTIVE') <= 1 then
    raise exception 'LAST_ACTIVE_ADMIN';
  end if;

  v_previous_status := v_target.status;

  update public.users
  set status = p_status, updated_at = now()
  where id = p_user_id;

  insert into public.audit_logs (
    actor_id, action, entity_type, entity_id, old_value, new_value, metadata
  ) values (
    p_actor_id,
    case
      when p_status = 'ACTIVE'::public.user_status and v_previous_status = 'PENDING'::public.user_status then 'SELF_SIGNUP_APPROVED'
      when p_status = 'ACTIVE'::public.user_status then 'USER_REACTIVATED'
      else 'USER_DEACTIVATED'
    end,
    'USER',
    p_user_id,
    jsonb_build_object('status', v_previous_status, 'name', v_target.name),
    jsonb_build_object('status', p_status, 'employee_id', v_target.employee_id, 'talenta_id', v_target.talenta_id, 'name', v_target.name),
    jsonb_build_object('source', 'admin_user_status_rpc')
  );

  return query select p_user_id, v_previous_status, p_status;
end;
$$;

create or replace function public.admin_set_user_role(
  p_actor_id uuid,
  p_user_id uuid,
  p_role public.user_role
)
returns table (
  user_id uuid,
  previous_role public.user_role,
  new_role public.user_role
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_id uuid;
  v_target record;
  v_previous_role public.user_role;
begin
  select id into v_actor_id
  from public.users
  where id = p_actor_id and role = 'ADMIN' and status = 'ACTIVE'
  for update;

  if not found then
    raise exception 'ADMIN_ONLY';
  end if;

  select id, role, status, email, name
  into v_target
  from public.users
  where id = p_user_id
  for update;

  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;

  if p_actor_id = p_user_id then
    raise exception 'SELF_MODIFICATION_NOT_ALLOWED';
  end if;

  if v_target.role = 'ADMIN'
     and v_target.status = 'ACTIVE'
     and p_role <> 'ADMIN'::public.user_role
     and (select count(*) from public.users where role = 'ADMIN' and status = 'ACTIVE') <= 1 then
    raise exception 'LAST_ACTIVE_ADMIN';
  end if;

  v_previous_role := v_target.role;

  update public.users
  set role = p_role, updated_at = now()
  where id = p_user_id;

  insert into public.audit_logs (
    actor_id, action, entity_type, entity_id, old_value, new_value, metadata
  ) values (
    p_actor_id,
    case when p_role = 'ADMIN'::public.user_role then 'USER_PROMOTED_TO_ADMIN' else 'USER_ROLE_CHANGED' end,
    'USER',
    p_user_id,
    jsonb_build_object('role', v_previous_role, 'email', v_target.email, 'name', v_target.name),
    jsonb_build_object('role', p_role, 'email', v_target.email, 'name', v_target.name),
    jsonb_build_object('source', 'admin_user_role_rpc')
  );

  return query select p_user_id, v_previous_role, p_role;
end;
$$;

create or replace function public.admin_revoke_user_access(
  p_actor_id uuid,
  p_user_id uuid
)
returns table (
  user_id uuid,
  previous_status public.user_status,
  revoked_auth_user_id uuid
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_id uuid;
  v_target record;
begin
  select id into v_actor_id
  from public.users
  where id = p_actor_id and role = 'ADMIN' and status = 'ACTIVE'
  for update;

  if not found then
    raise exception 'ADMIN_ONLY';
  end if;

  select id, auth_user_id, email, name, role, status
  into v_target
  from public.users
  where id = p_user_id
  for update;

  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;

  if p_actor_id = p_user_id then
    raise exception 'SELF_MODIFICATION_NOT_ALLOWED';
  end if;

  if v_target.role = 'ADMIN' then
    raise exception 'ADMIN_DELETE_NOT_ALLOWED';
  end if;

  update public.users
  set auth_user_id = null, status = 'INACTIVE'::public.user_status, updated_at = now()
  where id = p_user_id;

  insert into public.audit_logs (
    actor_id, action, entity_type, entity_id, old_value, new_value, metadata
  ) values (
    p_actor_id,
    'USER_ACCESS_REVOKED',
    'USER',
    p_user_id,
    jsonb_build_object('email', v_target.email, 'name', v_target.name, 'role', v_target.role, 'status', v_target.status),
    jsonb_build_object('status', 'INACTIVE', 'auth_user_id', null, 'reason', 'ADMIN_ACCESS_REVOCATION'),
    jsonb_build_object('source', 'admin_user_revoke_rpc')
  );

  return query select p_user_id, v_target.status, v_target.auth_user_id;
end;
$$;

create or replace function public.admin_map_talenta_id(
  p_actor_id uuid,
  p_user_id uuid,
  p_talenta_id text
)
returns table (
  user_id uuid,
  talenta_id text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_id uuid;
  v_target record;
  v_talenta_id text := upper(btrim(p_talenta_id));
begin
  select id into v_actor_id
  from public.users
  where id = p_actor_id and role = 'ADMIN' and status = 'ACTIVE'
  for update;

  if not found then
    raise exception 'ADMIN_ONLY';
  end if;

  if v_talenta_id !~ '^[A-Z0-9][A-Z0-9._/-]{0,99}$' then
    raise exception 'INVALID_TALENTA_ID';
  end if;

  select id, name, role, talenta_id
  into v_target
  from public.users
  where id = p_user_id
  for update;

  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;

  if v_target.role = 'ADMIN' then
    raise exception 'ADMIN_MAPPING_NOT_ALLOWED';
  end if;

  if exists (
    select 1 from public.users
    where id <> p_user_id
      and lower(btrim(talenta_id)) = lower(v_talenta_id)
  ) then
    raise exception 'TALENTA_ID_ALREADY_MAPPED';
  end if;

  update public.users
  set talenta_id = v_talenta_id, updated_at = now()
  where id = p_user_id;

  insert into public.audit_logs (
    actor_id, action, entity_type, entity_id, old_value, new_value, metadata
  ) values (
    p_actor_id,
    'TALENTA_ID_MAPPED',
    'USER',
    p_user_id,
    jsonb_build_object('talenta_id', v_target.talenta_id),
    jsonb_build_object('talenta_id', v_talenta_id, 'name', v_target.name),
    jsonb_build_object('source', 'admin_talenta_mapping_rpc')
  );

  return query select p_user_id, v_talenta_id;
end;
$$;

revoke all on function public.admin_set_user_status(uuid, uuid, public.user_status) from public, anon, authenticated;
revoke all on function public.admin_set_user_role(uuid, uuid, public.user_role) from public, anon, authenticated;
revoke all on function public.admin_revoke_user_access(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_map_talenta_id(uuid, uuid, text) from public, anon, authenticated;

grant execute on function public.admin_set_user_status(uuid, uuid, public.user_status) to service_role;
grant execute on function public.admin_set_user_role(uuid, uuid, public.user_role) to service_role;
grant execute on function public.admin_revoke_user_access(uuid, uuid) to service_role;
grant execute on function public.admin_map_talenta_id(uuid, uuid, text) to service_role;

notify pgrst, 'reload schema';
