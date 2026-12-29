-- Fase 6: governança de modelos (estado, dono, versão aprovada, minuta
-- congelada) reutilizando documents:manage_templates.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT extensions.plan(14);

SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'document_templates'
      AND column_name IN (
        'governance_status', 'governance_legacy', 'owner_user_id',
        'approved_version', 'approved_at', 'approved_by')
    GROUP BY table_name HAVING count(*) = 6
  ),
  'document_templates carries governance status, owner and approval'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'document_templates_governance_status_check'
      AND pg_catalog.pg_get_constraintdef(oid) ILIKE '%draft%approved%archived%'
  )
  AND EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'document_templates_owner_member_fk'
  ),
  'governance status is constrained and owner is a tenant member'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'document_template_versions'
      AND column_name IN ('owner_user_id', 'approved_at', 'approved_by')
    GROUP BY table_name HAVING count(*) = 3
  ),
  'template versions carry owner and approval of that version'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'generated_documents'
      AND column_name IN (
        'template_title_snapshot', 'template_legal_basis',
        'template_approved_at', 'template_approved_by',
        'template_owner_user_id')
    GROUP BY table_name HAVING count(*) = 5
  ),
  'generated documents freeze template title, legal basis, approval and owner'
);
SELECT extensions.ok(
  pg_catalog.to_regprocedure(
    'public.set_document_template_governance(uuid,uuid,text,uuid)'
  ) IS NOT NULL
  AND NOT has_function_privilege(
    'anon', 'public.set_document_template_governance(uuid,uuid,text,uuid)', 'EXECUTE')
  AND has_function_privilege(
    'authenticated', 'public.set_document_template_governance(uuid,uuid,text,uuid)', 'EXECUTE'),
  'governance RPC exists for authenticated only'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    WHERE p.oid = 'public.set_document_template_governance(uuid,uuid,text,uuid)'::regprocedure
      AND p.prosecdef
      AND pg_catalog.pg_get_functiondef(p.oid) ILIKE '%documents:manage_templates%'
      AND pg_catalog.pg_get_functiondef(p.oid) ILIKE '%is_tenant_module_enabled(p_tenant_id, ''modelos'')%'
      AND pg_catalog.pg_get_functiondef(p.oid) ILIKE '%legal_basis%'
      AND pg_catalog.pg_get_functiondef(p.oid) ILIKE '%owner_user_id%'
  ),
  'governance RPC requires manage_templates, modelos module, owner and legal basis'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'document_templates'
      AND policyname = 'p_document_templates_update'
      AND qual ILIKE '%documents:manage_templates%'
      AND with_check ILIKE '%documents:manage_templates%'
  )
  AND EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'document_templates'
      AND policyname = 'p_document_templates_insert'
      AND with_check ILIKE '%documents:manage_templates%'
  ),
  'template insert/update RLS still requires documents:manage_templates'
);
SELECT extensions.ok(
  NOT EXISTS (
    SELECT 1
    FROM public.tenant_roles r
    JOIN public.tenant_role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.is_system
      AND r.slug IN ('operator', 'manager', 'viewer')
      AND p.code = 'documents:manage_templates'
  ),
  'common operator/manager/viewer roles do not manage official templates by default'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgname = 'trg_generated_documents_template_governance'
      AND tgrelid = 'public.generated_documents'::regclass
      AND NOT tgisinternal
  )
  AND pg_catalog.pg_get_functiondef(
        'public.fn_guard_generated_document_template_governance()'::regprocedure)
      ILIKE '%approved_version%'
  AND pg_catalog.pg_get_functiondef(
        'public.fn_guard_generated_document_template_governance()'::regprocedure)
      ILIKE '%imutável%',
  'generated document guard enforces approved version and immutable reference'
);
SELECT extensions.ok(
  pg_catalog.pg_get_functiondef(
    'public.generate_document_from_process(uuid,uuid,jsonb)'::regprocedure)
    ILIKE '%document_template_versions%'
  AND pg_catalog.pg_get_functiondef(
    'public.generate_document_from_process(uuid,uuid,jsonb)'::regprocedure)
    ILIKE '%approved_version%'
  AND pg_catalog.pg_get_functiondef(
    'public.generate_document_from_process(uuid,uuid,jsonb)'::regprocedure)
    ILIKE '%documents:generate%',
  'process generation reads the approved version snapshot and keeps Fase 2 permission'
);
SELECT extensions.ok(
  pg_catalog.pg_get_functiondef('public.fn_guard_document_template()'::regprocedure)
    ILIKE '%governance_status := ''draft''%'
  AND pg_catalog.pg_get_functiondef('public.fn_guard_document_template()'::regprocedure)
    ILIKE '%primus.template_governance%',
  'new templates are born draft and governance only changes through the RPC'
);
SELECT extensions.ok(
  NOT EXISTS (
    SELECT 1 FROM public.document_templates
    WHERE governance_status = 'approved' AND approved_version IS NULL
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.document_templates
    WHERE approved_version IS NOT NULL AND approved_version > version
  ),
  'no approved template lacks an approved version within its history'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM public.permissions
    WHERE code = 'documents:manage_templates'
      AND description ILIKE '%aprovar%'
  ),
  'manage_templates permission describes approving templates'
);
SELECT extensions.ok(
  pg_catalog.pg_get_functiondef('public.fn_audit_document_module()'::regprocedure)
    ILIKE '%template_legal_basis%'
  AND pg_catalog.pg_get_functiondef('public.fn_audit_document_module()'::regprocedure)
    ILIKE '%template_approved_at%',
  'document audit records template legal basis and approval metadata'
);

SELECT * FROM extensions.finish();
ROLLBACK;
