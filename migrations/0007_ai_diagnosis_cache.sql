-- Migración 0007: Caché inteligente en D1 para Diagnóstico IA por comercio
-- Evita gastar cuota innecesaria al recargar la pestaña Diagnóstico IA.

CREATE TABLE IF NOT EXISTS ai_diagnoses (
  tenant_id TEXT PRIMARY KEY,
  diagnosis_json TEXT NOT NULL,
  metrics_json TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  generated_at TEXT NOT NULL
);
