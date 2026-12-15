-- Activation and feature-permission smoke test with a synthetic provider.
-- Every change, audit row and claim is rolled back; no model API is invoked.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT extensions.plan(1);

-- Isolated identities, membership and tenant; everything is rolled back.
-- Never use existing users, tenants or provider credentials for this test.
INSERT INTO auth.users (id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data)
VALUES
  ('a1000000-0000-4000-8000-000000000001','authenticated','authenticated','ai-admin-fixture@example.invalid','','{}','{"full_name":"AI test admin"}'),
  ('a1000000-0000-4000-8000-000000000002','authenticated','authenticated','ai-member-fixture@example.invalid','','{}','{"full_name":"AI test member"}');
INSERT INTO public.profiles (id,full_name)
VALUES ('a1000000-0000-4000-8000-000000000001','AI test admin'),('a1000000-0000-4000-8000-000000000002','AI test member')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.platform_admins (user_id,is_active)
VALUES ('a1000000-0000-4000-8000-000000000001',true);
INSERT INTO public.tenants (id,name,slug,created_by,status,commercial_status,enabled_modules)
VALUES ('a1000000-0000-4000-8000-000000000003','Secretaria AI Fixture','secretaria-ai-fixture','a1000000-0000-4000-8000-000000000001','active','active','{"processos":true,"documentos":true,"fornecedores":true,"contratos":true}');
INSERT INTO public.tenant_memberships (tenant_id,user_id,status)
VALUES ('a1000000-0000-4000-8000-000000000003','a1000000-0000-4000-8000-000000000002','active');

DO $activation$
DECLARE
  v_admin uuid;
  v_tenant uuid;
  v_member uuid;
  v_provider uuid;
  v_flags jsonb;
  v_name text;
  v_claimed boolean;
  v_ready boolean;
BEGIN
  v_admin := 'a1000000-0000-4000-8000-000000000001';
  v_tenant := 'a1000000-0000-4000-8000-000000000003';
  v_member := 'a1000000-0000-4000-8000-000000000002';

  -- Simulate only the validated provider state; no external request is made.
  v_provider := (public.platform_ai_save_provider(
    v_admin, NULL, 'Activation fixture', 'openai',
    'activation-test-model', NULL, NULL,
    'synthetic-activation-fixture-credential-123456', 0, 0, 100
  )->>'provider_id')::uuid;
  PERFORM public.platform_ai_update_provider_test_status(v_admin, v_provider, 'connected');
  PERFORM public.platform_ai_set_tenant_providers(v_admin, v_tenant, ARRAY[v_provider]);

  v_flags := '{
    "assistant": true,
    "documents": true,
    "price_research": true,
    "supplier_documents": true,
    "contract_monitoring": true,
    "delivery_receiving": true,
    "tasks": true,
    "email_alerts": true
  }'::jsonb;

  -- Capabilities must be configurable while the global AI switch is off.
  PERFORM public.platform_ai_set_tenant_settings(v_admin, v_tenant, false, v_flags);
  IF NOT EXISTS(
    SELECT 1 FROM public.tenant_ai_settings
    WHERE tenant_id = v_tenant
      AND enabled = false
      AND features @> v_flags
  ) THEN RAISE EXCEPTION 'Offline feature configuration did not persist.'; END IF;

  PERFORM public.platform_ai_set_primary_provider(v_admin, v_provider);
  PERFORM public.platform_ai_set_global_enabled(v_admin, true);
  PERFORM public.platform_ai_set_tenant_settings(v_admin, v_tenant, true, v_flags);

  SELECT c.enabled AND c.status = 'connected'
    AND s.enabled AND s.features @> v_flags
    AND EXISTS(
      SELECT 1
      FROM public.platform_ai_tenant_provider_access a
      JOIN public.platform_ai_providers p ON p.id = a.provider_id
      WHERE a.tenant_id = v_tenant
        AND a.is_allowed = true
        AND p.is_enabled = true
        AND p.status = 'connected'
    )
  INTO v_ready
  FROM public.platform_ai_configuration c
  JOIN public.tenant_ai_settings s ON s.tenant_id = v_tenant
  WHERE c.id = 1;

  IF v_ready IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Tenant activation preconditions were not satisfied.';
  END IF;

  FOREACH v_name IN ARRAY ARRAY[
    'assistant','documents','price_research','supplier_documents',
    'contract_monitoring','delivery_receiving','tasks','email_alerts'
  ] LOOP
    SELECT public.platform_ai_claim_usage(v_tenant, v_member, v_name) INTO v_claimed;
    IF v_claimed IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Feature % could not claim its permitted usage.', v_name;
    END IF;
  END LOOP;
END;
$activation$;

SELECT extensions.pass('AI behavioral assertions completed without an exception');
SELECT * FROM extensions.finish();
ROLLBACK;
