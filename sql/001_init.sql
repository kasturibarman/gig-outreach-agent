-- Gig Outreach Agent schema (PostgreSQL)
-- Run with: npm run db:migrate

CREATE TABLE IF NOT EXISTS leads (
  id                BIGSERIAL PRIMARY KEY,
  apollo_id         TEXT UNIQUE,
  first_name        TEXT NOT NULL,
  last_name         TEXT NOT NULL,
  title             TEXT,
  company_name      TEXT NOT NULL,
  domain            TEXT,
  linkedin_url      TEXT,
  city              TEXT,
  country           TEXT NOT NULL DEFAULT 'India',
  employee_count    INTEGER,
  bucket            TEXT,
  email             TEXT,
  email_status      TEXT NOT NULL DEFAULT 'unknown',
  fullenrich_job_id TEXT,
  research_json     JSONB,
  email_subject     TEXT,
  email_body        TEXT,
  follow_up_body    TEXT,
  hook_used         TEXT,
  gmail_draft_id    TEXT,
  status            TEXT NOT NULL DEFAULT 'found'
    CHECK (status IN (
      'found',
      'enriching',
      'enriched',
      'no_email',
      'researched',
      'skipped_no_hook',
      'drafted',
      'sent',
      'suppressed'
    )),
  error_message     TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_leads_status ON leads (status);
CREATE INDEX IF NOT EXISTS idx_leads_domain ON leads (LOWER(domain));
CREATE INDEX IF NOT EXISTS idx_leads_email ON leads (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_leads_linkedin ON leads (LOWER(linkedin_url));
CREATE INDEX IF NOT EXISTS idx_leads_fullenrich_job ON leads (fullenrich_job_id);
CREATE INDEX IF NOT EXISTS idx_leads_created_at ON leads (created_at);

CREATE TABLE IF NOT EXISTS suppression_list (
  id           BIGSERIAL PRIMARY KEY,
  email        TEXT UNIQUE,
  domain       TEXT,
  linkedin_url TEXT,
  reason       TEXT NOT NULL DEFAULT 'manual',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (email IS NOT NULL OR domain IS NOT NULL OR linkedin_url IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_suppression_domain ON suppression_list (LOWER(domain));
CREATE INDEX IF NOT EXISTS idx_suppression_linkedin ON suppression_list (LOWER(linkedin_url));

CREATE TABLE IF NOT EXISTS enrichment_batches (
  enrichment_id TEXT PRIMARY KEY,
  lead_count    INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'completed', 'failed')),
  raw_summary   JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at  TIMESTAMPTZ
);

CREATE OR REPLACE FUNCTION set_leads_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_leads_updated_at ON leads;
CREATE TRIGGER trg_leads_updated_at
  BEFORE UPDATE ON leads
  FOR EACH ROW
  EXECUTE FUNCTION set_leads_updated_at();
