-- Migration: 20261207154500_restore_workflow_notification_event_types.sql
-- Restaura os tipos 'notificado' e 'notificacao_falhou' sobrescritos por 20261202130000_workflow_escalation.sql.

BEGIN;

ALTER TABLE public.workflow_instance_events
  DROP CONSTRAINT IF EXISTS ck_workflow_instance_events_type;

ALTER TABLE public.workflow_instance_events
  ADD CONSTRAINT ck_workflow_instance_events_type CHECK (
    event_type IN (
      'criado',
      'avancado',
      'concluido',
      'cancelado',
      'nota',
      'escalado',
      'notificado',
      'notificacao_falhou'
    )
  );

COMMIT;
