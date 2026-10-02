-- Users may see unavailable carts so the grid remains complete.
-- The UI keeps them disabled; only Admin can change their status.

drop policy if exists "authenticated users can view active carts" on public.carts;
drop policy if exists "authenticated users can view all carts" on public.carts;

create policy "authenticated users can view all carts"
on public.carts for select
to authenticated
using (true);
