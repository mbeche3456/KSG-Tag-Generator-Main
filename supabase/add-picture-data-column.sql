-- Run in Supabase SQL Editor for databases created before photo support.
ALTER TABLE public.tags ADD COLUMN IF NOT EXISTS picture_data text;
NOTIFY pgrst, 'reload schema';
