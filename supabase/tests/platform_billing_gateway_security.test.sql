BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT extensions.plan(7);

SELECT extensions.ok(
  NOT has_function_privilege('anon', 'public.platform_billing_get_credentials()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.platform_billing_get_credentials()', 'EXECUTE'),
  'platform_billing_get_credentials is strictly restricted to service_role'
);

SELECT extensions.ok(
  NOT has_function_privilege('anon', 'public.platform_billing_set_payments_enabled(uuid, boolean)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.platform_billing_set_payments_enabled(uuid, boolean)', 'EXECUTE'),
  'platform_billing_set_payments_enabled is strictly restricted to service_role'
);

SELECT extensions.ok(
  NOT has_function_privilege('anon', 'public.platform_billing_attach_payment_link(uuid, uuid, text, text)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.platform_billing_attach_payment_link(uuid, uuid, text, text)', 'EXECUTE'),
  'platform_billing_attach_payment_link is strictly restricted to service_role'
);

SELECT extensions.ok(
  NOT has_function_privilege('anon', 'public.platform_billing_confirm_webhook_payment(text, uuid, text, text)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.platform_billing_confirm_webhook_payment(text, uuid, text, text)', 'EXECUTE'),
  'legacy unverified confirmation is not callable by client roles'
);

SELECT extensions.ok(
 NOT has_function_privilege('service_role','public.platform_billing_confirm_webhook_payment(text,uuid,text,text)','EXECUTE'),
 'legacy unverified payment API is retired');
SELECT extensions.ok(
 has_function_privilege('service_role','public.confirm_verified_platform_payment(uuid,text,text,text,bigint,text,boolean)','EXECUTE')
 AND NOT has_function_privilege('anon','public.confirm_verified_platform_payment(uuid,text,text,text,bigint,text,boolean)','EXECUTE')
 AND NOT has_function_privilege('authenticated','public.confirm_verified_platform_payment(uuid,text,text,text,bigint,text,boolean)','EXECUTE'),
 'verified payment API is service-only');
SELECT extensions.is(
 public.confirm_verified_platform_payment('f9190000-0000-4000-8000-000000000001','fake','stripe','sample',100,'BRL',false)->>'matched',
 'false','sandbox or unconfigured callback cannot settle a bill');

SELECT * FROM extensions.finish();
ROLLBACK;
