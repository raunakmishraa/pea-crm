-- Workbook staff workflow: admin visibility, staff editing, and live dashboard updates.
-- Run once in Supabase SQL Editor after schema.sql and file_datasets.sql.

-- Normalize workbook grade/course values to the requested dropdown values.
alter table public.dataset_records
  drop constraint if exists dataset_records_student_level_check;
alter table public.dataset_records
  drop constraint if exists dataset_records_intended_course_check;

update public.dataset_records
set student_level = case
  when lower(coalesce(student_level,'')) in ('class 11','11') then '11'
  when lower(coalesce(student_level,'')) in ('class 12','12') then '12'
  when lower(coalesce(student_level,'')) = 'dropper' then 'dropper'
  else null
end
where student_level is not null;

update public.dataset_records
set intended_course = case
  when lower(coalesce(intended_course,'')) = 'engineering' then 'engineering'
  when lower(coalesce(intended_course,'')) = 'medical' then 'medical'
  when lower(coalesce(intended_course,'')) = 'csit' then 'csit'
  when lower(coalesce(intended_course,'')) in ('other','others') then 'others'
  else null
end
where intended_course is not null;

alter table public.dataset_records
  add constraint dataset_records_student_level_check
  check (student_level in ('11','12','dropper') or student_level is null);
alter table public.dataset_records
  add constraint dataset_records_intended_course_check
  check (intended_course in ('engineering','medical','csit','others') or intended_course is null);

-- Admins can read and manage every workbook and every record, irrespective of assignee.
drop policy if exists "staff read datasets with assigned records" on public.datasets;
drop policy if exists "admins manage datasets" on public.datasets;
create policy "admins manage datasets" on public.datasets
for all to authenticated
using (public.current_role() = 'admin')
with check (public.current_role() = 'admin');

create policy "staff read datasets with assigned records" on public.datasets
for select to authenticated
using (
  public.current_role() = 'staff'
  and exists (
    select 1 from public.dataset_records r
    where r.dataset_id = datasets.id and r.assigned_to = auth.uid()
  )
);

drop policy if exists "staff see assigned dataset records; admins see all" on public.dataset_records;
create policy "staff see assigned dataset records; admins see all" on public.dataset_records
for select to authenticated
using (
  public.current_role() = 'admin'
  or (public.current_role() = 'staff' and assigned_to = auth.uid())
);

drop policy if exists "admins update all; staff update assigned dataset records" on public.dataset_records;
create policy "admins update all; staff update assigned dataset records" on public.dataset_records
for update to authenticated
using (
  public.current_role() = 'admin'
  or (public.current_role() = 'staff' and assigned_to = auth.uid())
)
with check (
  public.current_role() = 'admin'
  or (public.current_role() = 'staff' and assigned_to = auth.uid())
);

grant select on public.datasets, public.dataset_records to authenticated;
grant update on public.dataset_records to authenticated;

-- Enable Postgres Changes for workbook metadata and records so open dashboards receive additions, deletions, and row changes.
do $realtime$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'dataset_records'
  ) then
    alter publication supabase_realtime add table public.dataset_records;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'datasets'
  ) then
    alter publication supabase_realtime add table public.datasets;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'call_logs'
  ) then
    alter publication supabase_realtime add table public.call_logs;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'dataset_call_logs'
  ) then
    alter publication supabase_realtime add table public.dataset_call_logs;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'students'
  ) then
    alter publication supabase_realtime add table public.students;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
end $realtime$;

notify pgrst, 'reload schema';
