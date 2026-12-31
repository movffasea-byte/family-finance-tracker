-- Fingerprint / face unlock (WebAuthn passkeys). The server keeps only each phone's public key and a counter.
-- RLS on, no policies: only the backend connects.

create table public.passkeys (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.users(id) on delete cascade,
  credential_id text not null unique,
  public_key    text not null,
  counter       bigint not null default 0,
  transports    text[],
  name          text not null default 'This phone',
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);
create index idx_passkeys_user on public.passkeys (user_id);

-- One-time challenges, valid for a few minutes. user_id is set when a signed-in user is registering a passkey.
create table public.webauthn_challenges (
  challenge  text primary key,
  user_id    uuid references public.users(id) on delete cascade,
  purpose    text not null check (purpose in ('register', 'login')),
  expires_at timestamptz not null
);

alter table public.passkeys enable row level security;
alter table public.webauthn_challenges enable row level security;
