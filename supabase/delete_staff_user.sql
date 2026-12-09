-- Safe staff removal and durable call-report history.
-- Run this complete migration in the Supabase SQL Editor.

begin;

-- Preserve the staff identity on call rows before their profile is removed.
alter table public.call_logs add column if not exists staff_username text;
alter table public.call_logs add column if not exists staff_name text;
alter table public.dataset_call_logs add column if not exists staff_username text;
alter table public.dataset_call_logs add column if not exists staff_name text;
alter table public.assignment_history add column if not exists old_assignee_username text;
alter table public.assignment_history add column if not exists new_assignee_username text;
alter table public.assignment_history add column if not exists changed_by_username text;
alter table public.dataset_assignment_history add column if not exists old_assignee_username text;
alter table public.dataset_assignment_history add column if not exists new_assignee_username text;
alter table public.dataset_assignment_history add column if not exists changed_by_username text;

-- Staff references must be nullable so audit/call history survives account removal.
alter table public.call_logs alter column staff_id drop not null;
alter table public.dataset_call_logs alter column staff_id drop not null;
alter table public.assignment_history alter column changed_by drop not null;
alter table public.dataset_assignment_history alter column changed_by drop not null;

-- Rebuild every single-column FK to profiles with SET NULL. This also handles
-- assigned_to, created_by, old/new assignees and historical actor references.
do $$
declare fk record;
begin
  for fk in
    select c.conrelid::regclass as table_name, c.conname as constraint_name, a.attname as column_name
    from pg_constraint c
    join lateral unnest(c.conkey) with ordinality as key_col(attnum, ord) on true
    join pg_attribute a on a.attrelid=c.conrelid and a.attnum=key_col.attnum
    where c.contype='f'
      and c.confrelid='public.profiles'::regclass
      and array_length(c.conkey,1)=1
  loop
    execute format('alter table %s alter column %I drop not null',fk.table_name,fk.column_name);
    execute format('alter table %s drop constraint %I',fk.table_name,fk.constraint_name);
    execute format(
      'alter table %s add constraint %I foreign key (%I) references public.profiles(id) on delete set null',
      fk.table_name,fk.constraint_name,fk.column_name
    );
  end loop;
end $$;

drop function if exists public.delete_staff_user(uuid);

create function public.delete_staff_user(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_username text;
  v_full_name text;
  v_students integer := 0;
  v_workbook_records integer := 0;
begin
  if p_user_id is null then
    raise exception 'A staff user ID is required.';
  end if;

  select username, full_name into v_username, v_full_name
  from public.profiles
  where id=p_user_id and role='staff' and active=true
  for update;

  if not found then
    raise exception 'The requested account is not an active staff account.';
  end if;

  -- Snapshot identity in historical logs before clearing the FK.
  update public.call_logs
    set staff_username=coalesce(staff_username,v_username),
        staff_name=coalesce(staff_name,v_full_name)
    where staff_id=p_user_id;
  update public.dataset_call_logs
    set staff_username=coalesce(staff_username,v_username),
        staff_name=coalesce(staff_name,v_full_name)
    where staff_id=p_user_id;

  -- Unassign records, never delete or reset their call/status/remark data.
  update public.students set assigned_to=null where assigned_to=p_user_id;
  get diagnostics v_students = row_count;

  update public.dataset_records set assigned_to=null where assigned_to=p_user_id;
  get diagnostics v_workbook_records = row_count;

  -- Keep human-readable audit attribution after profile foreign keys are nulled.
  update public.assignment_history
    set old_assignee_username=case when old_assignee=p_user_id then coalesce(old_assignee_username,v_username) else old_assignee_username end,
        new_assignee_username=case when new_assignee=p_user_id then coalesce(new_assignee_username,v_username) else new_assignee_username end,
        changed_by_username=case when changed_by=p_user_id then coalesce(changed_by_username,v_username) else changed_by_username end
    where old_assignee=p_user_id or new_assignee=p_user_id or changed_by=p_user_id;
  update public.dataset_assignment_history
    set old_assignee_username=case when old_assignee=p_user_id then coalesce(old_assignee_username,v_username) else old_assignee_username end,
        new_assignee_username=case when new_assignee=p_user_id then coalesce(new_assignee_username,v_username) else new_assignee_username end,
        changed_by_username=case when changed_by=p_user_id then coalesce(changed_by_username,v_username) else changed_by_username end
    where old_assignee=p_user_id or new_assignee=p_user_id or changed_by=p_user_id;

  -- The SET NULL FKs retain logs, assignment history, datasets and all record data.
  delete from auth.users where id=p_user_id;
  if not found then
    raise exception 'The authentication account could not be found.';
  end if;

  return jsonb_build_object(
    'success',true,
    'username',v_username,
    'unassigned_students',v_students,
    'unassigned_workbook_records',v_workbook_records
  );
end;
$function$;

revoke all on function public.delete_staff_user(uuid) from public, anon, authenticated;
grant execute on function public.delete_staff_user(uuid) to service_role;

-- Ensure all report, assignment and profile changes reach open dashboards.
do $$
declare t text;
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    foreach t in array array['profiles','students','call_logs','datasets','dataset_records','dataset_call_logs'] loop
      if to_regclass('public.'||t) is not null
         and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
        execute format('alter publication supabase_realtime add table public.%I',t);
      end if;
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
