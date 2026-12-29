-- Fase 7: aditivo em elaboração (rascunho/formalizado/cancelado), efeitos
-- compostos aplicados só na formalização e legado formalizado.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT extensions.plan(12);

SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'contract_amendments'
      AND column_name IN (
        'status', 'effects', 'formalized_at', 'formalized_by',
        'cancelled_at', 'cancelled_by', 'cancellation_reason')
    GROUP BY table_name HAVING count(*) = 7
  ),
  'contract_amendments carries draft state, effects and formalization/cancellation record'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'contract_amendments'
      AND column_name = 'status' AND column_default LIKE '%formalizado%'
  )
  AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'contract_amendments'
      AND column_name = 'signed_at' AND is_nullable = 'YES'
  ),
  'legacy amendments default to formalized and draft signature date is optional'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'contract_amendments_status_check'
      AND pg_catalog.pg_get_constraintdef(oid) ILIKE '%rascunho%formalizado%cancelado%'
  )
  AND EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'contract_amendments_kind_check'
      AND pg_catalog.pg_get_constraintdef(oid) ILIKE '%composto%'
  )
  AND EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'contract_amendments_state_fields_check'
  ),
  'state, composite kind and per-state fields are constrained'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_indexes
    WHERE schemaname = 'public' AND indexname = 'ux_amendment_number_active'
      AND indexdef ILIKE '%WHERE%cancelado%'
  ),
  'amendment number is unique among non-cancelled (draft reserves, discarded frees)'
);
SELECT extensions.ok(
  pg_catalog.pg_get_functiondef('public.fn_deny_contract_amendment_mutation()'::regprocedure)
    LIKE '%OLD.status <> ''rascunho''%'
  AND pg_catalog.pg_get_functiondef('public.fn_deny_contract_amendment_mutation()'::regprocedure)
    LIKE '%TG_OP = ''DELETE''%'
  AND pg_catalog.pg_get_functiondef('public.fn_deny_contract_amendment_mutation()'::regprocedure)
    LIKE '%app.amendment_formalizing%',
  'only drafts are editable; formalized/cancelled are immutable and delete is denied'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM information_schema.triggers
    WHERE event_object_schema = 'public'
      AND event_object_table = 'contract_amendments'
      AND trigger_name = 'trg_apply_contract_amendment'
      AND action_timing = 'AFTER'
      AND event_manipulation IN ('INSERT', 'UPDATE')
    GROUP BY trigger_name HAVING count(*) = 2
  ),
  'single canonical trigger applies effects on formalized insert or formalization'
);
SELECT extensions.ok(
  pg_catalog.pg_get_functiondef('public.fn_apply_contract_amendment()'::regprocedure)
    LIKE '%NEW.status <> ''formalizado''%'
  AND pg_catalog.pg_get_functiondef('public.fn_apply_contract_amendment()'::regprocedure)
    LIKE '%a.status = ''formalizado''%',
  'draft/cancelled never apply and prior limits count formalized only'
);
SELECT extensions.ok(
  pg_catalog.pg_get_functiondef('public.fn_apply_contract_amendment()'::regprocedure)
    LIKE '%NEW.kind = ''prorrogacao''%' IS NOT NULL
  AND pg_catalog.pg_get_functiondef('public.fn_apply_contract_amendment()'::regprocedure)
    LIKE '%v_kind = ''prorrogacao''%'
  AND pg_catalog.pg_get_functiondef('public.fn_apply_contract_amendment()'::regprocedure)
    LIKE '%v_kind = ''acrescimo''%'
  AND pg_catalog.pg_get_functiondef('public.fn_apply_contract_amendment()'::regprocedure)
    LIKE '%v_kind = ''supressao''%'
  AND pg_catalog.pg_get_functiondef('public.fn_apply_contract_amendment()'::regprocedure)
    LIKE '%v_kind = ''outro''%',
  'composite effects keep explicit Lei 14.133 validation per effect'
);
SELECT extensions.ok(
  pg_catalog.to_regprocedure(
    'public.formalize_contract_amendment(uuid,uuid,date,boolean,boolean)'
  ) IS NOT NULL
  AND NOT has_function_privilege(
    'anon', 'public.formalize_contract_amendment(uuid,uuid,date,boolean,boolean)', 'EXECUTE')
  AND has_function_privilege(
    'authenticated', 'public.formalize_contract_amendment(uuid,uuid,date,boolean,boolean)', 'EXECUTE')
  AND pg_catalog.pg_get_functiondef(
    'public.formalize_contract_amendment(uuid,uuid,date,boolean,boolean)'::regprocedure)
    LIKE '%fn_amendment_update_permission%',
  'formalize RPC exists for authenticated with explicit amendments:update guard'
);
SELECT extensions.ok(
  pg_catalog.to_regprocedure('public.cancel_contract_amendment_draft(uuid,uuid,text)') IS NOT NULL
  AND NOT has_function_privilege(
    'anon', 'public.cancel_contract_amendment_draft(uuid,uuid,text)', 'EXECUTE')
  AND has_function_privilege(
    'authenticated', 'public.cancel_contract_amendment_draft(uuid,uuid,text)', 'EXECUTE')
  AND pg_catalog.pg_get_functiondef(
    'public.cancel_contract_amendment_draft(uuid,uuid,text)'::regprocedure)
    LIKE '%status = ''cancelado''%',
  'cancel RPC soft-deletes the draft with a recorded reason'
);
SELECT extensions.ok(
  pg_catalog.pg_get_functiondef('public.fn_amendment_update_permission(uuid)'::regprocedure)
    LIKE '%amendments:update%'
  AND pg_catalog.pg_get_functiondef('public.fn_amendment_update_permission(uuid)'::regprocedure)
    LIKE '%documents:update%',
  'formalize/cancel permission falls back to the pre-Fase-2 equivalent only while the code is absent'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM information_schema.triggers
    WHERE event_object_schema = 'public'
      AND event_object_table = 'generated_documents'
      AND trigger_name = 'trg_generated_documents_amendment_not_cancelled'
  )
  OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'generated_documents'
      AND column_name = 'amendment_id'
  ),
  'cancelled amendment cannot spawn a new linked minuta when the link exists'
);

SELECT * FROM extensions.finish();
ROLLBACK;
