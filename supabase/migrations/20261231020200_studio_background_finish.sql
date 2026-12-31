-- Finishes and saves videos when the page is closed. Runs once a minute, and only calls the server
-- when something is still being made. The secret is made here, inside the database, and never leaves it.
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'studio_hook_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'studio_hook_secret', 'Signs calls to studio-hook');
  end if;
end $$;

create function public.studio_hook_sig(p text) returns text
language sql stable security definer set search_path = '' as $$
  select encode(extensions.hmac(p, (select decrypted_secret from vault.decrypted_secrets where name = 'studio_hook_secret'), 'sha256'), 'hex')
$$;
revoke all on function public.studio_hook_sig(text) from public, anon, authenticated;
grant execute on function public.studio_hook_sig(text) to service_role;

select cron.schedule('studio-finish-videos', '* * * * *', $job$
  select net.http_post(
    url := 'https://ymqlwoacrdrjayotuedj.supabase.co/functions/v1/studio-hook',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-studio-sig', public.studio_hook_sig('cron')),
    body := '{"cron":true}'::jsonb,
    timeout_milliseconds := 60000)
  where exists (select 1 from public.studio_jobs where status in ('reserved','submitting','queued','running','saving'))
$job$);
-- Keeps this job's own run log short. Touches nothing else.
select cron.schedule('studio-trim-run-log', '17 9 * * *', $job$
  delete from cron.job_run_details d using cron.job j
  where j.jobid = d.jobid and j.jobname in ('studio-finish-videos','studio-trim-run-log') and d.end_time < now() - interval '3 days'
$job$);
