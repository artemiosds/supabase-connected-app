BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT extensions.plan(8);

SELECT extensions.ok(
  pg_catalog.to_regclass('public.contract_expiry_alert_acknowledgements') IS NOT NULL,
  'ack history table exists'
);
SELECT extensions.ok(
  (SELECT relrowsecurity AND relforcerowsecurity
   FROM pg_catalog.pg_class
   WHERE oid = 'public.contract_expiry_alert_acknowledgements'::regclass),
  'ack history forces RLS'
);
SELECT extensions.ok(
  NOT has_table_privilege('anon','public.contract_expiry_alert_acknowledgements','SELECT')
  AND NOT has_table_privilege('authenticated','public.contract_expiry_alert_acknowledgements','INSERT')
  AND NOT has_table_privilege('authenticated','public.contract_expiry_alert_acknowledgements','UPDATE')
  AND NOT has_table_privilege('authenticated','public.contract_expiry_alert_acknowledgements','DELETE'),
  'authenticated cannot write ack history directly'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'expiry_notification_deliveries'
      AND column_name IN ('recipient_role','read_at','action_at','action_by')
    GROUP BY table_name HAVING count(*) = 4
  ),
  'delivery carries recipient role and read/action state'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.expiry_notification_deliveries'::regclass
      AND conname = 'expiry_notification_deliveries_alert_level_check'
      AND pg_catalog.pg_get_constraintdef(oid) LIKE '%180%'
  ),
  'alert level check includes the 180-day milestone'
);
SELECT extensions.ok(
  pg_catalog.to_regprocedure(
    'public.register_contract_expiry_alert_ack(uuid,uuid,text,text,date)'
  ) IS NOT NULL,
  'ack RPC exists'
);
SELECT extensions.ok(
  NOT has_function_privilege(
    'anon','public.register_contract_expiry_alert_ack(uuid,uuid,text,text,date)','EXECUTE')
  AND has_function_privilege(
    'authenticated','public.register_contract_expiry_alert_ack(uuid,uuid,text,text,date)','EXECUTE'),
  'only authenticated can register an ack'
);
SELECT extensions.ok(
  (SELECT p.prosecdef AND COALESCE(array_to_string(p.proconfig,','),'') ILIKE '%search_path=%'
   FROM pg_catalog.pg_proc p
   WHERE p.oid = 'public.register_contract_expiry_alert_ack(uuid,uuid,text,text,date)'::regprocedure),
  'ack RPC is security definer with fixed search_path'
);

SELECT * FROM extensions.finish();
ROLLBACK;
