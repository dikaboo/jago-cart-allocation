-- Broadcast cycle and cart control changes so all authenticated dashboards
-- react immediately even when Postgres Changes is filtered by RLS.

create or replace function public.broadcast_cycle_updated()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform realtime.send(
    jsonb_build_object(
      'cycleId', case when tg_op = 'DELETE' then old.id else new.id end,
      'allocationDate', case when tg_op = 'DELETE' then old.allocation_date else new.allocation_date end
    ),
    'cycle_updated',
    'allocation-updates',
    true
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists allocation_cycles_broadcast_updated on public.allocation_cycles;

create trigger allocation_cycles_broadcast_updated
after insert or update or delete on public.allocation_cycles
for each row
execute function public.broadcast_cycle_updated();

create or replace function public.broadcast_cart_updated()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform realtime.send(
    jsonb_build_object(
      'cartId', case when tg_op = 'DELETE' then old.id else new.id end,
      'status', case when tg_op = 'DELETE' then old.status else new.status end
    ),
    'cart_updated',
    'allocation-updates',
    true
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists carts_broadcast_updated on public.carts;

create trigger carts_broadcast_updated
after insert or update or delete on public.carts
for each row
execute function public.broadcast_cart_updated();

revoke all on function public.broadcast_cycle_updated() from public;
revoke all on function public.broadcast_cart_updated() from public;

notify pgrst, 'reload schema';
