-- Migration: 20261201170000_workflow_due_digest_deliveries.sql
-- Registro de envio do resumo diario de prazos dos fluxos (idempotencia).

BEGIN;

CREATE TABLE IF NOT EXISTS public.workflow_due_digest_deliveries (
  id            uuid          NOT NULL DEFAULT gen_random_uuid(),
  tenant_id     uuid          NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id       uuid          NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  digest_date   date          NOT NULL,
  status        text          NOT NULL DEFAULT 'sent',
  sent_at       timestamptz   NOT NULL DEFAULT now(),

  CONSTRAINT pk_workflow_due_digest_deliveries PRIMARY KEY (id),
  CONSTRAINT ux_workflow_due_digest_deliveries_unique UNIQUE (tenant_id, user_id, digest_date),
  CONSTRAINT ck_workflow_due_digest_deliveries_status CHECK (
    status IN ('sent', 'failed')
  )
);

ALTER TABLE public.workflow_due_digest_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_due_digest_deliveries FORCE ROW LEVEL SECURITY;

-- Apenas service_role (Edge Function) acessa; nenhum grant para authenticated/anon.

COMMIT;
