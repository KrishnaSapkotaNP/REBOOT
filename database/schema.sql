create table if not exists public.relief_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('coordinator', 'volunteer')),
  display_name text not null check (char_length(display_name) between 1 and 80),
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  location_accuracy double precision check (location_accuracy > 0 and location_accuracy <= 100000),
  location_updated_at timestamptz,
  check ((latitude is null) = (longitude is null))
);

create table if not exists public.relief_requests (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('helpline', 'proxy')),
  external_id text not null,
  created_by uuid references auth.users(id),
  category text not null check (category in ('medical', 'fire', 'flood', 'trapped', 'shelter', 'food', 'other')),
  location_text text not null check (char_length(location_text) between 1 and 300),
  details text not null check (char_length(details) between 1 and 600),
  caller_phone text,
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  status text not null default 'reported' check (status in ('reported', 'assigned', 'in_progress', 'resolved')),
  assigned_to uuid references public.relief_staff(user_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, external_id),
  check ((latitude is null) = (longitude is null)),
  check ((status = 'reported') = (assigned_to is null))
);

create index if not exists relief_requests_assignee_idx on public.relief_requests (assigned_to, created_at desc);

alter table public.relief_staff enable row level security;
alter table public.relief_requests enable row level security;
revoke all on public.relief_staff, public.relief_requests from anon, authenticated;
grant select, insert, update on public.relief_staff, public.relief_requests to service_role;
