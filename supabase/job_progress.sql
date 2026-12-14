alter table public.studio_generations add column if not exists provider_progress numeric(5,2) check (provider_progress between 0 and 100);
