-- Email verification: users must prove they own their email before using the app.
-- Only a SHA-256 hash of each token is stored. RLS on with no policies, like every other table.

alter table public.users add column email_verified_at timestamptz;

-- Everyone who exists today counts as verified, so nobody is locked out by this migration.
update public.users set email_verified_at = now() where email_verified_at is null;

create table public.email_verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index idx_email_verifications_user on public.email_verifications (user_id, created_at);

alter table public.email_verifications enable row level security;
