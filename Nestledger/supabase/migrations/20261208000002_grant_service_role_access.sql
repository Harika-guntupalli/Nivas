-- NivasLedger: Ensure service_role has explicit table/sequence grants and RLS policies
-- while keeping public, anon, and authenticated completely blocked.
-- Run this in Supabase Dashboard -> SQL Editor if you already ran 20261208000001_nivasledger_vault.sql.

begin;

revoke all on table public.apartment_vaults from public, anon, authenticated;
revoke all on table public.apartment_migration_log from public, anon, authenticated;

grant usage on schema public to service_role;
grant all on table public.apartment_vaults to service_role;
grant all on table public.apartment_migration_log to service_role;
grant usage, select on all sequences in schema public to service_role;

drop policy if exists "service_role_full_access_apartment_vaults" on public.apartment_vaults;
create policy "service_role_full_access_apartment_vaults"
  on public.apartment_vaults
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service_role_full_access_apartment_migration_log" on public.apartment_migration_log;
create policy "service_role_full_access_apartment_migration_log"
  on public.apartment_migration_log
  for all
  to service_role
  using (true)
  with check (true);

commit;
