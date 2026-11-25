-- EXPERIMENT ONLY. Do not apply to production. No seed/import or external connection.
-- Metadata and the retirement journal are updated atomically in one row.
CREATE TABLE manga_catalog_experiment (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  state jsonb NOT NULL CHECK (
    jsonb_typeof(state) = 'object'
    AND state ? 'index' AND state ? 'retirements'
    AND jsonb_typeof(state->'index') = 'object'
    AND jsonb_typeof(state->'retirements') = 'array'
  )
);
-- Synthetic tests can insert a fixture row explicitly. An absent row fails closed.
