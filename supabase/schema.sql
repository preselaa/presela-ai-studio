-- Presela Studio, remote migration. All private data is accessed via the authenticated Edge Function.
begin;
create table public.studio_members (
  email text primary key check (email = lower(email)),
  active boolean not null default true,
  daily_estimate_limit_usd numeric(10,2) not null default 25 check (daily_estimate_limit_usd > 0),
  created_at timestamptz not null default now()
);
create table public.studio_providers (
  id text primary key, display_name text not null, enabled boolean not null default true,
  secret_name text not null, credit_usd numeric(10,6) not null check (credit_usd > 0)
);
create table public.studio_models (
  id text primary key, provider_id text not null references public.studio_providers(id),
  provider_model_id text not null, resolution text not null check (resolution in ('480p','720p')),
  output_usd_per_second numeric(10,6) not null check (output_usd_per_second > 0),
  reference_usd_per_second numeric(10,6) not null check (reference_usd_per_second > 0),
  min_seconds integer not null default 4, max_seconds integer not null default 30,
  enabled boolean not null default true, unique(provider_model_id,resolution)
);
create table public.studio_assets (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check(length(name) between 1 and 150), kind text not null check(kind in ('image','video','audio')),
  mime_type text not null, size_bytes bigint not null check(size_bytes between 1 and 10000000),
  duration_seconds numeric(10,3) not null default 0 check(duration_seconds >= 0 and duration_seconds <= 30),
  object_path text not null unique, created_at timestamptz not null default now()
);
create table public.studio_prompts (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check(length(name) between 1 and 80), prompt text not null check(length(prompt) between 1 and 4000),
  created_at timestamptz not null default now()
);
create table public.studio_generations (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  batch_id uuid not null, variation integer not null check(variation between 1 and 5),
  provider_id text not null references public.studio_providers(id), model_id text not null references public.studio_models(id),
  mode text not null check(mode in ('text','image','reference')), prompt text not null check(length(prompt) between 1 and 4000),
  resolution text not null check(resolution in ('480p','720p')), aspect_ratio text not null,
  duration_seconds integer not null check(duration_seconds between 4 and 30), generate_audio boolean not null default true,
  reference_asset_ids uuid[] not null default '{}', status text not null default 'submitting' check(status in
  ('submitting','waiting','queuing','generating','success','fail','submission_error','unknown')),
  estimated_usd numeric(12,6) not null check(estimated_usd >= 0),
  reserved_usd numeric(12,6) not null check(reserved_usd >= estimated_usd),
  provider_task_id text unique, credits_consumed numeric(12,4), result_urls text[] not null default '{}',
  error_message text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(user_id,batch_id,variation)
);
create index studio_gen_user_created_idx on public.studio_generations(user_id,created_at desc);
create index studio_assets_user_created_idx on public.studio_assets(user_id,created_at desc);
create index studio_prompts_user_created_idx on public.studio_prompts(user_id,created_at desc);
insert into public.studio_providers(id,display_name,secret_name,credit_usd) values ('kie','Kie.AI','KIE_API_KEY',0.005);
insert into public.studio_models(id,provider_id,provider_model_id,resolution,output_usd_per_second,reference_usd_per_second) values
 ('flash-480p','kie','bytedance/seedance-2-5-flash','480p',0.0925,0.0575),
 ('flash-720p','kie','bytedance/seedance-2-5-flash','720p',0.205,0.1275),
 ('standard-480p','kie','bytedance/seedance-2-5','480p',0.14,0.085),
 ('standard-720p','kie','bytedance/seedance-2-5','720p',0.315,0.19);
alter table public.studio_members enable row level security;
alter table public.studio_providers enable row level security;
alter table public.studio_models enable row level security;
alter table public.studio_assets enable row level security;
alter table public.studio_prompts enable row level security;
alter table public.studio_generations enable row level security;
revoke all on public.studio_members,public.studio_providers,public.studio_models,public.studio_assets,public.studio_prompts,public.studio_generations from public,anon,authenticated;
grant select,insert,update,delete on public.studio_members,public.studio_providers,public.studio_models,public.studio_assets,public.studio_prompts,public.studio_generations to service_role;
-- Private bucket; no public or authenticated-client storage permissions are added.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('studio-media','studio-media',false,10000000,array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','audio/mpeg','audio/wav','audio/mp4']);
-- Serialized reservation per owner prevents duplicate batch submissions and concurrent overspend.
create function public.studio_reserve_batch(p_user uuid,p_batch uuid,p_count integer,p_payload jsonb,p_daily_limit numeric)
returns setof public.studio_generations language plpgsql security invoker set search_path = '' as $$
declare v_reserved numeric; v_active integer; v_cost numeric; v_estimate numeric;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,0));
  if exists(select 1 from public.studio_generations where user_id=p_user and batch_id=p_batch) then
    raise exception 'Duplicate batch; refresh generation history.';
  end if;
  if p_count not between 1 and 5 then raise exception 'Invalid variation count.'; end if;
  v_cost := (p_payload->>'reserved_usd')::numeric;
  v_estimate := (p_payload->>'estimated_usd')::numeric;
  if v_cost < v_estimate or v_estimate < 0 or p_daily_limit <= 0 then raise exception 'Invalid cost.'; end if;
  select coalesce(sum(reserved_usd),0) into v_reserved from public.studio_generations
  where user_id=p_user and created_at >= pg_catalog.date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
  select count(*) into v_active from public.studio_generations where user_id=p_user and status in ('submitting','waiting','queuing','generating','unknown');
  if v_active+p_count>20 then raise exception 'Too many active generations. Refresh or review uncertain tasks.'; end if;
  if v_reserved+v_cost*p_count>p_daily_limit then raise exception 'Daily estimated spending limit reached.'; end if;
  return query insert into public.studio_generations(user_id,batch_id,variation,provider_id,model_id,mode,prompt,resolution,aspect_ratio,duration_seconds,generate_audio,reference_asset_ids,estimated_usd,reserved_usd)
    select p_user,p_batch,i,'kie',p_payload->>'model_id',p_payload->>'mode',p_payload->>'prompt',p_payload->>'resolution',p_payload->>'aspect_ratio',(p_payload->>'duration_seconds')::integer,(p_payload->>'generate_audio')::boolean,
      array(select jsonb_array_elements_text(p_payload->'reference_asset_ids')::uuid),v_estimate,v_cost
    from pg_catalog.generate_series(1,p_count) i returning *;
end $$;
revoke all on function public.studio_reserve_batch(uuid,uuid,integer,jsonb,numeric) from public,anon,authenticated;
grant execute on function public.studio_reserve_batch(uuid,uuid,integer,jsonb,numeric) to service_role;
commit;
