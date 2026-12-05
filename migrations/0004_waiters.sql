-- Migración 0004: Gestión individual de mozos con PIN propio (SHA-256 con sal por comercio),
-- estado de comanda 'ready' (Listo en barra) y auditoría handled_by_waiter en pedidos y alertas.

-- 1. Tabla de mozos particionada por tenant_id
CREATE TABLE IF NOT EXISTS waiters (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_waiters_tenant_pin
  ON waiters (tenant_id, pin_hash);

CREATE INDEX IF NOT EXISTS idx_waiters_tenant_active
  ON waiters (tenant_id, active, created_at DESC);

-- 2. Reconstruir orders para habilitar el estado 'ready' en el CHECK constraint y agregar handled_by_waiter
CREATE TABLE orders_v2 (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  table_number INTEGER NOT NULL,
  items_json TEXT NOT NULL,
  total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'preparing', 'ready', 'delivered')),
  customer_name TEXT,
  handled_by_waiter TEXT,
  is_closed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO orders_v2
  (id, tenant_id, table_number, items_json, total, status, customer_name, handled_by_waiter, is_closed, created_at, updated_at)
SELECT
  id, tenant_id, table_number, items_json, total, status, customer_name, NULL, is_closed, created_at, updated_at
FROM orders;

DROP TABLE orders;
ALTER TABLE orders_v2 RENAME TO orders;

CREATE INDEX IF NOT EXISTS idx_orders_tenant_created
  ON orders (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_table
  ON orders (tenant_id, table_number, is_closed);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_waiter
  ON orders (tenant_id, handled_by_waiter, updated_at DESC);

-- 3. Registrar qué mozo atendió cada alerta de salón
ALTER TABLE live_alerts ADD COLUMN handled_by_waiter TEXT;
