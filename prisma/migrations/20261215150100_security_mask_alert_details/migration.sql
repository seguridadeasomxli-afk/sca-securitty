-- SEC-013: las alertas guardaban el número de identificación completo en `details`.
-- Se enmascara igual que maskTail() (src/lib/mask.ts): últimos 4 visibles.
UPDATE "alerts"
SET "details" = jsonb_set(
  "details"::jsonb,
  '{idNumber}',
  to_jsonb(
    CASE
      WHEN length(btrim("details"->>'idNumber')) <= 4 THEN repeat('•', length(btrim("details"->>'idNumber')))
      ELSE repeat('•', least(length(btrim("details"->>'idNumber')) - 4, 8)) || right(btrim("details"->>'idNumber'), 4)
    END
  )
)
WHERE jsonb_typeof("details"::jsonb) = 'object'
  AND "details" ? 'idNumber'
  AND jsonb_typeof("details"->'idNumber') = 'string'
  AND "details"->>'idNumber' NOT LIKE '•%'
  AND "details"->>'idNumber' NOT LIKE 'ANON-%';
