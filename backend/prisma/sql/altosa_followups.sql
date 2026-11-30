-- ALTOSA - Seguimientos programados (n8n)
-- Tabla usada por ALTOSA 06 / ALTOSA TOOL - PROGRAMAR SEGUIMIENTO / 03Y.
-- SQL idempotente: se puede aplicar en cada despliegue.

CREATE TABLE IF NOT EXISTS public.followups (
  id BIGSERIAL PRIMARY KEY,
  lead_id BIGINT NOT NULL,
  motivo TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  due_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS followups_one_open_per_lead
  ON public.followups (lead_id)
  WHERE status IN ('pending', 'active');

CREATE INDEX IF NOT EXISTS followups_due_idx
  ON public.followups (status, due_at);

CREATE INDEX IF NOT EXISTS followups_lead_status_idx
  ON public.followups (lead_id, status);
