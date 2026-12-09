-- NivasLedger Supabase Schema for Project: iixfeijnxpfpghcpazgo
-- Run this once in the Supabase SQL Editor (https://supabase.com/dashboard/project/iixfeijnxpfpghcpazgo/sql/new)
-- Stores only AES-256-GCM encrypted apartment vaults and salted scrypt credential hashes.
-- Row Level Security is enabled with zero public/anon policies so only the server-side
-- SUPABASE_SERVICE_ROLE_KEY can read or write apartment records.

create table if not exists public.apartment_codes (
  code text primary key check (code ~ '^[A-Z0-9_-]{3,24}$'),
  apartment_id text not null unique check (apartment_id ~ '^[a-zA-Z0-9_-]{4,64}$'),
  building_name text not null check (char_length(building_name) between 1 and 120),
  owner_uid text,
  member_password_configured boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.apartment_vaults (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{4,64}$'),
  code text not null unique references public.apartment_codes(code) on delete cascade,
  building_name text not null check (char_length(building_name) between 1 and 120),
  owner_uid text,
  created_at_iso text not null,
  auth jsonb not null,
  wrapped_dek_admin jsonb,
  wrapped_dek_member jsonb,
  encrypted_ledger jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_apartment_codes_created_at on public.apartment_codes (created_at desc);
create index if not exists idx_apartment_vaults_code on public.apartment_vaults (code);

-- Enable strict Row Level Security with default-deny for anon/authenticated browser keys.
-- All database reads and writes go exclusively through the Express server using SUPABASE_SERVICE_ROLE_KEY.
alter table public.apartment_codes enable row level security;
alter table public.apartment_vaults enable row level security;

revoke all on public.apartment_codes from anon, authenticated;
revoke all on public.apartment_vaults from anon, authenticated;
