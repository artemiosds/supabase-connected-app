BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT extensions.plan(10);

-- 1. supplier_homologations RLS
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    WHERE c.oid = 'public.supplier_homologations'::regclass
      AND c.relrowsecurity
  ),
  'supplier_homologations enables row-level security'
);

SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    WHERE c.oid = 'public.supplier_homologations'::regclass
      AND c.relforcerowsecurity
  ),
  'supplier_homologations forces row-level security'
);

-- 2. checklist items RLS
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    WHERE c.oid = 'public.supplier_homologation_checklist_items'::regclass
      AND c.relrowsecurity
      AND c.relforcerowsecurity
  ),
  'supplier_homologation_checklist_items forces row-level security'
);

-- 3. events RLS
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    WHERE c.oid = 'public.supplier_homologation_events'::regclass
      AND c.relrowsecurity
      AND c.relforcerowsecurity
  ),
  'supplier_homologation_events forces row-level security'
);

-- 4. No physical delete on homologation tables for authenticated
SELECT extensions.ok(
  NOT pg_catalog.has_table_privilege('authenticated', 'public.supplier_homologations', 'DELETE'),
  'authenticated users cannot physically delete supplier_homologations'
);

SELECT extensions.ok(
  NOT pg_catalog.has_table_privilege('authenticated', 'public.supplier_homologation_events', 'DELETE'),
  'authenticated users cannot physically delete supplier_homologation_events'
);

-- 5. RPC functions exist with security definer and empty search_path
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc
    WHERE proname = 'start_supplier_homologation'
      AND prosecdef
      AND proconfig @> ARRAY['search_path=""']
  ),
  'start_supplier_homologation is security definer with empty search path'
);

SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc
    WHERE proname = 'conclude_supplier_homologation'
      AND prosecdef
      AND proconfig @> ARRAY['search_path=""']
  ),
  'conclude_supplier_homologation is security definer with empty search path'
);

-- 6. Provision the real roles via the existing Master RPC in the disposable DB.
-- Do not seed role_permissions manually: doing so would hide provisioning regressions.
INSERT INTO auth.users
  (id,aud,role,email,email_confirmed_at,encrypted_password,raw_app_meta_data,raw_user_meta_data)
VALUES
  ('b1200000-0000-4000-8000-000000000001','authenticated','authenticated',
   'phase12-master@example.invalid',now(),'','{}','{"full_name":"Phase 12 Master"}'),
  ('b1200000-0000-4000-8000-000000000002','authenticated','authenticated',
   'phase12-admin@example.invalid',now(),'','{}','{"full_name":"Phase 12 Admin"}');
INSERT INTO public.profiles (id,full_name)
VALUES
  ('b1200000-0000-4000-8000-000000000001','Phase 12 Master'),
  ('b1200000-0000-4000-8000-000000000002','Phase 12 Admin')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.platform_admins (user_id,is_active)
VALUES ('b1200000-0000-4000-8000-000000000001',true);

DO $provision$
DECLARE
  result jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub','b1200000-0000-4000-8000-000000000001',true);
  PERFORM set_config('request.jwt.claims',
    '{"sub":"b1200000-0000-4000-8000-000000000001","role":"authenticated"}',true);
  result := public.create_tenant_with_admin(
    'Phase 12 Supplier Fixture','phase12-supplier-fixture',
    'b1200000-0000-4000-8000-000000000002'
  );
  IF result->>'success' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Fixture provisioning failed';
  END IF;
END;
$provision$;

-- Check both roles on the same newly provisioned organization.
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM public.tenant_roles tr
    JOIN public.tenant_role_permissions trp ON trp.role_id = tr.id
    JOIN public.permissions p ON p.id = trp.permission_id
    WHERE tr.tenant_id = (SELECT id FROM public.tenants WHERE slug = 'phase12-supplier-fixture')
      AND tr.is_system AND tr.slug = 'manager' AND p.code = 'suppliers:update'
  ) AND EXISTS (
    SELECT 1 FROM public.tenant_roles tr
    JOIN public.tenant_role_permissions trp ON trp.role_id = tr.id
    JOIN public.permissions p ON p.id = trp.permission_id
    WHERE tr.tenant_id = (SELECT id FROM public.tenants WHERE slug = 'phase12-supplier-fixture')
      AND tr.is_system AND tr.slug = 'operator' AND p.code = 'suppliers:update'
  ),
  'manager and operator both have suppliers:update permission'
);

SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM public.tenant_roles tr
    JOIN public.tenant_role_permissions trp ON trp.role_id = tr.id
    JOIN public.permissions p ON p.id = trp.permission_id
    WHERE tr.tenant_id = (SELECT id FROM public.tenants WHERE slug = 'phase12-supplier-fixture')
      AND tr.is_system AND tr.slug = 'manager' AND p.code = 'suppliers:deactivate'
  ) AND EXISTS (
    SELECT 1 FROM public.tenant_roles tr
    JOIN public.tenant_role_permissions trp ON trp.role_id = tr.id
    JOIN public.permissions p ON p.id = trp.permission_id
    WHERE tr.tenant_id = (SELECT id FROM public.tenants WHERE slug = 'phase12-supplier-fixture')
      AND tr.is_system AND tr.slug = 'operator' AND p.code = 'suppliers:deactivate'
  ),
  'manager and operator both have suppliers:deactivate permission'
);

SELECT * FROM extensions.finish();
ROLLBACK;
