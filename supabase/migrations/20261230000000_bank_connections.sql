-- Read-only bank link (Plaid, Transactions product only). RLS on, no policies: only the backend connects.
-- The Plaid access token is stored encrypted (AES-256-GCM, key in the backend's BANK_TOKEN_KEY variable).

create table public.bank_connections (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null references public.households(id) on delete cascade,
  created_by         uuid not null references public.users(id),
  plaid_item_id      text not null unique,
  access_token_enc   text not null,
  institution_name   text,
  sync_cursor        text,
  status             text not null default 'active' check (status in ('active', 'needs_relink')),
  last_synced_at     timestamptz,
  created_at         timestamptz not null default now()
);
create index idx_bank_connections_household on public.bank_connections (household_id);

create type public.deposit_status as enum ('pending', 'approved', 'dismissed');

create table public.proposed_deposits (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null references public.households(id) on delete cascade,
  connection_id  uuid references public.bank_connections(id) on delete set null,
  plaid_txn_id   text not null unique,
  amount         numeric(14,2) not null check (amount > 0),
  occurred_on    date not null,
  description    text,
  status         public.deposit_status not null default 'pending',
  decided_by     uuid references public.users(id),
  decided_at     timestamptz,
  transaction_id uuid references public.transactions(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index idx_proposed_deposits_household on public.proposed_deposits (household_id, status);

alter table public.bank_connections enable row level security;
alter table public.proposed_deposits enable row level security;
