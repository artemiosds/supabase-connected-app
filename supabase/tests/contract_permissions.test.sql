BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT extensions.plan(10);

SELECT extensions.ok(
  (SELECT count(*) FROM public.permissions
   WHERE code IN (
     'contracts:view', 'contracts:create', 'contracts:update', 'contracts:delete',
     'amendments:create', 'amendments:update', 'commitments:create',
     'documents:generate', 'documents:update', 'reports:export'
   )) = 10,
  'catalog carries the 10 contract action permissions'
);

SELECT extensions.ok(
  NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('contracts', 'contract_amendments', 'contract_commitments')
      AND (COALESCE(qual, '') || COALESCE(with_check, '')) LIKE '%documents:%'
  ),
  'contract/amendment/commitment policies no longer use generic documents permissions'
);

SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'contracts'
      AND policyname = 'p_contracts_delete' AND cmd = 'DELETE'
      AND qual LIKE '%contracts:delete%'
  ),
  'contract delete requires contracts:delete'
);

SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'contract_amendments'
      AND policyname = 'p_amend_insert' AND with_check LIKE '%amendments:create%'
  ) AND EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'generated_documents'
      AND policyname = 'p_generated_documents_insert'
      AND with_check LIKE '%documents:generate%'
  ),
  'amendment insert and document generation require their specific permissions'
);

SELECT extensions.ok(
  pg_catalog.pg_get_functiondef(
    'public.register_contract_commitment(uuid,uuid,text,numeric,date,text)'::regprocedure
  ) LIKE '%commitments:create%'
  AND pg_catalog.pg_get_functiondef(
    'public.cancel_contract_commitment(uuid,uuid,text)'::regprocedure
  ) LIKE '%commitments:create%',
  'commitment RPCs require commitments:create'
);

SELECT extensions.ok(
  pg_catalog.pg_get_functiondef(
    'public.generate_document_from_process(uuid,uuid,jsonb)'::regprocedure
  ) LIKE '%documents:generate%',
  'document generation RPC requires documents:generate'
);

SELECT extensions.ok(
  pg_catalog.to_regprocedure('public.get_contract_capabilities(uuid)') IS NOT NULL
  AND NOT has_function_privilege(
    'anon', 'public.get_contract_capabilities(uuid)', 'EXECUTE')
  AND has_function_privilege(
    'authenticated', 'public.get_contract_capabilities(uuid)', 'EXECUTE'),
  'contract capabilities RPC exists for authenticated only'
);

SELECT extensions.ok(
  (SELECT p.prosecdef AND COALESCE(array_to_string(p.proconfig, ','), '') ILIKE '%search_path=%'
   FROM pg_catalog.pg_proc p
   WHERE p.oid = 'public.get_contract_capabilities(uuid)'::regprocedure),
  'contract capabilities RPC is security definer with fixed search_path'
);

SELECT extensions.ok(
  pg_catalog.pg_get_functiondef(
    'public.apply_tenant_onboarding_defaults(uuid)'::regprocedure
  ) LIKE '%operador-contratos%'
  AND pg_catalog.pg_get_functiondef(
    'public.create_tenant_with_admin(text,text,uuid)'::regprocedure
  ) LIKE '%contracts:view%',
  'provisioning seeds the Fase 2 matrix and the contract operator role'
);

SELECT extensions.ok(
  NOT EXISTS (
    SELECT 1
    FROM public.tenant_roles tr
    JOIN public.tenant_role_permissions rp ON rp.role_id = tr.id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE p.code = 'contracts:delete'
      AND NOT (tr.is_system AND tr.slug = 'admin')
  ),
  'only the system admin role holds contracts:delete after backfill'
);

SELECT * FROM extensions.finish();
ROLLBACK;
