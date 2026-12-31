-- New sign-ups are off. This holds even if the switch in the Supabase dashboard is on.
-- 1) An email that is not in studio_members can never get an account.
-- 2) An approved email can only be added by the owner in the dashboard (Add user, with Auto Confirm ticked).
--    A public sign-up is never confirmed at once, so it is thrown away.
create function public.studio_block_unapproved_login() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.studio_members m where m.active and m.email = lower(new.email)) then
    raise exception 'New sign-ups are off.';
  end if;
  return new;
end $$;

create function public.studio_block_public_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from auth.users u where u.id = new.id and u.email_confirmed_at is null) then
    raise exception 'New sign-ups are off.';
  end if;
  return null;
end $$;

revoke all on function public.studio_block_unapproved_login() from public, anon, authenticated;
revoke all on function public.studio_block_public_signup() from public, anon, authenticated;
grant execute on function public.studio_block_unapproved_login() to supabase_auth_admin;
grant execute on function public.studio_block_public_signup() to supabase_auth_admin;

create trigger studio_block_unapproved_login before insert on auth.users
  for each row execute function public.studio_block_unapproved_login();
create constraint trigger studio_block_public_signup after insert on auth.users
  deferrable initially deferred for each row execute function public.studio_block_public_signup();
