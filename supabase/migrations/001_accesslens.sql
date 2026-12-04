-- AccessLens Barrier Reports & Verifications Schema
create extension if not exists postgis;

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  region text not null,
  lng double precision not null,
  lat double precision not null,
  location geography(Point, 4326) generated always as (st_setsrid(st_makepoint(lng, lat), 4326)::geography) stored,
  edge_id text,
  barrier_type text not null check (
    barrier_type in (
      'broken_pavement',
      'missing_ramp',
      'steep_slope',
      'obstruction',
      'no_crossing',
      'inaccessible_entrance',
      'no_seating',
      'no_footpath',
      'flooding_drain',
      'other'
    )
  ),
  severity text not null check (severity in ('low', 'medium', 'high', 'blocking')),
  description text not null,
  affects text[] not null default '{}',
  uncertain_fields text[] not null default '{}',
  confidence double precision,
  status text not null default 'open' check (status in ('open', 'reviewed', 'fixed', 'rejected')),
  photo_url text,
  still_there_count integer not null default 0,
  fixed_count integer not null default 0,
  user_id uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists reports_region_idx on public.reports (region);
create index if not exists reports_location_gix on public.reports using gist (location);

create table if not exists public.verifications (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  vote text not null check (vote in ('still_there', 'fixed')),
  created_at timestamptz not null default now(),
  unique (report_id, user_id)
);

alter table public.reports enable row level security;
alter table public.verifications enable row level security;

-- Public read access so everyone can see barrier reports and verifications
create policy "Public can read reports"
  on public.reports for select
  using (true);

create policy "Public can read verifications"
  on public.verifications for select
  using (true);

-- Anyone signed in (including anonymous auth users) can insert their own rows
create policy "Signed-in users can insert own reports"
  on public.reports for insert
  to authenticated
  with check (auth.uid() = user_id and status = 'open');

create policy "Signed-in users can insert own verifications"
  on public.verifications for insert
  to authenticated
  with check (auth.uid() = user_id);

-- Only reviewers can change report status
create policy "Only reviewers can update report status"
  on public.reports for update
  to authenticated
  using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'reviewer')
  with check (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'reviewer');

-- Trigger to increment verification counts on reports
create or replace function public.increment_report_verification()
returns trigger
language plpgsql
security definer
as $$
begin
  if new.vote = 'still_there' then
    update public.reports set still_there_count = still_there_count + 1 where id = new.report_id;
  elsif new.vote = 'fixed' then
    update public.reports set fixed_count = fixed_count + 1 where id = new.report_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_increment_verification on public.verifications;
create trigger trg_increment_verification
  after insert on public.verifications
  for each row execute function public.increment_report_verification();
