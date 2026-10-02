-- Admin-only cart availability controls with an audit trail.

create or replace function public.set_cart_status(
  p_cart_id uuid,
  p_status public.cart_status,
  p_reason public.unavailable_reason default null,
  p_notes text default null
)
returns table (
  cart_id uuid,
  cart_number text,
  status public.cart_status
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_id uuid;
  v_cart record;
  v_old_value jsonb;
begin
  select u.id
  into v_actor_id
  from public.users as u
  where u.auth_user_id = auth.uid()
    and u.role = 'ADMIN'
    and u.status = 'ACTIVE'
  for update;

  if not found then
    raise exception 'ADMIN_ONLY';
  end if;

  if p_status = 'UNAVAILABLE' and p_reason is null then
    raise exception 'UNAVAILABLE_REASON_REQUIRED';
  end if;

  select c.id, c.cart_number, c.status, c.unavailable_reason, c.notes
  into v_cart
  from public.carts as c
  where c.id = p_cart_id
  for update;

  if not found then
    raise exception 'CART_NOT_FOUND';
  end if;

  v_old_value := jsonb_build_object(
    'status', v_cart.status,
    'unavailable_reason', v_cart.unavailable_reason,
    'notes', v_cart.notes
  );

  update public.carts as c
  set
    status = p_status,
    unavailable_reason = case when p_status = 'UNAVAILABLE' then p_reason else null end,
    notes = case when p_status = 'UNAVAILABLE' then nullif(trim(coalesce(p_notes, '')), '') else null end,
    updated_at = now()
  where c.id = p_cart_id;

  -- Preserve the allocation record but mark it as affected when a cart is
  -- made unavailable after being allocated.
  if p_status = 'UNAVAILABLE' then
    update public.allocations as a
    set
      affected_at = coalesce(affected_at, now()),
      affected_reason = coalesce(affected_reason, p_reason::text || coalesce(': ' || nullif(trim(p_notes), ''), ''))
    where a.cart_id = p_cart_id
      and a.status in ('ALLOCATED', 'FINAL');
  end if;

  insert into public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    old_value,
    new_value,
    metadata
  )
  values (
    v_actor_id,
    case when p_status = 'UNAVAILABLE' then 'CART_MARKED_UNAVAILABLE' else 'CART_REACTIVATED' end,
    'CART',
    p_cart_id,
    v_old_value,
    jsonb_build_object(
      'status', p_status,
      'unavailable_reason', case when p_status = 'UNAVAILABLE' then p_reason else null end,
      'notes', case when p_status = 'UNAVAILABLE' then p_notes else null end
    ),
    jsonb_build_object('source', 'admin_dashboard')
  );

  return query
  select p_cart_id, v_cart.cart_number::text, p_status;
end;
$$;

revoke all on function public.set_cart_status(uuid, public.cart_status, public.unavailable_reason, text) from public;
grant execute on function public.set_cart_status(uuid, public.cart_status, public.unavailable_reason, text) to authenticated;

notify pgrst, 'reload schema';
