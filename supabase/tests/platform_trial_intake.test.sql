BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT extensions.plan(17);

SELECT extensions.ok(
  (SELECT relrowsecurity AND relforcerowsecurity FROM pg_catalog.pg_class WHERE oid='public.platform_trial_requests'::regclass),
  'trial requests have forced RLS');
SELECT extensions.ok(
  NOT has_table_privilege('anon','public.platform_trial_requests','SELECT')
  AND NOT has_table_privilege('authenticated','public.platform_trial_requests','INSERT')
  AND NOT has_table_privilege('authenticated','public.platform_trial_requests','UPDATE')
  AND NOT has_table_privilege('authenticated','public.platform_trial_requests','DELETE'),
  'no client direct writes or anonymous reads');
SELECT extensions.ok(
  has_function_privilege('anon','public.list_public_commercial_plans()','EXECUTE')
  AND NOT has_function_privilege('anon','public.submit_platform_trial_request(text,text)','EXECUTE')
  AND NOT has_function_privilege('anon','public.review_platform_trial_request(uuid,boolean)','EXECUTE'),
  'anonymous access is limited to the public plan projection');

-- Foreign keys used for plan and reviewer relations must retain usable indexes.
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_index i
    WHERE i.indexrelid = pg_catalog.to_regclass('public.idx_platform_trial_requests_plan_id')
      AND i.indrelid = 'public.platform_trial_requests'::regclass
      AND i.indisvalid AND i.indisready
      AND pg_catalog.pg_get_indexdef(i.indexrelid, 1, true) = 'plan_id'
  ),
  'trial plan foreign key has a valid leading-column index');
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_index i
    WHERE i.indexrelid = pg_catalog.to_regclass('public.idx_platform_trial_requests_reviewed_by')
      AND i.indrelid = 'public.platform_trial_requests'::regclass
      AND i.indisvalid AND i.indisready
      AND pg_catalog.pg_get_indexdef(i.indexrelid, 1, true) = 'reviewed_by'
  ),
  'trial reviewer foreign key has a valid leading-column index');

INSERT INTO auth.users(id,email,email_confirmed_at)
VALUES
 ('f9190000-0000-4000-8000-000000000001','trial-a@example.invalid',now()),
 ('f9190000-0000-4000-8000-000000000002','trial-b@example.invalid',now()),
 ('f9190000-0000-4000-8000-000000000003','trial-master@example.invalid',now()),
 ('f9190000-0000-4000-8000-000000000004','trial-unconfirmed@example.invalid',null);
INSERT INTO public.profiles(id,full_name)
SELECT id,'Trial synthetic account' FROM auth.users WHERE id::text LIKE 'f9190000-%'
ON CONFLICT(id) DO NOTHING;
INSERT INTO public.platform_admins(user_id,is_active) VALUES ('f9190000-0000-4000-8000-000000000003',true);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','f9190000-0000-4000-8000-000000000004',true);
SELECT set_config('request.jwt.claims','{"sub":"f9190000-0000-4000-8000-000000000004","role":"authenticated"}',true);
SELECT extensions.throws_ok($$SELECT public.submit_platform_trial_request('Organização teste','basico')$$,'42501',NULL,'unconfirmed applicant denied');

SELECT set_config('request.jwt.claim.sub','f9190000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"f9190000-0000-4000-8000-000000000001","role":"authenticated"}',true);
SELECT extensions.lives_ok($$SELECT public.submit_platform_trial_request('Organização teste A','basico')$$,'confirmed applicant can request');
SELECT extensions.is(public.submit_platform_trial_request('Outro nome','profissional'), (SELECT id FROM public.platform_trial_requests WHERE requester_id=auth.uid()), 'retry returns existing request');
SELECT extensions.is((SELECT count(*)::int FROM public.platform_trial_requests),1,'one own request visible');
SELECT extensions.throws_ok($$SELECT public.review_platform_trial_request((SELECT id FROM public.platform_trial_requests LIMIT 1),true)$$,'42501',NULL,'applicant cannot approve');

SELECT set_config('request.jwt.claim.sub','f9190000-0000-4000-8000-000000000002',true);
SELECT set_config('request.jwt.claims','{"sub":"f9190000-0000-4000-8000-000000000002","role":"authenticated"}',true);
SELECT extensions.is((SELECT count(*)::int FROM public.platform_trial_requests),0,'other account cannot see request');

SELECT set_config('request.jwt.claim.sub','f9190000-0000-4000-8000-000000000003',true);
SELECT set_config('request.jwt.claims','{"sub":"f9190000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}',true);
SELECT extensions.is((SELECT count(*)::int FROM public.platform_trial_requests),1,'Master sees queue');
SELECT extensions.lives_ok($$SELECT public.review_platform_trial_request((SELECT id FROM public.platform_trial_requests LIMIT 1),true)$$,'Master approves and provisions');
SELECT extensions.is((SELECT status FROM public.platform_trial_requests LIMIT 1),'approved','request approved');
SELECT extensions.is((SELECT t.trial_ends_at-t.trial_starts_at FROM public.tenants t JOIN public.platform_trial_requests r ON r.tenant_id=t.id LIMIT 1),interval '15 days','trial is exactly fifteen days');
SELECT extensions.is((SELECT t.commercial_status FROM public.tenants t JOIN public.platform_trial_requests r ON r.tenant_id=t.id LIMIT 1),'trial','organization remains in demonstration');
SELECT extensions.is(public.review_platform_trial_request((SELECT id FROM public.platform_trial_requests LIMIT 1),true),(SELECT tenant_id FROM public.platform_trial_requests LIMIT 1),'approval retry returns same tenant');

SELECT * FROM extensions.finish();
ROLLBACK;
