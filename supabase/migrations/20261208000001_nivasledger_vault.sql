-- NivasLedger Encrypted Apartment Vault Migration
-- Target Supabase Project: https://iixfeijnxpfpghcpazgo.supabase.co
-- Run this SQL in Supabase Dashboard -> SQL Editor (or via `supabase db push`).

begin;

create table if not exists public.apartment_vaults (
  id text primary key
    check (id ~ '^[a-zA-Z0-9_-]{4,64}$'),
  code text not null unique
    check (code ~ '^[A-Z0-9_-]{3,24}$'),
  building_name text not null
    check (char_length(trim(building_name)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  auth jsonb not null
    check (jsonb_typeof(auth) = 'object'),
  wrapped_dek_admin jsonb
    check (wrapped_dek_admin is null or jsonb_typeof(wrapped_dek_admin) = 'object'),
  wrapped_dek_member jsonb
    check (wrapped_dek_member is null or jsonb_typeof(wrapped_dek_member) = 'object'),
  wrapped_dek_env_admin jsonb
    check (wrapped_dek_env_admin is null or jsonb_typeof(wrapped_dek_env_admin) = 'object'),
  wrapped_dek_env jsonb
    check (wrapped_dek_env is null or jsonb_typeof(wrapped_dek_env) = 'object'),
  encrypted_ledger jsonb not null
    check (
      jsonb_typeof(encrypted_ledger) = 'object'
      and encrypted_ledger->>'algorithm' = 'aes-256-gcm'
    )
);

create index if not exists idx_apartment_vaults_code_upper
  on public.apartment_vaults (upper(code));

create index if not exists idx_apartment_vaults_created_at
  on public.apartment_vaults (created_at desc);

create table if not exists public.apartment_migration_log (
  id bigint generated always as identity primary key,
  apartment_id text not null references public.apartment_vaults(id) on delete cascade,
  action text not null
    check (action in ('register', 'update', 'password_rotate', 'cloud_migrate')),
  created_at timestamptz not null default now()
);

create index if not exists idx_apartment_migration_log_apartment_id
  on public.apartment_migration_log (apartment_id, created_at desc);

create or replace function public.set_apartment_vault_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_apartment_vaults_updated_at on public.apartment_vaults;
create trigger trg_apartment_vaults_updated_at
  before update on public.apartment_vaults
  for each row
  execute function public.set_apartment_vault_updated_at();

-- Strict Row Level Security: deny all direct browser (anon / authenticated) access.
-- Only the NivasLedger backend server using SUPABASE_SERVICE_ROLE_KEY (service_role) may access vault envelopes.
alter table public.apartment_vaults enable row level security;
alter table public.apartment_vaults force row level security;

alter table public.apartment_migration_log enable row level security;
alter table public.apartment_migration_log force row level security;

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
