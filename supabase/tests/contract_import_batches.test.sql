BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT extensions.plan(9);

SELECT extensions.ok(
  pg_catalog.to_regclass('public.contract_import_batches') IS NOT NULL
  AND pg_catalog.to_regclass('public.contract_import_mappings') IS NOT NULL,
  'import batch and mapping tables exist'
);
SELECT extensions.ok(
  (SELECT pg_catalog.bool_and(relrowsecurity AND relforcerowsecurity)
   FROM pg_catalog.pg_class
   WHERE oid IN (
     'public.contract_import_batches'::regclass,
     'public.contract_import_mappings'::regclass
   )),
  'import tables enable and force RLS'
);
SELECT extensions.ok(
  NOT has_table_privilege('anon', 'public.contract_import_batches', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.contract_import_batches', 'DELETE')
  AND has_table_privilege('authenticated', 'public.contract_import_batches', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.contract_import_mappings', 'DELETE'),
  'authenticated can write batches/mappings but never delete history'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'contract_import_batches'
      AND policyname = 'p_contract_import_batches_insert'
      AND with_check ILIKE '%contracts:create%'
      AND with_check ILIKE '%commitments:create%'
  ),
  'batch insert policy requires contracts:create or commitments:create'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'contract_import_mappings'
      AND policyname = 'p_contract_import_mappings_insert'
      AND with_check ILIKE '%contracts:create%'
      AND with_check ILIKE '%commitments:create%'
  ),
  'mapping insert policy requires contracts:create or commitments:create'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'contracts'
      AND column_name = 'origin' AND column_default ILIKE '%manual%'
  )
  AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'contract_commitments'
      AND column_name = 'import_batch_id'
  ),
  'contracts and commitments carry origin/import batch'
);
SELECT extensions.ok(
  pg_catalog.to_regprocedure(
    'public.register_contract_commitment(uuid,uuid,text,numeric,date,text,text,uuid)'
  ) IS NOT NULL
  AND pg_catalog.to_regprocedure(
    'public.register_contract_commitment(uuid,uuid,text,numeric,date,text)'
  ) IS NULL,
  'commitment RPC has a single signature with origin/batch defaults'
);
SELECT extensions.ok(
  NOT has_function_privilege(
    'anon',
    'public.register_contract_commitment(uuid,uuid,text,numeric,date,text,text,uuid)',
    'EXECUTE'
  )
  AND has_function_privilege(
    'authenticated',
    'public.register_contract_commitment(uuid,uuid,text,numeric,date,text,text,uuid)',
    'EXECUTE'
  ),
  'only authenticated can register commitments'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'ux_contract_import_mappings_tenant_name'
  ),
  'saved mapping is unique per tenant and origin name'
);

SELECT * FROM extensions.finish();
ROLLBACK;
