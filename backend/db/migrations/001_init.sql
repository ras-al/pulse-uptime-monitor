-- PULSE initial schema.
-- Applied by scripts/migrate.ts inside a transaction; tracked in schema_migrations.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Settings: a single typed row. The CHECK on id guarantees there is only one.
-- ---------------------------------------------------------------------------
CREATE TABLE settings (
  id                      BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  check_interval_seconds  INTEGER NOT NULL DEFAULT 60    CHECK (check_interval_seconds BETWEEN 30 AND 3600),
  slow_threshold_ms       INTEGER NOT NULL DEFAULT 2000  CHECK (slow_threshold_ms BETWEEN 100 AND 60000),
  request_timeout_ms      INTEGER NOT NULL DEFAULT 10000 CHECK (request_timeout_ms BETWEEN 1000 AND 30000),
  failure_retries         INTEGER NOT NULL DEFAULT 1     CHECK (failure_retries BETWEEN 0 AND 3),
  retention_days          INTEGER NOT NULL DEFAULT 30    CHECK (retention_days BETWEEN 1 AND 365),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO settings (id) VALUES (TRUE);

-- ---------------------------------------------------------------------------
-- Websites
-- ---------------------------------------------------------------------------
CREATE TABLE websites (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                   TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  url                    TEXT NOT NULL CHECK (char_length(url) <= 2048),
  normalized_url         TEXT NOT NULL,
  is_active              BOOLEAN NOT NULL DEFAULT TRUE,
  current_status         TEXT CHECK (current_status IN ('UP', 'SLOW', 'DOWN')),
  last_checked_at        TIMESTAMPTZ,
  last_response_time_ms  INTEGER,
  last_status_code       INTEGER,
  last_error_code        TEXT,
  last_error_message     TEXT,
  -- Scheduling: the worker claims rows whose next_check_at has passed.
  next_check_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX websites_normalized_url_key ON websites (normalized_url);
CREATE INDEX websites_due_idx ON websites (next_check_at) WHERE is_active;

-- ---------------------------------------------------------------------------
-- Checks: one row per completed monitoring check.
-- ---------------------------------------------------------------------------
CREATE TABLE checks (
  id                BIGSERIAL PRIMARY KEY,
  website_id        UUID NOT NULL REFERENCES websites (id) ON DELETE CASCADE,
  checked_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  status            TEXT NOT NULL CHECK (status IN ('UP', 'SLOW', 'DOWN')),
  response_time_ms  INTEGER,
  status_code       INTEGER,
  error_code        TEXT,
  error_message     TEXT,
  method            TEXT,
  redirect_count    INTEGER NOT NULL DEFAULT 0,
  attempts          INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX checks_website_time_idx ON checks (website_id, checked_at DESC);
CREATE INDEX checks_time_idx ON checks (checked_at);

-- ---------------------------------------------------------------------------
-- Incidents: a contiguous DOWN period for a website.
-- ---------------------------------------------------------------------------
CREATE TABLE incidents (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id          UUID NOT NULL REFERENCES websites (id) ON DELETE CASCADE,
  status              TEXT NOT NULL DEFAULT 'ONGOING' CHECK (status IN ('ONGOING', 'RESOLVED')),
  started_at          TIMESTAMPTZ NOT NULL,
  resolved_at         TIMESTAMPTZ,
  error_code          TEXT,
  error_message       TEXT,
  status_code         INTEGER,
  last_error_code     TEXT,
  last_error_message  TEXT,
  failed_checks       INTEGER NOT NULL DEFAULT 1,
  start_check_id      BIGINT REFERENCES checks (id) ON DELETE SET NULL,
  resolve_check_id    BIGINT REFERENCES checks (id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((status = 'ONGOING') = (resolved_at IS NULL))
);
-- At most one open incident per website, enforced by the database.
CREATE UNIQUE INDEX incidents_one_open_per_website ON incidents (website_id) WHERE status = 'ONGOING';
CREATE INDEX incidents_started_idx ON incidents (started_at DESC);
CREATE INDEX incidents_website_idx ON incidents (website_id, started_at DESC);

-- ---------------------------------------------------------------------------
-- Activity events (dashboard feed). website_id is nullable so the feed keeps
-- "website removed" entries after the website row is gone.
-- ---------------------------------------------------------------------------
CREATE TABLE events (
  id            BIGSERIAL PRIMARY KEY,
  website_id    UUID REFERENCES websites (id) ON DELETE SET NULL,
  website_name  TEXT NOT NULL,
  type          TEXT NOT NULL CHECK (type IN (
                  'WEBSITE_ADDED', 'WEBSITE_REMOVED', 'MONITORING_PAUSED', 'MONITORING_RESUMED',
                  'WENT_DOWN', 'RECOVERED', 'BECAME_SLOW')),
  detail        TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX events_created_idx ON events (created_at DESC);

-- ---------------------------------------------------------------------------
-- AI explanations, cached by a hash of the facts that were sent to the model.
-- ---------------------------------------------------------------------------
CREATE TABLE explanations (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id   UUID NOT NULL REFERENCES websites (id) ON DELETE CASCADE,
  incident_id  UUID REFERENCES incidents (id) ON DELETE CASCADE,
  check_id     BIGINT REFERENCES checks (id) ON DELETE SET NULL,
  input_hash   TEXT NOT NULL,
  source       TEXT NOT NULL CHECK (source IN ('ai', 'rules')),
  model        TEXT,
  content      JSONB NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX explanations_lookup_idx ON explanations (website_id, input_hash, created_at DESC);

-- ---------------------------------------------------------------------------
-- Worker lease: guarantees a single active scheduler across worker replicas.
-- A lease (rather than pg_advisory_lock) works through connection poolers.
-- ---------------------------------------------------------------------------
CREATE TABLE worker_leases (
  name          TEXT PRIMARY KEY,
  holder        TEXT NOT NULL,
  acquired_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  heartbeat_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL
);
