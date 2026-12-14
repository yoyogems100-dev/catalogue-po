-- A short clip of the stone in a photo, played as an extra view on the
-- category page. Path inside the public `photos` bucket; null = no clip.
alter table public.photos add column if not exists video_path text;
