-- ID card approval, collection and WhatsApp delivery tracking.
-- Safe to run more than once on PostgreSQL/Neon.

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

UPDATE applications
SET card_view_enabled = 1
WHERE status IN ('approved', 'card_processing', 'ready_for_collection', 'completed');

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

CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_application
  ON whatsapp_messages(application_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_status
  ON whatsapp_messages(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_provider
  ON whatsapp_messages(provider_message_id);
