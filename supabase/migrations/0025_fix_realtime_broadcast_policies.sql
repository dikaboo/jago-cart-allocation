-- Make the private allocation broadcast permissions explicit.
-- A sender can receive a successful HTTP response while subscribers still
-- receive nothing when the topic's SELECT policy is missing or mismatched.

drop policy if exists "authenticated can receive allocation broadcasts" on realtime.messages;

create policy "authenticated can receive allocation broadcasts"
on realtime.messages
for select
to authenticated
using (
  (select realtime.topic()) = 'allocation-updates'
  and realtime.messages.extension = 'broadcast'
);

drop policy if exists "active admins can send allocation control broadcasts" on realtime.messages;

create policy "active admins can send allocation control broadcasts"
on realtime.messages
for insert
to authenticated
with check (
  (select realtime.topic()) = 'allocation-updates'
  and realtime.messages.extension = 'broadcast'
  and public.is_active_admin()
);
