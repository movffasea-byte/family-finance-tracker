-- Where the household lives (ISO country code, ZZ = somewhere else or skipped) and the banks it uses.
-- Both are optional and only drive suggestions in the app; they hold no money data.
alter table public.households
  add column country text check (country is null or country ~ '^[A-Z]{2}$'),
  add column banks text check (banks is null or length(banks) between 1 and 200);
