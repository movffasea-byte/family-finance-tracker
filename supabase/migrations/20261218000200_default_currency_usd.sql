-- The family now uses US dollars. New households default to USD, and every existing household is
-- relabelled USD. This only changes the label; no amounts are converted (none had been entered).
alter table public.households alter column currency set default 'USD';
update public.households set currency = 'USD' where currency <> 'USD';
