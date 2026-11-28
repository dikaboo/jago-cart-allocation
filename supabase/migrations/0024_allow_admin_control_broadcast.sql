-- Allow only active Admins to send the small control events used as a client
-- side fallback after an Admin action succeeds.

drop policy if exists "active admins can send allocation control broadcasts" on realtime.messages;

create policy "active admins can send allocation control broadcasts"
on realtime.messages
for insert
to authenticated
with check (
  realtime.topic() = 'allocation-updates'
  and extension = 'broadcast'
  and public.is_active_admin()
);
