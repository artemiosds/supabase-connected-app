-- Phase 12: cover the ten foreign keys reported by SMS2 performance advisors.
-- Additive only. Existing indexes remain unchanged; no data or RLS changes.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE INDEX IF NOT EXISTS phase12_annual_procurement_demands_reviewed_by_idx
  ON public.annual_procurement_demands (reviewed_by);
CREATE INDEX IF NOT EXISTS phase12_contract_inspection_records_contract_id_idx
  ON public.contract_inspection_records (contract_id);
CREATE INDEX IF NOT EXISTS phase12_workflow_due_digest_deliveries_user_id_idx
  ON public.workflow_due_digest_deliveries (user_id);
CREATE INDEX IF NOT EXISTS phase12_workflow_instance_events_actor_id_idx
  ON public.workflow_instance_events (actor_id);
CREATE INDEX IF NOT EXISTS phase12_workflow_instance_item_checks_tenant_id_item_id_idx
  ON public.workflow_instance_item_checks (tenant_id, item_id);
CREATE INDEX IF NOT EXISTS phase12_workflow_instance_item_checks_checked_by_idx
  ON public.workflow_instance_item_checks (checked_by);
CREATE INDEX IF NOT EXISTS phase12_workflow_instances_assigned_to_idx
  ON public.workflow_instances (assigned_to);
CREATE INDEX IF NOT EXISTS phase12_workflow_instances_escalated_to_idx
  ON public.workflow_instances (escalated_to);
CREATE INDEX IF NOT EXISTS phase12_workflow_instances_started_by_idx
  ON public.workflow_instances (started_by);
CREATE INDEX IF NOT EXISTS phase12_workflow_templates_created_by_idx
  ON public.workflow_templates (created_by);
COMMIT;
