-- Profile photo: a small square JPEG stored as a data URL (the backend checks type and size).
alter table public.users add column avatar text check (avatar is null or length(avatar) <= 150000);
