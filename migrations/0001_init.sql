-- Migración inicial multi-tenant para Cloudflare D1 (sistemascafeterias-db)
-- Todas las tablas están particionadas e indexadas por tenant_id.

CREATE TABLE IF NOT EXISTS tables_state (
  tenant_id TEXT NOT NULL,
  table_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'free' CHECK (status IN ('free', 'occupied', 'calling_waiter', 'requesting_bill')),
  payment_method TEXT,
  waiter_called_at TEXT,
  bill_requested_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, table_number)
);

CREATE INDEX IF NOT EXISTS idx_tables_state_tenant
  ON tables_state (tenant_id);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  table_number INTEGER NOT NULL,
  items_json TEXT NOT NULL,
  total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'preparing', 'delivered')),
  customer_name TEXT,
  is_closed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_created
  ON orders (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_table
  ON orders (tenant_id, table_number, is_closed);

CREATE TABLE IF NOT EXISTS club_members (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 20,
  coupon TEXT NOT NULL DEFAULT 'BOHEMIA15',
  visits INTEGER NOT NULL DEFAULT 1,
  favorite_item TEXT NOT NULL DEFAULT 'Flat White',
  welcome_coupon_redeemed INTEGER NOT NULL DEFAULT 0,
  last_visit_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_club_members_tenant
  ON club_members (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS live_alerts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('order', 'waiter', 'bill', 'club')),
  table_number INTEGER,
  message TEXT NOT NULL,
  acknowledged INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_live_alerts_tenant_created
  ON live_alerts (tenant_id, created_at DESC);
