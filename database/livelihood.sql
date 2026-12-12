begin;

create table if not exists public.livelihood_requests (
  created_by uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  occupation text not null check (char_length(occupation) between 1 and 80),
  item text not null check (char_length(item) between 1 and 120),
  location_text text not null check (char_length(location_text) between 1 and 300),
  details text not null check (char_length(details) between 1 and 600),
  status text not null default 'submitted' check (status in ('submitted', 'verified', 'dispatched')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (created_by, id)
);

create index if not exists livelihood_requests_owner_created_idx
  on public.livelihood_requests (created_by, created_at desc);
create index if not exists livelihood_requests_created_idx
  on public.livelihood_requests (created_at desc);

alter table public.livelihood_requests enable row level security;
revoke all on public.livelihood_requests from public, anon, authenticated;
grant select, insert, update on public.livelihood_requests to service_role;

commit;
