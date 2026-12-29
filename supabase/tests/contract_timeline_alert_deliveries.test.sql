BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT extensions.plan(6);

SELECT extensions.ok(
  pg_catalog.to_regprocedure(
    'public.list_contract_expiry_alert_deliveries(uuid,uuid)'
  ) IS NOT NULL,
  'contract timeline alert deliveries RPC exists'
);
SELECT extensions.ok(
  NOT has_function_privilege(
    'anon','public.list_contract_expiry_alert_deliveries(uuid,uuid)','EXECUTE')
  AND has_function_privilege(
    'authenticated','public.list_contract_expiry_alert_deliveries(uuid,uuid)','EXECUTE'),
  'only authenticated can list contract alert deliveries'
);
SELECT extensions.ok(
  (SELECT p.prosecdef AND COALESCE(array_to_string(p.proconfig,','),'') ILIKE '%search_path=%'
   FROM pg_catalog.pg_proc p
   WHERE p.oid = 'public.list_contract_expiry_alert_deliveries(uuid,uuid)'::regprocedure),
  'alert deliveries RPC is security definer with fixed search_path'
);
SELECT extensions.ok(
  NOT has_table_privilege('authenticated','public.expiry_notification_deliveries','SELECT')
  AND NOT has_table_privilege('authenticated','public.expiry_notification_deliveries','INSERT')
  AND NOT has_table_privilege('authenticated','public.expiry_notification_deliveries','UPDATE')
  AND NOT has_table_privilege('authenticated','public.expiry_notification_deliveries','DELETE'),
  'expiry outbox remains private to service_role'
);
SELECT extensions.ok(
  pg_catalog.pg_get_function_result(
    'public.list_contract_expiry_alert_deliveries(uuid,uuid)'::regprocedure
  ) LIKE '%recipient_role%'
  AND pg_catalog.pg_get_function_result(
    'public.list_contract_expiry_alert_deliveries(uuid,uuid)'::regprocedure
  ) NOT LIKE '%email%',
  'RPC returns recipient role without exposing e-mail addresses'
);
SELECT extensions.ok(
  (SELECT relrowsecurity AND relforcerowsecurity
   FROM pg_catalog.pg_class
   WHERE oid = 'public.expiry_notification_deliveries'::regclass),
  'expiry outbox still forces RLS'
);

SELECT * FROM extensions.finish();
ROLLBACK;
