-- Migración 0002: Seguridad Admin PIN, verificación 2FA por email y sesiones de Club Bohemia

ALTER TABLE club_members ADD COLUMN email TEXT;
ALTER TABLE club_members ADD COLUMN session_token TEXT;
ALTER TABLE club_members ADD COLUMN verified INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_club_members_tenant_email
  ON club_members (tenant_id, email);

CREATE INDEX IF NOT EXISTS idx_club_members_tenant_session
  ON club_members (tenant_id, session_token);

CREATE TABLE IF NOT EXISTS otp_codes (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  whatsapp TEXT,
  code TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_otp_codes_lookup
  ON otp_codes (tenant_id, email, consumed, expires_at);

-- Backfill seguro de emails realistas para socios demo ya sembrados (sin sobreescribir datos existentes)
UPDATE club_members SET email = 'camila.pereyra@gmail.com', verified = 1 WHERE id LIKE '%-mem-1' AND email IS NULL;
UPDATE club_members SET email = 'luciano.benitez@gmail.com', verified = 1 WHERE id LIKE '%-mem-2' AND email IS NULL;
UPDATE club_members SET email = 'sofia.nardelli@gmail.com', verified = 1 WHERE id LIKE '%-mem-3' AND email IS NULL;
UPDATE club_members SET email = 'martin.sponton@gmail.com', verified = 1 WHERE id LIKE '%-mem-4' AND email IS NULL;
UPDATE club_members SET email = 'valentina.cian@gmail.com', verified = 1 WHERE id LIKE '%-mem-5' AND email IS NULL;
