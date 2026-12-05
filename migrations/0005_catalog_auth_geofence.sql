-- Migración 0005: Catálogo dinámico en D1 (menu_items), configuración y credenciales
-- PBKDF2-SHA256 por comercio (tenant_settings), y payment_method en orders para cierre de turno.

-- 1. Tabla de productos del menú particionada por tenant_id
CREATE TABLE IF NOT EXISTS menu_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL,
  image_url TEXT NOT NULL DEFAULT '',
  in_stock INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  customization_groups_json TEXT,
  badges_json TEXT,
  tags_json TEXT,
  popular_score INTEGER NOT NULL DEFAULT 75,
  prep_minutes INTEGER NOT NULL DEFAULT 5,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_menu_items_tenant_sort
  ON menu_items (tenant_id, sort_order ASC, name ASC);

-- 2. Configuración y credenciales PBKDF2-SHA256 por comercio
CREATE TABLE IF NOT EXISTS tenant_settings (
  tenant_id TEXT PRIMARY KEY,
  admin_password_hash TEXT NOT NULL,
  admin_salt TEXT NOT NULL,
  require_geofence INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- 3. Medio de pago persistido en comandas para desglose exacto de cierre de turno
ALTER TABLE orders ADD COLUMN payment_method TEXT;
