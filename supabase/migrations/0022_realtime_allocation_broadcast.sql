-- Broadcast a minimal allocation event so regular users can see cart
-- occupancy without exposing another user's allocation row through RLS.

drop policy if exists "authenticated can receive allocation broadcasts" on realtime.messages;

create policy "authenticated can receive allocation broadcasts"
on realtime.messages
for select
to authenticated
using (
  realtime.topic() = 'allocation-updates'
  and extension = 'broadcast'
);

create or replace function public.broadcast_allocation_created()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform realtime.send(
    jsonb_build_object(
      'cartId', new.cart_id,
      'cycleId', new.allocation_cycle_id
    ),
    'allocation_created',
    'allocation-updates',
    true
  );

  return new;
end;
$$;

drop trigger if exists allocations_broadcast_created on public.allocations;

create trigger allocations_broadcast_created
after insert on public.allocations
for each row
execute function public.broadcast_allocation_created();

revoke all on function public.broadcast_allocation_created() from public;

notify pgrst, 'reload schema';
