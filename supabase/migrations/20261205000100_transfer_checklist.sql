-- "Move it in your bank" checklist. The app only records that the owner moved the money.
-- held_at is a free-text label for where a pocket's real money lives (a bank or savings app).
alter table public.pockets
  add column held_at text check (held_at is null or length(held_at) between 1 and 80);

alter table public.allocation_lines
  add column moved_at timestamptz,
  add column moved_by uuid references public.users(id);
