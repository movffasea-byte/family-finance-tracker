-- Statement upload: deposits can now come from a bank statement file, not only from a Plaid sync.
-- plaid_txn_id becomes optional (the unique rule still holds for the values that exist).
-- import_key is a fingerprint of date + amount + description (+ which repeat it is in the file), so uploading
-- the same or an overlapping statement again never proposes the same deposit twice.

alter table public.proposed_deposits alter column plaid_txn_id drop not null;
alter table public.proposed_deposits add column source text not null default 'bank' check (source in ('bank', 'statement'));
alter table public.proposed_deposits add column import_key text;
create unique index uq_proposed_deposits_import_key on public.proposed_deposits (household_id, import_key) where import_key is not null;
