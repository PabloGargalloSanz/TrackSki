-- A report can publish open kilometres without a total.
-- Existing CHECK constraints still reject negative values or open > known total.
BEGIN;
ALTER TABLE snow_reports ALTER COLUMN total_km DROP NOT NULL;
COMMIT;
