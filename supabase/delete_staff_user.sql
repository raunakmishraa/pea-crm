-- Permanently delete a staff Auth user while preserving CRM records and audit history.
-- Run this once in the Supabase SQL Editor before using the dashboard's Delete staff action.

-- Any foreign key pointing to profiles is made nullable and changed to SET NULL.
-- This preserves historical call/assignment rows and leaves assigned records unassigned.
do $$
declare
  fk record;
begin
  for fk in
    select
      c.conrelid::regclass as table_name,
      c.conname as constraint_name,
      a.attname as column_name
    from pg_constraint c
    join lateral unnest(c.conkey) with ordinality as key_col(attnum, ord) on true
    join pg_attribute a
      on a.attrelid = c.conrelid
     and a.attnum = key_col.attnum
    where c.contype = 'f'
      and c.confrelid = 'public.profiles'::regclass
      and array_length(c.conkey, 1) = 1
  loop
    execute format(
      'alter table %s alter column %I drop not null',
      fk.table_name,
      fk.column_name
    );
    execute format(
      'alter table %s drop constraint %I',
      fk.table_name,
      fk.constraint_name
    );
    execute format(
      'alter table %s add constraint %I foreign key (%I) references public.profiles(id) on delete set null',
      fk.table_name,
      fk.constraint_name,
      fk.column_name
    );
  end loop;
end $$;

create or replace function public.delete_staff_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if p_user_id is null then
    raise exception 'A staff user ID is required.';
  end if;

  if not exists (
    select 1 from public.profiles
    where id = p_user_id and role = 'staff'
  ) then
    raise exception 'The requested account is not an existing staff account.';
  end if;

  -- Deleting auth.users cascades to profiles. The foreign keys above preserve
  -- records and historical logs while clearing references to the deleted profile.
  delete from auth.users where id = p_user_id;

  if not found then
    raise exception 'The authentication account could not be found.';
  end if;
end;
$$;

revoke all on function public.delete_staff_user(uuid) from public, anon, authenticated;
grant execute on function public.delete_staff_user(uuid) to service_role;

notify pgrst, 'reload schema';
