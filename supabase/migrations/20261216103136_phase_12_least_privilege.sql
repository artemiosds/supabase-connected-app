-- Phase 12: least-privilege grants validated in disposable CI (713 pgTAP checks).
-- Apply to production only after the existing backup/restore and release gates.
-- Explicit grants for objects that inherited Supabase default privileges.
-- No data changes, no changes to existing tenant policies, no broad grants.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

REVOKE ALL ON TABLE
  public.supplier_homologation_checklist_items,
  public.supplier_homologation_events,
  public.supplier_homologations,
  public.supplier_pending_tasks,
  public.supplier_portal_tokens,
  public.supplier_regularity_checks,
  public.workflow_due_digest_deliveries,
  public.workflow_instance_events,
  public.workflow_instance_item_checks,
  public.workflow_instance_step_items,
  public.workflow_instance_steps,
  public.workflow_instances,
  public.workflow_template_step_items,
  public.workflow_template_steps,
  public.workflow_templates
FROM PUBLIC, anon;

-- Supplier history is deactivated by its established business operations.
REVOKE DELETE ON TABLE
  public.supplier_homologations,
  public.supplier_homologation_events,
  public.supplier_regularity_checks,
  public.supplier_pending_tasks,
  public.supplier_portal_tokens
FROM authenticated;

-- Service-only digest claims: the sender inserts, reads and releases failed claims.
REVOKE ALL ON TABLE public.workflow_due_digest_deliveries FROM authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.workflow_due_digest_deliveries TO service_role;
DROP POLICY IF EXISTS p_workflow_due_digest_deny_clients ON public.workflow_due_digest_deliveries;
CREATE POLICY p_workflow_due_digest_deny_clients ON public.workflow_due_digest_deliveries
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- Trusted backend may append/read usage telemetry, but not rewrite it directly.
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.platform_ai_usage FROM service_role;
REVOKE ALL ON FUNCTION public.fn_audit_contract_inspection_record()
  FROM PUBLIC, anon, authenticated;

-- Preserve four existing token-based public APIs. Remove inherited PUBLIC access.
REVOKE EXECUTE ON FUNCTION
  public.get_supplier_portal_data(text),
  public.submit_supplier_portal_document(text,uuid,text,text,text,text,text,date),
  public.get_procurement_quote_portal_data(text),
  public.submit_procurement_quote_portal(text,jsonb)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  public.get_supplier_portal_data(text),
  public.submit_supplier_portal_document(text,uuid,text,text,text,text,text,date),
  public.get_procurement_quote_portal_data(text),
  public.submit_procurement_quote_portal(text,jsonb)
TO anon, authenticated;

-- Assert the intended grant boundaries before committing the disposable candidate.
DO $check$
BEGIN
  IF pg_catalog.has_function_privilege('anon','public.fn_audit_contract_inspection_record()','EXECUTE')
    OR pg_catalog.has_table_privilege('authenticated','public.workflow_due_digest_deliveries','SELECT,INSERT,UPDATE,DELETE')
    OR pg_catalog.has_table_privilege('service_role','public.platform_ai_usage','UPDATE,DELETE,TRUNCATE')
    OR NOT pg_catalog.has_table_privilege('service_role','public.platform_ai_usage','INSERT')
    OR NOT pg_catalog.has_function_privilege('anon','public.get_supplier_portal_data(text)','EXECUTE')
    OR NOT pg_catalog.has_function_privilege('anon','public.get_procurement_quote_portal_data(text)','EXECUTE')
  THEN
    RAISE EXCEPTION 'Least-privilege candidate did not preserve the expected access boundary';
  END IF;
END;
$check$;
COMMIT;
