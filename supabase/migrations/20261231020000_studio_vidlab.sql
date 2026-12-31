-- VidLab version of the studio. This migration only ADDS things.
-- The old Kie tables (studio_generations, studio_models, studio_providers, studio_assets) stay as they are.

alter table public.studio_prompts add column if not exists full_prompt text check (length(full_prompt) <= 20000);
alter table public.studio_prompts add column if not exists favorite boolean not null default false;

create table public.studio_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (length(data::text) <= 20000),
  updated_at timestamptz not null default now()
);

create table public.studio_products (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 150),
  short_name text not null check (length(short_name) between 1 and 60),
  price_usd numeric(10,2) check (price_usd >= 0),
  compare_usd numeric(10,2) check (compare_usd >= 0),
  url text check (length(url) <= 500),
  details text not null default '' check (length(details) <= 6000),
  file_ids uuid[] not null default '{}',
  favorite boolean not null default false,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.studio_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  batch_id uuid not null,
  slot integer not null check (slot between 1 and 5),
  kind text not null check (kind in ('video','image','voice','text')),
  parent_id uuid references public.studio_jobs(id),
  product_id uuid references public.studio_products(id),
  title text not null default '' check (length(title) <= 200),
  hook text not null default '' check (length(hook) <= 400),
  style text not null default '' check (length(style) <= 80),
  version integer not null default 1,
  model_id text not null,
  model_name text not null default '',
  spec jsonb not null default '{}'::jsonb,
  request jsonb,
  result jsonb,
  status text not null default 'reserved' check (status in
    ('reserved','submitting','queued','running','saving','done','failed','unknown','save_failed')),
  progress numeric(5,2) check (progress between 0 and 100),
  estimated_seconds integer,
  quoted_usd numeric(12,6) not null check (quoted_usd >= 0),
  reserved_usd numeric(12,6) not null check (reserved_usd >= quoted_usd),
  charged_usd numeric(12,6) check (charged_usd >= 0),
  provider_id text unique,
  tries integer not null default 0,
  error_code text,
  error_message text,
  favorite boolean not null default false,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (user_id, batch_id, slot)
);
-- One retry per failed video, so a double tap on Try Again can never start two.
create unique index studio_jobs_one_retry on public.studio_jobs (parent_id) where parent_id is not null;
create index studio_jobs_user_created on public.studio_jobs (user_id, created_at desc);
create index studio_jobs_active on public.studio_jobs (updated_at) where status in ('reserved','submitting','queued','running','saving');
create index studio_jobs_product on public.studio_jobs (product_id);
create index studio_products_user on public.studio_products (user_id, created_at desc);

create table public.studio_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('product','person','room','source','frame','result','export','voice','reference')),
  kind text not null check (kind in ('image','video','audio')),
  mime_type text not null,
  name text not null check (length(name) between 1 and 200),
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  seconds numeric(10,3) not null default 0 check (seconds >= 0),
  path text not null unique,
  ready boolean not null default false,
  permission boolean not null default false,
  product_id uuid references public.studio_products(id),
  job_id uuid references public.studio_jobs(id),
  output_index integer,
  favorite boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (job_id, output_index)
);
create index studio_files_user on public.studio_files (user_id, created_at desc);
create index studio_files_product on public.studio_files (product_id);

create table public.studio_saved (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('hook','style','cast','edit')),
  name text not null check (length(name) between 1 and 200),
  data jsonb not null default '{}'::jsonb check (length(data::text) <= 60000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index studio_saved_user on public.studio_saved (user_id, kind, created_at desc);

-- Same lock as the first tables: nobody can reach these from the browser. Only the server function can.
alter table public.studio_settings enable row level security;
alter table public.studio_products enable row level security;
alter table public.studio_jobs enable row level security;
alter table public.studio_files enable row level security;
alter table public.studio_saved enable row level security;
revoke all on public.studio_settings, public.studio_products, public.studio_jobs, public.studio_files, public.studio_saved from public, anon, authenticated;
grant select, insert, update, delete on public.studio_settings, public.studio_products, public.studio_jobs, public.studio_files, public.studio_saved to service_role;

-- Private storage for photos, finished videos and exports. 50 MB a file is the free plan's limit.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('studio-library', 'studio-library', false, 50000000,
  array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','audio/mpeg','audio/wav','audio/mp4','audio/ogg']);

-- What today's work has cost so far. A failed video costs nothing.
create function public.studio_spent_today(p_user uuid, p_tz text default 'America/Los_Angeles')
returns numeric language sql stable security invoker set search_path = '' as $$
  select coalesce(sum(case when status = 'failed' then coalesce(charged_usd, 0) else coalesce(charged_usd, reserved_usd) end), 0)
  from public.studio_jobs
  where user_id = p_user
    and created_at >= pg_catalog.date_trunc('day', pg_catalog.now() at time zone p_tz) at time zone p_tz
$$;

-- Books a batch before anything is sent to VidLab. One at a time per person.
-- Sending the same batch twice (double tap, refresh, bad connection) gives back the first one.
create function public.studio_reserve_jobs(p_user uuid, p_batch uuid, p_jobs jsonb, p_daily_limit numeric, p_tz text default 'America/Los_Angeles')
returns setof public.studio_jobs language plpgsql security invoker set search_path = '' as $$
declare v_total numeric; v_active integer; v_count integer; v_parent uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text, 0));
  if exists (select 1 from public.studio_jobs where user_id = p_user and batch_id = p_batch) then
    return query select * from public.studio_jobs where user_id = p_user and batch_id = p_batch order by slot;
    return;
  end if;
  v_count := pg_catalog.jsonb_array_length(p_jobs);
  if v_count not between 1 and 5 then raise exception 'studio:bad_count'; end if;
  v_parent := (p_jobs->0->>'parent_id')::uuid;
  if v_parent is not null then
    if not exists (select 1 from public.studio_jobs where id = v_parent and user_id = p_user and status = 'failed') then
      raise exception 'studio:not_failed';
    end if;
    if exists (select 1 from public.studio_jobs where parent_id = v_parent) then
      return query select * from public.studio_jobs where parent_id = v_parent;
      return;
    end if;
  end if;
  select coalesce(sum((j->>'reserved_usd')::numeric), 0) into v_total from pg_catalog.jsonb_array_elements(p_jobs) j;
  if v_total < 0 or p_daily_limit <= 0 then raise exception 'studio:bad_cost'; end if;
  select count(*) into v_active from public.studio_jobs
    where user_id = p_user and status in ('reserved','submitting','queued','running','saving');
  if v_active + v_count > 20 then raise exception 'studio:too_many'; end if;
  if public.studio_spent_today(p_user, p_tz) + v_total > p_daily_limit then raise exception 'studio:daily_limit'; end if;
  return query
    insert into public.studio_jobs (user_id, batch_id, slot, kind, parent_id, product_id, title, hook, style, version,
      model_id, model_name, spec, estimated_seconds, quoted_usd, reserved_usd)
    select p_user, p_batch, o.n::integer, o.j->>'kind', (o.j->>'parent_id')::uuid, (o.j->>'product_id')::uuid,
      coalesce(o.j->>'title', ''), coalesce(o.j->>'hook', ''), coalesce(o.j->>'style', ''), coalesce((o.j->>'version')::integer, 1),
      o.j->>'model_id', coalesce(o.j->>'model_name', ''), coalesce(o.j->'spec', '{}'::jsonb), (o.j->>'estimated_seconds')::integer,
      (o.j->>'quoted_usd')::numeric, (o.j->>'reserved_usd')::numeric
    from pg_catalog.jsonb_array_elements(p_jobs) with ordinality as o(j, n)
    returning *;
end $$;

create function public.studio_storage_used() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((metadata->>'size')::bigint), 0)::bigint from storage.objects
$$;

revoke all on function public.studio_spent_today(uuid, text) from public, anon, authenticated;
revoke all on function public.studio_reserve_jobs(uuid, uuid, jsonb, numeric, text) from public, anon, authenticated;
revoke all on function public.studio_storage_used() from public, anon, authenticated;
grant execute on function public.studio_spent_today(uuid, text) to service_role;
grant execute on function public.studio_reserve_jobs(uuid, uuid, jsonb, numeric, text) to service_role;
grant execute on function public.studio_storage_used() to service_role;
