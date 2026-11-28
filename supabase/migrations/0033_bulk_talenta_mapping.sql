-- Atomically map existing non-Admin accounts to Talenta IDs from a reviewed CSV.
-- The API authenticates the caller; this function independently verifies the
-- supplied actor is still an active Admin before making any changes.

create or replace function public.bulk_map_talenta_ids(
  p_actor_id uuid,
  p_mappings jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  mapping_count integer;
  target_count integer;
  updated_count integer := 0;
  mapping record;
begin
  if jsonb_typeof(p_mappings) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Data import harus berupa daftar mapping.';
  end if;

  mapping_count := jsonb_array_length(p_mappings);
  if mapping_count < 1 or mapping_count > 250 then
    raise exception using errcode = '22023', message = 'Import harus berisi 1 sampai 250 baris.';
  end if;

  if not exists (
    select 1 from public.users
    where id = p_actor_id and role = 'ADMIN' and status = 'ACTIVE'
  ) then
    raise exception using errcode = '42501', message = 'Hanya Admin aktif yang dapat melakukan import.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_mappings) as item(email text, talenta_id text)
    where coalesce(btrim(item.email), '') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
       or coalesce(btrim(item.talenta_id), '') !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$'
  ) then
    raise exception using errcode = '22023', message = 'Format email atau Talenta ID tidak valid.';
  end if;

  if exists (
    select lower(btrim(item.email))
    from jsonb_to_recordset(p_mappings) as item(email text, talenta_id text)
    group by lower(btrim(item.email)) having count(*) > 1
  ) or exists (
    select lower(btrim(item.talenta_id))
    from jsonb_to_recordset(p_mappings) as item(email text, talenta_id text)
    group by lower(btrim(item.talenta_id)) having count(*) > 1
  ) then
    raise exception using errcode = '22023', message = 'File berisi email atau Talenta ID duplikat.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_mappings) as item(email text, talenta_id text)
    join public.users as target on lower(btrim(target.email)) = lower(btrim(item.email))
    where target.role = 'ADMIN'
  ) then
    raise exception using errcode = '22023', message = 'Import tidak boleh mengubah akun Admin.';
  end if;

  select count(*) into target_count
  from jsonb_to_recordset(p_mappings) as item(email text, talenta_id text)
  join public.users as target on lower(btrim(target.email)) = lower(btrim(item.email));

  if target_count <> mapping_count then
    raise exception using errcode = '22023', message = 'Ada email pada file yang tidak ditemukan di akun website.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_mappings) as item(email text, talenta_id text)
    join public.users as target on lower(btrim(target.email)) = lower(btrim(item.email))
    where nullif(btrim(target.talenta_id), '') is not null
      and lower(btrim(target.talenta_id)) <> lower(btrim(item.talenta_id))
  ) then
    raise exception using errcode = '22023', message = 'Ada akun yang sudah terhubung ke Talenta ID berbeda.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_mappings) as item(email text, talenta_id text)
    join public.users as target on lower(btrim(target.email)) = lower(btrim(item.email))
    join public.users as other_user
      on lower(btrim(other_user.talenta_id)) = lower(btrim(item.talenta_id))
     and other_user.id <> target.id
  ) then
    raise exception using errcode = '23505', message = 'Ada Talenta ID yang sudah terhubung ke akun lain.';
  end if;

  for mapping in
    select target.id, target.name, target.email, target.talenta_id as old_talenta_id,
           upper(btrim(item.talenta_id)) as new_talenta_id
    from jsonb_to_recordset(p_mappings) as item(email text, talenta_id text)
    join public.users as target on lower(btrim(target.email)) = lower(btrim(item.email))
    where nullif(btrim(target.talenta_id), '') is null
    order by target.id
  loop
    update public.users
    set talenta_id = mapping.new_talenta_id, updated_at = now()
    where id = mapping.id;

    insert into public.audit_logs (
      actor_id, action, entity_type, entity_id, old_value, new_value, metadata
    ) values (
      p_actor_id,
      'TALENTA_ID_BULK_MAPPED',
      'USER',
      mapping.id,
      jsonb_build_object('talenta_id', mapping.old_talenta_id),
      jsonb_build_object('talenta_id', mapping.new_talenta_id, 'name', mapping.name),
      jsonb_build_object('source', 'admin_csv_import')
    );

    updated_count := updated_count + 1;
  end loop;

  return jsonb_build_object(
    'updated', updated_count,
    'alreadyMapped', mapping_count - updated_count,
    'total', mapping_count
  );
end;
$$;

revoke all on function public.bulk_map_talenta_ids(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.bulk_map_talenta_ids(uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
