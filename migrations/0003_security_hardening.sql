-- Migración 0003: Endurecimiento de seguridad multi-tenant, rate limiting en D1 e idempotencia
-- 1. Conteo de intentos fallidos por código OTP (máximo 5 intentos por código)
ALTER TABLE otp_codes ADD COLUMN failed_attempts INTEGER NOT NULL DEFAULT 0;

-- 2. Tabla persistente de rate limiting multi-tenant (PIN admin y envíos 2FA por email/IP)
CREATE TABLE IF NOT EXISTS security_rate_limits (
  rate_key TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0,
  window_start_ms INTEGER NOT NULL,
  blocked_until_ms INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_security_rate_limits_tenant_scope
  ON security_rate_limits (tenant_id, scope, updated_at);

-- 3. Tabla atómica de bloqueos de idempotencia (anti-doble pedido < 3s y anti-doble canje simultáneo)
CREATE TABLE IF NOT EXISTS idempotency_locks (
  lock_key TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  response_json TEXT,
  expires_at_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_idempotency_locks_tenant_expires
  ON idempotency_locks (tenant_id, expires_at_ms);
