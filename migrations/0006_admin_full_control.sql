-- Migración 0006: Control total del salón (cantidad dinámica de mesas) y programa
-- de fidelización Club configurable desde D1 en tenant_settings.

ALTER TABLE tenant_settings ADD COLUMN table_count INTEGER NOT NULL DEFAULT 10;
ALTER TABLE tenant_settings ADD COLUMN ars_per_point INTEGER NOT NULL DEFAULT 1000;
ALTER TABLE tenant_settings ADD COLUMN welcome_bonus_points INTEGER NOT NULL DEFAULT 15;
ALTER TABLE tenant_settings ADD COLUMN rewards_json TEXT;
