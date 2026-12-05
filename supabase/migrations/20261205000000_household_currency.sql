-- One currency per household, as an ISO 4217 code. Existing households stay on naira.
-- The API validates the code against its short list; the database only checks the shape,
-- so adding a currency later needs no migration.
alter table public.households
  add column currency text not null default 'NGN'
  check (currency ~ '^[A-Z]{3}$');
