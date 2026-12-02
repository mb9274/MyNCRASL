ALTER TABLE applications ADD COLUMN IF NOT EXISTS duplicate_status TEXT NOT NULL DEFAULT 'clear';
ALTER TABLE applications ADD COLUMN IF NOT EXISTS duplicate_matches TEXT NOT NULL DEFAULT '[]';
ALTER TABLE applications ADD COLUMN IF NOT EXISTS duplicate_review_note TEXT;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS duplicate_reviewed_by TEXT REFERENCES users(id);
ALTER TABLE applications ADD COLUMN IF NOT EXISTS duplicate_reviewed_at TEXT;

CREATE TABLE IF NOT EXISTS duplicate_cases (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL UNIQUE REFERENCES applications(id) ON DELETE CASCADE,
  confidence TEXT NOT NULL CHECK (confidence IN ('low','medium','high')),
  score REAL NOT NULL CHECK (score >= 0 AND score <= 1),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','confirmed_duplicate','false_match','verification_requested','escalated')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS duplicate_matches (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES duplicate_cases(id) ON DELETE CASCADE,
  matched_application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  confidence TEXT NOT NULL CHECK (confidence IN ('low','medium','high')),
  score REAL NOT NULL CHECK (score >= 0 AND score <= 1),
  reasons TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  UNIQUE (case_id, matched_application_id)
);
CREATE TABLE IF NOT EXISTS duplicate_reviews (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES duplicate_cases(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('confirmed_duplicate','false_match','verification_requested','escalated')),
  comment TEXT NOT NULL,
  reviewer_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_duplicate_cases_status_confidence ON duplicate_cases(status, confidence, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_duplicate_matches_application ON duplicate_matches(matched_application_id);
CREATE INDEX IF NOT EXISTS idx_duplicate_reviews_case ON duplicate_reviews(case_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_checksum_active ON documents(checksum) WHERE is_active=1 AND checksum IS NOT NULL;

INSERT INTO duplicate_cases(id,application_id,confidence,score,status,created_at,updated_at)
SELECT 'dup_legacy_' || a.id,a.id,'medium',0.50,
  CASE a.duplicate_status WHEN 'confirmed_duplicate' THEN 'confirmed_duplicate' WHEN 'reviewed_clear' THEN 'false_match' WHEN 'verification_requested' THEN 'verification_requested' WHEN 'escalated' THEN 'escalated' ELSE 'open' END,
  COALESCE(a.duplicate_reviewed_at,a.submitted_at,a.created_at),COALESCE(a.duplicate_reviewed_at,a.updated_at)
FROM applications a WHERE a.duplicate_status IN ('flagged','confirmed_duplicate','reviewed_clear','verification_requested','escalated')
ON CONFLICT(application_id) DO NOTHING;
INSERT INTO duplicate_matches(id,case_id,matched_application_id,confidence,score,reasons,created_at)
SELECT 'dpm_legacy_' || a.id || '_' || (match.item->>'applicationId'),dc.id,(match.item->>'applicationId'),
  CASE match.item->>'confidence' WHEN 'high' THEN 'high' WHEN 'low' THEN 'low' ELSE 'medium' END,
  COALESCE(NULLIF(match.item->>'score','')::real,0.50),COALESCE(match.item->'reasons','[]'::jsonb)::text,dc.created_at
FROM applications a JOIN duplicate_cases dc ON dc.application_id=a.id
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(NULLIF(a.duplicate_matches,'')::jsonb,'[]'::jsonb)) AS match(item)
WHERE match.item ? 'applicationId' AND EXISTS(SELECT 1 FROM applications matched WHERE matched.id=match.item->>'applicationId')
ON CONFLICT(case_id,matched_application_id) DO NOTHING;
