CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, email TEXT UNIQUE, full_name TEXT NOT NULL,
  country_of_residence TEXT, password_hash TEXT NOT NULL, preferred_language TEXT NOT NULL DEFAULT 'en',
  role TEXT NOT NULL DEFAULT 'citizen', is_verified INTEGER NOT NULL DEFAULT 0,
  email_verified INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS verification_codes (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS offices (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, district TEXT NOT NULL, region TEXT NOT NULL,
  address TEXT NOT NULL, phone TEXT, opening_hours TEXT
);
CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', form_data TEXT NOT NULL DEFAULT '{}',
  duplicate_status TEXT NOT NULL DEFAULT 'clear', duplicate_matches TEXT NOT NULL DEFAULT '[]', duplicate_review_note TEXT,
  duplicate_reviewed_by TEXT REFERENCES users(id), duplicate_reviewed_at TEXT,
  office_id TEXT REFERENCES offices(id), appointment_at TEXT, submitted_at TEXT, photo_document_id TEXT,
  photo_storage_path TEXT, photo_original_name TEXT, photo_mime_type TEXT, photo_size_bytes INTEGER,
  card_view_enabled INTEGER NOT NULL DEFAULT 0, card_approved_at TEXT, card_approved_by TEXT REFERENCES users(id),
  card_processing_at TEXT, card_processing_by TEXT REFERENCES users(id),
  card_ready_at TEXT, card_ready_by TEXT REFERENCES users(id),
  collection_office_id TEXT REFERENCES offices(id), collection_instructions TEXT,
  collection_confirmed_at TEXT, collection_confirmed_by TEXT REFERENCES users(id),
  collected_at TEXT, collected_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
ALTER TABLE applications ADD COLUMN IF NOT EXISTS duplicate_status TEXT NOT NULL DEFAULT 'clear';
ALTER TABLE applications ADD COLUMN IF NOT EXISTS duplicate_matches TEXT NOT NULL DEFAULT '[]';
ALTER TABLE applications ADD COLUMN IF NOT EXISTS duplicate_review_note TEXT;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS duplicate_reviewed_by TEXT REFERENCES users(id);
ALTER TABLE applications ADD COLUMN IF NOT EXISTS duplicate_reviewed_at TEXT;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS card_view_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS card_approved_at TEXT;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS card_approved_by TEXT REFERENCES users(id);
ALTER TABLE applications ADD COLUMN IF NOT EXISTS card_processing_at TEXT;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS card_processing_by TEXT REFERENCES users(id);
ALTER TABLE applications ADD COLUMN IF NOT EXISTS card_ready_at TEXT;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS card_ready_by TEXT REFERENCES users(id);
ALTER TABLE applications ADD COLUMN IF NOT EXISTS collection_office_id TEXT REFERENCES offices(id);
ALTER TABLE applications ADD COLUMN IF NOT EXISTS collection_instructions TEXT;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS collection_confirmed_at TEXT;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS collection_confirmed_by TEXT REFERENCES users(id);
ALTER TABLE applications ADD COLUMN IF NOT EXISTS collected_at TEXT;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS collected_by TEXT REFERENCES users(id);
UPDATE applications SET card_view_enabled=1 WHERE status IN ('approved','card_processing','ready_for_collection','completed');
CREATE TABLE IF NOT EXISTS duplicate_cases (
  id TEXT PRIMARY KEY, application_id TEXT NOT NULL UNIQUE REFERENCES applications(id) ON DELETE CASCADE,
  confidence TEXT NOT NULL CHECK(confidence IN ('low','medium','high')), score REAL NOT NULL CHECK(score >= 0 AND score <= 1),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','confirmed_duplicate','false_match','verification_requested','escalated')),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS duplicate_matches (
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES duplicate_cases(id) ON DELETE CASCADE,
  matched_application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  confidence TEXT NOT NULL CHECK(confidence IN ('low','medium','high')), score REAL NOT NULL CHECK(score >= 0 AND score <= 1),
  reasons TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, UNIQUE(case_id, matched_application_id)
);
CREATE TABLE IF NOT EXISTS duplicate_reviews (
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES duplicate_cases(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK(action IN ('confirmed_duplicate','false_match','verification_requested','escalated')),
  comment TEXT NOT NULL, reviewer_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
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
CREATE TABLE IF NOT EXISTS application_events (
  id TEXT PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  from_status TEXT, to_status TEXT NOT NULL, actor_id TEXT REFERENCES users(id), note TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, doc_type TEXT NOT NULL, original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL, storage_path TEXT, mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL,
  checksum TEXT, content BYTEA, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS appointments (
  id TEXT PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, office_id TEXT NOT NULL REFERENCES offices(id),
  starts_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'booked', notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id TEXT REFERENCES applications(id) ON DELETE CASCADE, title TEXT NOT NULL, body TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'in_app', is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY, actor_id TEXT REFERENCES users(id), action TEXT NOT NULL,
  target_type TEXT, target_id TEXT, detail TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notification_outbox (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id TEXT REFERENCES applications(id) ON DELETE CASCADE, channel TEXT NOT NULL, recipient TEXT NOT NULL,
  title TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued_not_sent', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  recipient TEXT NOT NULL,
  template_name TEXT NOT NULL,
  template_language TEXT NOT NULL,
  body_preview TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sent','delivered','failed')),
  provider_message_id TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  sent_at TEXT,
  delivered_at TEXT,
  UNIQUE(application_id, purpose)
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_application ON whatsapp_messages(application_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_status ON whatsapp_messages(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_provider ON whatsapp_messages(provider_message_id);
CREATE TABLE IF NOT EXISTS overseas_arrangements (
  id TEXT PRIMARY KEY, country TEXT NOT NULL, location_name TEXT NOT NULL, location_type TEXT NOT NULL,
  appointment_availability TEXT NOT NULL, verification_instructions TEXT NOT NULL, collection_instructions TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1, updated_by TEXT REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS voice_messages (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id TEXT REFERENCES applications(id) ON DELETE CASCADE, direction TEXT NOT NULL,
  source_language TEXT NOT NULL, target_language TEXT NOT NULL, transcript TEXT NOT NULL, translated_text TEXT NOT NULL,
  confidence REAL NOT NULL, needs_human INTEGER NOT NULL DEFAULT 0, audio_path TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_applications_user ON applications(user_id);
CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_outbox_user ON notification_outbox(user_id);
CREATE INDEX IF NOT EXISTS idx_arrangements_country ON overseas_arrangements(country);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);

INSERT INTO offices(id,name,district,region,address,phone,opening_hours) VALUES
('office-freetown','Freetown National Registration Centre','Freetown','Western Area','13 Mahdi Lane, Freetown','+232 22 224 991','Mon-Fri 08:00-16:00'),
('office-boom','Boom District Registration Office','Boom','Southern','Boom Town, Boom District',NULL,'Mon-Fri 08:30-15:30'),
('office-kenema','Kenema District Registration Office','Kenema','Eastern','Kenema Town, Kenema District',NULL,'Mon-Fri 08:30-15:30'),
('office-makeni','Makeni District Registration Office','Makeni','Northern','Makeni Town, Bombali District',NULL,'Mon-Fri 08:30-15:30'),
('office-kabala','Kabala District Registration Office','Kabala','Northern','Kabala Town, Koinadugu District',NULL,'Mon-Fri 08:30-15:30')
ON CONFLICT(id) DO NOTHING;
