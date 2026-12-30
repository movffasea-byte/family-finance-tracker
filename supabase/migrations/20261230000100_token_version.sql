-- Lets the backend end every session of a user at once (password reset, "log out everywhere").
alter table public.users add column token_version integer not null default 0;
