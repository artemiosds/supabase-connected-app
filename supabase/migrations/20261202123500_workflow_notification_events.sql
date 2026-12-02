-- Migration: 20261202123500_workflow_notification_events.sql
-- Registra no historico o resultado da notificacao por e-mail ao gestor.

BEGIN;

ALTER TABLE public.workflow_instance_events
  DROP CONSTRAINT IF EXISTS ck_workflow_instance_events_type;
ALTER TABLE public.workflow_instance_events
  ADD CONSTRAINT ck_workflow_instance_events_type CHECK (
    event_type IN (
      'criado', 'avancado', 'concluido', 'cancelado', 'nota', 'escalado',
      'notificado', 'notificacao_falhou'
    )
  );

COMMIT;
