-- Add public descriptive text for a genre. The chatbot reads this column only
-- for requests that match a genre; it remains nullable until descriptions are
-- curated for existing genres.
-- Review the target database and take a backup before applying manually.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';

DO $preflight$
BEGIN
  IF to_regclass('public.genres') IS NULL THEN
    RAISE EXCEPTION 'STOP: public.genres does not exist';
  END IF;
END;
$preflight$;

ALTER TABLE public.genres ADD COLUMN IF NOT EXISTS description text;

NOTIFY pgrst, 'reload schema';
COMMIT;
