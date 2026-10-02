insert into public.users (employee_id, name, role, status)
values
  ('12345', 'Andika', 'REGULAR', 'ACTIVE'),
  ('12346', 'Budi', 'DAILY', 'ACTIVE'),
  ('12347', 'Jalal', 'DAILY', 'ACTIVE'),
  ('12348', 'Jalul', 'DAILY', 'ACTIVE'),
  ('admin01', 'Admin', 'ADMIN', 'ACTIVE')
on conflict (employee_id) do update set
  name = excluded.name,
  role = excluded.role,
  status = excluded.status,
  updated_at = now();

insert into public.carts (cart_number, status)
select 'BKS-' || lpad(value::text, 3, '0'), 'ACTIVE'::public.cart_status
from generate_series(1, 140) as value
on conflict (cart_number) do nothing;
