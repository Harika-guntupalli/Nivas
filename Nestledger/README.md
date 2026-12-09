---
title: Nestledger
emoji: 🏢
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---

# Nestledger (NivasLedger)

Encrypted apartment maintenance, utility expense, corpus fund, and water meter ledger with direct PDF/CSV reporting and Supabase cloud sync.

## Hugging Face Space Secrets

Configure these secrets in **Space Settings → Variables and secrets**:

- `SUPABASE_URL`: `https://iixfeijnxpfpghcpazgo.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY`: Your Supabase Secret / `service_role` key (`sb_secret_...` or `service_role` JWT)
- `SESSION_SECRET`: Strong random string for signing session tokens
- `LEDGER_VAULT_SECRET` *(optional)*: Extra server-side key pepper for encrypted vault envelopes

## Database Setup (Supabase)

Run the SQL migrations in your Supabase SQL Editor:
1. `supabase/migrations/20261208000001_nivasledger_vault.sql`
2. `supabase/migrations/20261208000002_grant_service_role_access.sql` *(if upgrading from an earlier run)*
