-- Individual authorization guard regression for every public SECURITY DEFINER
-- RPC currently executable by authenticated users in the SMS2 schema.
-- All checks run against a disposable local Supabase database in CI.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT extensions.plan(104);

SELECT extensions.is(
 (SELECT count(*)::integer
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.prosecdef
    AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')),
 87,
 'the explicitly inventoried authenticated SECURITY DEFINER API surface remains exactly 87 functions'
);

SELECT extensions.is(
 (SELECT count(*)::integer
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.prosecdef
    AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
    AND pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
    AND p.oid NOT IN (
      'public.list_public_commercial_plans()'::regprocedure,
      'public.get_supplier_portal_data(text)'::regprocedure,
      'public.submit_supplier_portal_document(text,uuid,text,text,text,text,text,date)'::regprocedure,
      'public.get_procurement_quote_portal_data(text)'::regprocedure,
      'public.submit_procurement_quote_portal(text,jsonb)'::regprocedure
    )),
 0,
 'no authenticated SECURITY DEFINER function outside the four token portals and read-only public catalogue is executable by anon'
);

SELECT extensions.is(
 (SELECT count(*)::integer
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.prosecdef
    AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
    AND NOT (COALESCE(p.proconfig,ARRAY[]::text[]) @> ARRAY['search_path=""'])),
 0,
 'every reviewed authenticated SECURITY DEFINER function pins an empty search_path'
);

WITH reviewed(signature, test_name, required_fragments) AS (
 VALUES
 ('public.list_public_commercial_plans()','public catalogue returns only active commercial plans',ARRAY['%FROM public.platform_plans%','%WHERE p.is_active%']::text[]),
 ('public.submit_platform_trial_request(text,text)','trial request binds confirmed applicant and serializes retries',ARRAY['%auth.uid()%','%email_confirmed_at%','%pg_advisory_xact_lock%']::text[]),
 ('public.review_platform_trial_request(uuid,boolean)','trial approval is Master-only and atomic',ARRAY['%app_auth.is_platform_admin()%','%FOR UPDATE%','%create_tenant_with_admin_commercial%']::text[]),
 ('public.activate_my_platform_staff()','activate_my_platform_staff binds activation to the current authenticated and confirmed account',ARRAY['%auth.uid()%','%email_confirmed_at%']::text[]),
 ('public.activate_my_platform_support_agent()','activate_my_platform_support_agent binds activation to the current authenticated and confirmed account',ARRAY['%auth.uid()%','%email_confirmed_at%']::text[]),
 ('public.can_invite_platform_staff(text)','can_invite_platform_staff requires Master authorization',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.can_manage_platform_staff()','can_manage_platform_staff delegates to the Master authorization helper',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.can_manage_platform_support_team()','can_manage_platform_support_team delegates to the scoped support authorization helper',ARRAY['%app_auth.can_manage_platform_support_team()%']::text[]),
 ('public.end_platform_support_session(uuid)','end_platform_support_session can close only the current actor own session',ARRAY['%actor_id=(SELECT auth.uid())%']::text[]),
 ('public.get_document_workflow_capabilities(uuid)','get_document_workflow_capabilities checks tenant permission, standing and module access',ARRAY['%has_tenant_data_permission%','%is_tenant_in_good_standing%','%is_tenant_module_enabled%']::text[]),
 ('public.get_procurement_price_capabilities(uuid)','get_procurement_price_capabilities checks procurement approval permission, standing and module access',ARRAY['%procurement:approve_price%','%is_tenant_in_good_standing%','%is_tenant_module_enabled%']::text[]),
 ('public.approve_procurement_item_price(uuid,uuid,text,text,text,numeric)','approve_procurement_item_price binds the authenticated actor and records auditable pricing calculations',ARRAY['%auth.uid()%','%procurement:approve_price%','%procurement_price_approvals%','%audit_events%']::text[]),
 ('public.select_procurement_price_quote(uuid,uuid,uuid)','select_procurement_price_quote binds the authenticated actor and checks tenant permission, standing and module access',ARRAY['%auth.uid()%','%has_tenant_data_permission%','%is_tenant_in_good_standing%','%is_tenant_module_enabled%','%app_auth.price_estimate_write%']::text[]),
 ('public.get_my_platform_staff_access()','get_my_platform_staff_access reads only the current user staff record',ARRAY['%user_id=(SELECT auth.uid())%']::text[]),
 ('public.get_my_platform_support_status()','get_my_platform_support_status scopes returned support status to the current user',ARRAY['%auth.uid()%']::text[]),
 ('public.get_platform_staff_metrics()','get_platform_staff_metrics requires an explicit internal metrics or billing permission',ARRAY['%has_platform_staff_permission%']::text[]),
 ('public.get_tenant_role_management_capability(uuid)','get_tenant_role_management_capability checks tenant role permission and commercial standing',ARRAY['%has_tenant_permission%','%is_tenant_in_good_standing%']::text[]),
 ('public.list_generated_document_workflows(uuid)','list_generated_document_workflows checks view permission, standing and document module',ARRAY['%documents:view%','%is_tenant_in_good_standing%','%is_tenant_module_enabled%']::text[]),
 ('public.list_my_platform_support_tenants_safe()','list_my_platform_support_tenants_safe limits results to the current assigned support agent and view flag',ARRAY['%agent_user_id=(SELECT auth.uid())%','%can_view_suppliers%']::text[]),
 ('public.list_platform_staff()','list_platform_staff requires Master authorization',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.list_platform_staff_audit_events(integer)','list_platform_staff_audit_events requires audit.view permission',ARRAY['%audit.view%']::text[]),
 ('public.list_platform_staff_roles()','list_platform_staff_roles requires Master authorization',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.list_platform_staff_tenants()','list_platform_staff_tenants requires at least one explicit client, plan, billing or support permission',ARRAY['%clients.view%','%plans.view%','%billing.summary.view%']::text[]),
 ('public.list_platform_support_assignments(uuid)','list_platform_support_assignments requires support-team management permission',ARRAY['%app_auth.can_manage_platform_support_team()%']::text[]),
 ('public.list_platform_support_candidates()','list_platform_support_candidates requires support-team management permission',ARRAY['%app_auth.can_manage_platform_support_team()%']::text[]),
 ('public.list_platform_support_team()','list_platform_support_team requires support-team management permission',ARRAY['%app_auth.can_manage_platform_support_team()%']::text[]),
 ('public.list_tenant_admin_candidates()','list_tenant_admin_candidates requires Master authorization',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.record_contract_item_consumption(uuid,uuid,numeric,text,text)','record_contract_item_consumption binds the actor and checks tenant permission and contract module',ARRAY['%auth.uid()%','%has_tenant_data_permission%','%is_tenant_module_enabled%']::text[]),
 ('public.register_platform_staff(uuid,text,text,uuid[])','register_platform_staff requires Master authorization and validates the invited Auth account',ARRAY['%app_auth.is_platform_admin()%','%email_confirmed_at%']::text[]),
 ('public.register_platform_support_agent(uuid,text,text,uuid,boolean,boolean,boolean)','register_platform_support_agent requires scoped support-management permission and validates the Auth account',ARRAY['%app_auth.can_manage_platform_support_team()%','%email_confirmed_at%']::text[]),
 ('public.reverse_contract_item_consumption(uuid,uuid,text)','reverse_contract_item_consumption binds the actor and checks tenant permission and contract module',ARRAY['%auth.uid()%','%has_tenant_data_permission%','%is_tenant_module_enabled%']::text[]),
 ('public.revoke_platform_staff_invitation(uuid)','revoke_platform_staff_invitation requires Master authorization',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.revoke_platform_support_invitation(uuid)','revoke_platform_support_invitation requires scoped support-management permission',ARRAY['%app_auth.can_manage_platform_support_team()%']::text[]),
 ('public.save_platform_staff_role(uuid,text,text,text,text[])','save_platform_staff_role requires Master authorization and retains the base dashboard permission',ARRAY['%app_auth.is_platform_admin()%','%dashboard.view%']::text[]),
 ('public.save_contract_renewal_assessment(uuid,uuid,jsonb)','save_contract_renewal_assessment requires tenant update permission, standing and the contracts module',ARRAY['%has_tenant_data_permission%','%documents:update%','%is_tenant_in_good_standing%','%is_tenant_module_enabled%','%ON CONFLICT (tenant_id, contract_id)%']::text[]),
 ('public.save_contract_renewal_checklist_item(uuid,uuid,text,uuid,date,text,text,text)','save_contract_renewal_checklist_item requires tenant update permission and validates active assignees and evidence',ARRAY['%has_tenant_data_permission%','%documents:update%','%tenant_memberships%','%status = ''active''%','%evidence_reference%']::text[]),
 ('public.validate_contract_renewal_addendum(uuid,uuid)','validate_contract_renewal_addendum checks legal prerequisites, the ten-year limit and required checklist completion',ARRAY['%has_tenant_data_permission%','%documents:view%','%documents:create%','%is_tenant_in_good_standing%','%is_tenant_module_enabled%','%contract_renewal_checklist_items%','%proposed_end_date%','%accumulated_months%']::text[]),
 ('public.save_tenant_role_with_permissions(uuid,uuid,text,text,text,uuid[])','save_tenant_role_with_permissions checks the tenant role-management permission and tenant-scoped role lookup',ARRAY['%has_tenant_permission%','%r.tenant_id=p_tenant_id%']::text[]),
 ('public.set_platform_staff_roles(uuid,uuid[])','set_platform_staff_roles requires Master authorization',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.set_platform_staff_status(uuid,text)','set_platform_staff_status requires Master authorization and confirmed Auth identity before reactivation',ARRAY['%app_auth.is_platform_admin()%','%email_confirmed_at%']::text[]),
 ('public.set_platform_support_agent_status(uuid,text)','set_platform_support_agent_status requires scoped support-management permission and confirmed Auth identity before reactivation',ARRAY['%app_auth.can_manage_platform_support_team()%','%email_confirmed_at%']::text[]),
 ('public.set_platform_support_assignment(uuid,uuid,boolean,boolean,boolean,boolean)','set_platform_support_assignment requires support management and an active target agent',ARRAY['%app_auth.can_manage_platform_support_team()%','%a.user_id=p_agent_user_id%','%a.status=''active''%']::text[]),
 ('public.start_platform_support_session(uuid,text)','start_platform_support_session binds the actor, active assignment and time-limited session',ARRAY['%auth.uid()%','%platform_support_assignments%','%expires_at%']::text[]),
 ('public.cancel_generated_document_workflow(uuid,uuid,text)','cancel_generated_document_workflow binds the current actor and requires tenant update permission, standing and the document module',ARRAY['%auth.uid()%','%has_tenant_data_permission%','%documents:update%','%is_tenant_in_good_standing%','%is_tenant_module_enabled%','%generated_document_workflow_events%','%audit_events%']::text[]),
 ('public.transition_generated_document_workflow(uuid,uuid,text,text)','transition_generated_document_workflow binds the actor and requires approval permission for decisions',ARRAY['%auth.uid()%','%documents:approve%','%generated_document_workflow_events%']::text[]),
 ('public.advance_workflow_instance(uuid,uuid,text,uuid)','advance_workflow_instance retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:update'')%','%is_tenant_in_good_standing(p_tenant_id)%']::text[]),
 ('public.annual_demand_capabilities(uuid)','annual_demand_capabilities retains its documented authorization guard',ARRAY['%has_tenant_data_permission(p_tenant_id, ''documents:view'')%','%has_tenant_data_permission(p_tenant_id, ''documents:create'')%','%has_tenant_data_permission(p_tenant_id, ''documents:approve'')%','%is_tenant_in_good_standing(p_tenant_id)%','%is_tenant_module_enabled(p_tenant_id, ''pca'')%']::text[]),
 ('public.apply_tenant_onboarding_defaults(uuid)','apply_tenant_onboarding_defaults retains its documented authorization guard',ARRAY['%auth.uid()%','%is_platform_admin()%','%has_tenant_data_permission(p_tenant_id, ''roles:manage'')%','%has_tenant_data_permission(p_tenant_id, ''documents:manage_templates'')%']::text[]),
 ('public.can_dispatch_procurement_quote_email(uuid)','can_dispatch_procurement_quote_email retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:create'')%','%is_tenant_in_good_standing(p_tenant_id)%','%is_tenant_module_enabled(p_tenant_id, ''processos'')%','%is_platform_admin()%']::text[]),
 ('public.cancel_procurement_quote_request(uuid,uuid)','cancel_procurement_quote_request retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:create'')%','%is_tenant_in_good_standing(p_tenant_id)%','%is_tenant_module_enabled(p_tenant_id, ''processos'')%']::text[]),
 ('public.cancel_workflow_instance(uuid,uuid,text)','cancel_workflow_instance retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:update'')%','%is_tenant_in_good_standing(p_tenant_id)%']::text[]),
 ('public.conclude_supplier_homologation(uuid,uuid,text,text)','conclude_supplier_homologation retains its documented authorization guard',ARRAY['%auth.uid()%','%has_supplier_permission(p_tenant_id, ''suppliers:homologate'')%','%has_supplier_permission(p_tenant_id, ''suppliers:update'')%']::text[]),
 ('public.create_platform_invoice(uuid,text,numeric,date,text,text)','create_platform_invoice retains its documented authorization guard',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.create_procurement_quote_request(uuid,uuid,uuid,text,date,text)','create_procurement_quote_request retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:create'')%','%is_tenant_in_good_standing(p_tenant_id)%','%is_tenant_module_enabled(p_tenant_id, ''processos'')%']::text[]),
 ('public.create_supplier_task(uuid,uuid,text,text,text,text,date,uuid,text,uuid)','create_supplier_task retains its documented authorization guard',ARRAY['%auth.uid()%','%has_supplier_permission(p_tenant_id, ''suppliers:update'')%']::text[]),
 ('public.create_tenant_with_admin(text,text,uuid)','create_tenant_with_admin retains its documented authorization guard',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.delete_custom_tenant_role(uuid,uuid)','delete_custom_tenant_role retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_permission(p_tenant_id, ''roles:manage'')%','%is_tenant_in_good_standing(p_tenant_id)%']::text[]),
 ('public.delete_document_template(uuid,uuid)','delete_document_template retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:manage_templates'')%','%is_tenant_in_good_standing(p_tenant_id)%','%is_tenant_module_enabled(p_tenant_id, ''modelos'')%']::text[]),
 ('public.escalate_workflow_instance(uuid,uuid,uuid,text)','escalate_workflow_instance retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:update'')%','%is_tenant_in_good_standing(p_tenant_id)%']::text[]),
 ('public.generate_monthly_platform_invoices(text)','generate_monthly_platform_invoices retains its documented authorization guard',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.generate_supplier_portal_token(uuid,uuid,uuid,integer)','generate_supplier_portal_token retains its documented authorization guard',ARRAY['%auth.uid()%','%has_supplier_permission(p_tenant_id, ''suppliers:update'')%']::text[]),
 ('public.get_platform_security_signals()','get_platform_security_signals retains its documented authorization guard',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.get_platform_tenant_usage_ranking()','get_platform_tenant_usage_ranking retains its documented authorization guard',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.get_procurement_quote_portal_data(text)','get_procurement_quote_portal_data retains its documented authorization guard',ARRAY['%r.token = p_token%','%v_rec.expires_at < now()%','%is_tenant_in_good_standing(v_rec.tenant_id)%','%is_tenant_module_enabled(v_rec.tenant_id, ''processos'')%']::text[]),
 ('public.get_supplier_pending_tasks_summary(uuid)','get_supplier_pending_tasks_summary retains its documented authorization guard',ARRAY['%has_supplier_permission(p_tenant_id, ''suppliers:view'')%']::text[]),
 ('public.get_supplier_portal_data(text)','get_supplier_portal_data retains its documented authorization guard',ARRAY['%spt.token = v_token%','%v_rec.is_revoked%','%v_rec.expires_at < now()%','%is_tenant_in_good_standing(v_rec.tenant_id)%','%is_tenant_module_enabled(v_rec.tenant_id, ''fornecedores'')%']::text[]),
 ('public.get_tenant_optional_integrations(uuid)','get_tenant_optional_integrations retains its documented authorization guard',ARRAY['%has_tenant_data_permission(p_tenant_id, ''documents:view'')%','%is_tenant_in_good_standing(p_tenant_id)%','%is_platform_admin()%']::text[]),
 ('public.list_platform_commercial_alert_candidates(date)','list_platform_commercial_alert_candidates retains its documented authorization guard',ARRAY['%auth.role() IS DISTINCT FROM ''service_role''%','%is_platform_admin()%']::text[]),
 ('public.list_platform_tenant_ai_limits()','list_platform_tenant_ai_limits retains its documented authorization guard',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.list_supplier_pending_tasks(uuid,uuid,text,text,text,integer,integer)','list_supplier_pending_tasks retains its documented authorization guard',ARRAY['%has_supplier_permission(p_tenant_id, ''suppliers:view'')%']::text[]),
 ('public.manage_annual_demand(uuid,uuid,text,jsonb)','manage_annual_demand retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:view'')%','%is_tenant_in_good_standing(p_tenant_id)%','%has_tenant_data_permission(p_tenant_id, ''documents:approve'')%','%has_tenant_data_permission(p_tenant_id, ''documents:create'')%','%is_tenant_module_enabled(p_tenant_id, ''pca'')%']::text[]),
 ('public.mark_procurement_quote_request_imported(uuid,uuid)','mark_procurement_quote_request_imported retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:create'')%','%is_tenant_in_good_standing(p_tenant_id)%','%is_tenant_module_enabled(p_tenant_id, ''processos'')%']::text[]),
 ('public.record_supplier_regularity_check(uuid,uuid,text,text,text,text,date,text,text,boolean)','record_supplier_regularity_check retains its documented authorization guard',ARRAY['%auth.uid()%','%has_supplier_permission(p_tenant_id, ''suppliers:verify'')%','%has_supplier_permission(p_tenant_id, ''suppliers:update'')%']::text[]),
 ('public.record_supply_order_consumption(uuid,uuid,text,text,jsonb)','record_supply_order_consumption retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:update'')%','%is_tenant_in_good_standing(p_tenant_id)%','%is_tenant_module_enabled(p_tenant_id, ''contratos'')%']::text[]),
 ('public.resolve_supplier_task(uuid,uuid,text,text)','resolve_supplier_task retains its documented authorization guard',ARRAY['%auth.uid()%','%has_supplier_permission(p_tenant_id, ''suppliers:update'')%']::text[]),
 ('public.save_platform_plan(text,text,text,numeric,integer,numeric,bigint,jsonb,boolean)','save_platform_plan retains its documented authorization guard',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.save_workflow_template_atomic(uuid,uuid,text,text,text,jsonb)','save_workflow_template_atomic retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:manage_templates'')%','%is_tenant_in_good_standing(p_tenant_id)%']::text[]),
 ('public.set_document_template_active(uuid,uuid,boolean)','set_document_template_active retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:manage_templates'')%','%is_tenant_in_good_standing(p_tenant_id)%','%is_tenant_module_enabled(p_tenant_id, ''modelos'')%']::text[]),
 ('public.cancel_contract_amendment_draft(uuid,uuid,text)','cancel_contract_amendment_draft requires amendments:update, standing and contract module',ARRAY['%auth.uid()%','%fn_amendment_update_permission(p_tenant_id)%','%is_tenant_in_good_standing(p_tenant_id)%','%is_tenant_module_enabled(p_tenant_id, ''contratos'')%']::text[]),
 ('public.formalize_contract_amendment(uuid,uuid,date,boolean,boolean)','formalize_contract_amendment requires amendments:update, standing and contract module',ARRAY['%auth.uid()%','%fn_amendment_update_permission(p_tenant_id)%','%is_tenant_in_good_standing(p_tenant_id)%','%is_tenant_module_enabled(p_tenant_id, ''contratos'')%']::text[]),
 ('public.set_document_template_governance(uuid,uuid,text,uuid)','set_document_template_governance retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:manage_templates'')%','%is_tenant_in_good_standing(p_tenant_id)%','%is_tenant_module_enabled(p_tenant_id, ''modelos'')%']::text[]),
 ('public.set_tenant_ai_limits(uuid,numeric,bigint)','set_tenant_ai_limits retains its documented authorization guard',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.set_workflow_instance_item_checked(uuid,uuid,uuid,boolean)','set_workflow_instance_item_checked retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:update'')%','%is_tenant_in_good_standing(p_tenant_id)%']::text[]),
 ('public.start_supplier_homologation(uuid,uuid,text,text,uuid,uuid)','start_supplier_homologation retains its documented authorization guard',ARRAY['%auth.uid()%','%has_supplier_permission(p_tenant_id, ''suppliers:homologate'')%','%has_supplier_permission(p_tenant_id, ''suppliers:create'')%','%has_supplier_permission(p_tenant_id, ''suppliers:update'')%']::text[]),
 ('public.start_workflow_instance(uuid,uuid,text,uuid,text,uuid,date)','start_workflow_instance retains its documented authorization guard',ARRAY['%auth.uid()%','%has_tenant_data_permission(p_tenant_id, ''documents:create'')%','%is_tenant_in_good_standing(p_tenant_id)%']::text[]),
 ('public.submit_procurement_quote_portal(text,jsonb)','submit_procurement_quote_portal retains its documented authorization guard',ARRAY['%r.token = p_token%','%v_rec.expires_at < now()%','%is_tenant_in_good_standing(v_rec.tenant_id)%','%is_tenant_module_enabled(v_rec.tenant_id, ''processos'')%']::text[]),
 ('public.submit_supplier_portal_document(text,uuid,text,text,text,text,text,date)','submit_supplier_portal_document retains its documented authorization guard',ARRAY['%spt.token = v_token%','%v_rec.is_revoked%','%v_rec.expires_at < now()%','%is_tenant_in_good_standing(v_rec.tenant_id)%','%is_tenant_module_enabled(v_rec.tenant_id, ''fornecedores'')%']::text[]),
 ('public.sync_overdue_platform_invoices(boolean)','sync_overdue_platform_invoices retains its documented authorization guard',ARRAY['%app_auth.is_platform_admin()%']::text[]),
 ('public.update_platform_invoice_status(uuid,text,text,text,text,boolean)','update_platform_invoice_status retains its documented authorization guard',ARRAY['%app_auth.is_platform_admin()%']::text[])
)
SELECT extensions.ok(
 COALESCE(pg_catalog.has_function_privilege('authenticated', pg_catalog.to_regprocedure(r.signature), 'EXECUTE'), false)
 AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure(r.signature) AND p.prosecdef)
 AND COALESCE((
   SELECT pg_catalog.bool_and(
     pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure(r.signature)::oid) ILIKE f.fragment
   )
   FROM pg_catalog.unnest(r.required_fragments) AS f(fragment)
 ),false),
 r.test_name
)
FROM reviewed r
ORDER BY r.signature;

SELECT extensions.ok(
 (SELECT p.prosecdef
    AND COALESCE(p.proconfig,ARRAY[]::text[]) @> ARRAY['search_path=""']
  FROM pg_catalog.pg_proc p
  WHERE p.oid='public.fn_guard_generated_document()'::regprocedure),
 'generated document write guard uses SECURITY DEFINER with an empty search_path'
);

SELECT extensions.ok(
 NOT pg_catalog.has_function_privilege('authenticated','public.fn_guard_generated_document()','EXECUTE')
 AND NOT pg_catalog.has_function_privilege('anon','public.fn_guard_generated_document()','EXECUTE'),
 'generated document write guard is not executable by authenticated or anon'
);

SELECT extensions.ok(
 NOT EXISTS (
  SELECT 1
  FROM pg_catalog.pg_proc p
  CROSS JOIN LATERAL pg_catalog.aclexplode(
    COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))
  ) AS acl
  WHERE p.oid='public.fn_guard_generated_document()'::regprocedure
    AND acl.grantee=0
    AND acl.privilege_type='EXECUTE'
 ),
 'generated document write guard has no EXECUTE grant inherited from PUBLIC'
);

SELECT extensions.ok(
 (SELECT p.prosecdef
    AND COALESCE(p.proconfig,ARRAY[]::text[]) @> ARRAY['search_path=""']
  FROM pg_catalog.pg_proc p
  WHERE p.oid='public.fn_require_generated_document_workflow_cancellation()'::regprocedure),
 'document cancellation trigger uses SECURITY DEFINER with an empty search_path'
);

SELECT extensions.ok(
 NOT pg_catalog.has_function_privilege('authenticated','public.fn_require_generated_document_workflow_cancellation()','EXECUTE')
 AND NOT pg_catalog.has_function_privilege('anon','public.fn_require_generated_document_workflow_cancellation()','EXECUTE')
 AND NOT pg_catalog.has_function_privilege('service_role','public.fn_require_generated_document_workflow_cancellation()','EXECUTE'),
 'document cancellation trigger is not executable by API or service roles'
);

SELECT extensions.ok(
 NOT EXISTS (
  SELECT 1
  FROM pg_catalog.pg_proc p
  CROSS JOIN LATERAL pg_catalog.aclexplode(
    COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))
  ) AS acl
  WHERE p.oid='public.fn_require_generated_document_workflow_cancellation()'::regprocedure
    AND acl.grantee=0
    AND acl.privilege_type='EXECUTE'
 ),
 'document cancellation trigger has no EXECUTE grant inherited from PUBLIC'
);

SELECT extensions.ok(
 (SELECT p.prosecdef
    AND COALESCE(p.proconfig,ARRAY[]::text[]) @> ARRAY['search_path=""']
  FROM pg_catalog.pg_proc p
  WHERE p.oid='public.finalize_generated_document_signature(uuid,uuid,uuid,text,text,bigint,text)'::regprocedure),
 'verified signature finalizer uses SECURITY DEFINER with an empty search_path'
);

SELECT extensions.ok(
 pg_catalog.has_function_privilege('service_role','public.finalize_generated_document_signature(uuid,uuid,uuid,text,text,bigint,text)','EXECUTE')
 AND NOT pg_catalog.has_function_privilege('authenticated','public.finalize_generated_document_signature(uuid,uuid,uuid,text,text,bigint,text)','EXECUTE')
 AND NOT pg_catalog.has_function_privilege('anon','public.finalize_generated_document_signature(uuid,uuid,uuid,text,text,bigint,text)','EXECUTE'),
 'verified signature finalizer is callable only by the trusted service role'
);

SELECT extensions.ok(
 pg_catalog.has_column_privilege('service_role','public.generated_document_workflows','status','SELECT')
 AND pg_catalog.has_column_privilege('service_role','public.generated_document_workflows','tenant_id','SELECT')
 AND pg_catalog.has_column_privilege('service_role','public.generated_document_workflows','document_id','SELECT')
 AND NOT pg_catalog.has_column_privilege('service_role','public.generated_document_workflows','decision_comment','SELECT')
 AND NOT pg_catalog.has_table_privilege('service_role','public.generated_document_workflows','UPDATE'),
 'signature service can read only the workflow status and keys, without direct workflow changes'
);

SELECT extensions.ok(
 pg_catalog.pg_get_functiondef('public.fn_guard_procurement_item_estimate()'::regprocedure) LIKE '%current_user=''postgres''%'
 AND pg_catalog.pg_get_functiondef('public.fn_guard_procurement_process_estimate()'::regprocedure) LIKE '%current_user=''postgres''%',
 'procurement estimate guards accept the internal GUC only from the trusted function owner'
);

-- Token links are deliberately callable before login, but no other privileged
-- function should be exposed anonymously. The portal token guard tests above
-- complement the behavioral invalid-token tests in the portal suites.
SELECT extensions.ok(
 (SELECT pg_catalog.bool_and(pg_catalog.has_function_privilege('anon', oid, 'EXECUTE'))
  FROM pg_catalog.unnest(ARRAY[
      'public.get_supplier_portal_data(text)'::regprocedure,
      'public.submit_supplier_portal_document(text,uuid,text,text,text,text,text,date)'::regprocedure,
      'public.get_procurement_quote_portal_data(text)'::regprocedure,
      'public.submit_procurement_quote_portal(text,jsonb)'::regprocedure
  ]) AS portal(oid)),
 'all four token portals retain explicit anonymous execution'
);

SELECT extensions.ok(
 NOT pg_catalog.has_function_privilege('anon','public.fn_audit_contract_inspection_record()','EXECUTE')
 AND NOT pg_catalog.has_function_privilege('authenticated','public.fn_audit_contract_inspection_record()','EXECUTE'),
 'contract inspection audit trigger is not directly executable by client roles'
);

SELECT * FROM extensions.finish();
ROLLBACK;
