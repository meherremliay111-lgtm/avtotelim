-- AvtoTəlim AZ: isolated Google accounts, personal simulator history and admin statistics.
-- Run only in the dedicated AvtoTəlim AZ Supabase project.
begin;

create table if not exists public.avto_exam_results (
  user_id uuid not null references auth.users(id) on delete cascade,
  result_id text not null check (char_length(result_id) between 1 and 200),
  summary jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, result_id),
  check (jsonb_typeof(summary) = 'object' and octet_length(summary::text) <= 65536),
  check (summary ?& array['id','dateIso','mode','environment','weather','timeOfDay','startingScore','finalScore','passed','failReason','durationSec','distanceMeters','violations']),
  check (summary->>'id' = result_id),
  check (summary->>'mode' in ('training','free','exam')),
  check (summary->>'environment' in ('city','village','highway')),
  check (summary->>'weather' in ('sunny','rain','fog')),
  check (summary->>'timeOfDay' in ('day','night')),
  check (jsonb_typeof(summary->'finalScore') = 'number' and (summary->>'finalScore')::numeric between 0 and 100),
  check (jsonb_typeof(summary->'passed') = 'boolean'),
  check (jsonb_typeof(summary->'violations') = 'array')
);
alter table public.avto_exam_results enable row level security;
revoke all on public.avto_exam_results from anon, authenticated;
grant select, insert, delete on public.avto_exam_results to authenticated;
drop policy if exists avto_results_read on public.avto_exam_results;
create policy avto_results_read on public.avto_exam_results for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists avto_results_insert on public.avto_exam_results;
create policy avto_results_insert on public.avto_exam_results for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists avto_results_delete on public.avto_exam_results;
create policy avto_results_delete on public.avto_exam_results for delete to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.avto_admins (
 user_id uuid primary key references auth.users(id) on delete cascade,
 created_at timestamptz not null default now()
);
alter table public.avto_admins enable row level security;
revoke all on public.avto_admins from anon, authenticated;

create or replace function public.avto_is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.avto_admins where user_id = auth.uid()); $$;
revoke all on function public.avto_is_admin() from public, anon;
grant execute on function public.avto_is_admin() to authenticated;

create or replace function public.avto_admin_stats()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
 if not public.avto_is_admin() then raise exception 'Admin icazəsi yoxdur' using errcode = '42501'; end if;
 return jsonb_build_object(
  'users', (select count(*) from auth.users),
  'results', (select count(*) from public.avto_exam_results),
  'passed', (select count(*) from public.avto_exam_results where summary->>'passed' = 'true'),
  'average_score', (select coalesce(round(avg((summary->>'finalScore')::numeric),1),0) from public.avto_exam_results)
 );
end;
$$;
revoke all on function public.avto_admin_stats() from public, anon;
grant execute on function public.avto_admin_stats() to authenticated;

commit;
