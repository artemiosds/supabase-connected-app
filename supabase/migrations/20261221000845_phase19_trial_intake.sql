-- Public catalogue and controlled 15-day trial intake. No production data backfill.
CREATE TABLE public.platform_trial_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE RESTRICT,
  organization_name text NOT NULL CHECK (length(btrim(organization_name)) BETWEEN 3 AND 160),
  contact_email text NOT NULL,
  plan_id text NOT NULL REFERENCES public.platform_plans(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  tenant_id uuid UNIQUE REFERENCES public.tenants(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  CHECK ((status = 'approved') = (tenant_id IS NOT NULL)),
  CHECK ((status = 'pending') = (reviewed_at IS NULL AND reviewed_by IS NULL))
);

CREATE INDEX idx_platform_trial_requests_queue ON public.platform_trial_requests(status, created_at, id);
ALTER TABLE public.platform_trial_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_trial_requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_trial_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.platform_trial_requests TO authenticated;
CREATE POLICY trial_requests_owner_or_master ON public.platform_trial_requests
  FOR SELECT TO authenticated
  USING (requester_id = (SELECT auth.uid()) OR (SELECT app_auth.is_platform_admin()));

-- Only fields deliberately published by the commercial catalogue.
CREATE FUNCTION public.list_public_commercial_plans()
RETURNS TABLE (id text, name text, description text, monthly_fee numeric, max_users integer, modules jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT p.id, p.name, p.description, p.default_monthly_fee, p.default_max_users, p.default_modules
  FROM public.platform_plans p WHERE p.is_active ORDER BY p.sort_order, p.id;
$$;
REVOKE ALL ON FUNCTION public.list_public_commercial_plans() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_public_commercial_plans() TO anon, authenticated;

CREATE FUNCTION public.submit_platform_trial_request(p_organization_name text, p_plan_id text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_email text;
  v_existing uuid;
  v_id uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sessão autenticada obrigatória.' USING ERRCODE = '42501';
  END IF;

  -- Serializes retries and concurrent submissions for this account.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor::text, 19));
  SELECT id INTO v_existing FROM public.platform_trial_requests WHERE requester_id = v_actor;
  IF v_existing IS NOT NULL THEN RETURN v_existing; END IF;

  SELECT u.email INTO v_email
  FROM auth.users u JOIN public.profiles p ON p.id = u.id
  WHERE u.id = v_actor AND u.email_confirmed_at IS NOT NULL AND NOT COALESCE(u.is_anonymous, false);
  IF v_email IS NULL OR EXISTS (SELECT 1 FROM public.tenant_memberships WHERE user_id = v_actor)
     OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = v_actor)
     OR EXISTS (SELECT 1 FROM public.platform_staff WHERE user_id = v_actor)
     OR EXISTS (SELECT 1 FROM public.platform_support_agents WHERE user_id = v_actor) THEN
    RAISE EXCEPTION 'A demonstração exige conta confirmada sem vínculo institucional ou interno.' USING ERRCODE = '42501';
  END IF;
  IF p_organization_name IS NULL OR length(btrim(p_organization_name)) NOT BETWEEN 3 AND 160 THEN
    RAISE EXCEPTION 'Informe o nome da organização (3 a 160 caracteres).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.platform_plans WHERE id = p_plan_id AND is_active) THEN
    RAISE EXCEPTION 'Plano indisponível.';
  END IF;

  INSERT INTO public.platform_trial_requests(requester_id, organization_name, contact_email, plan_id)
  VALUES (v_actor, btrim(p_organization_name), v_email, p_plan_id)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_platform_trial_request(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_platform_trial_request(text, text) TO authenticated;

CREATE FUNCTION public.review_platform_trial_request(p_request_id uuid, p_approve boolean)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_request public.platform_trial_requests;
  v_plan public.platform_plans;
  v_created jsonb;
  v_tenant_id uuid;
  v_start timestamptz := pg_catalog.now();
BEGIN
  IF v_actor IS NULL OR NOT app_auth.is_platform_admin() THEN
    RAISE EXCEPTION 'Somente o Administrador Master pode analisar solicitações.' USING ERRCODE = '42501';
  END IF;
  IF p_approve IS NULL THEN RAISE EXCEPTION 'Decisão obrigatória.'; END IF;

  SELECT * INTO v_request FROM public.platform_trial_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Solicitação não encontrada.'; END IF;
  IF v_request.status = 'approved' THEN RETURN v_request.tenant_id; END IF;
  IF v_request.status <> 'pending' THEN RETURN NULL; END IF;

  IF NOT p_approve THEN
    UPDATE public.platform_trial_requests
      SET status = 'rejected', reviewed_at = v_start, reviewed_by = v_actor WHERE id = p_request_id;
    RETURN NULL;
  END IF;

  -- Re-check eligibility at approval, not just request time.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_request.requester_id::text, 19));
  IF NOT EXISTS (
      SELECT 1 FROM auth.users u JOIN public.profiles p ON p.id = u.id
      WHERE u.id = v_request.requester_id AND u.email_confirmed_at IS NOT NULL
        AND NOT COALESCE(u.is_anonymous, false) AND u.email = v_request.contact_email
    ) OR EXISTS (SELECT 1 FROM public.tenant_memberships WHERE user_id = v_request.requester_id)
      OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = v_request.requester_id)
      OR EXISTS (SELECT 1 FROM public.platform_staff WHERE user_id = v_request.requester_id)
      OR EXISTS (SELECT 1 FROM public.platform_support_agents WHERE user_id = v_request.requester_id) THEN
    RAISE EXCEPTION 'A conta deixou de ser elegível para demonstração.';
  END IF;
  SELECT * INTO v_plan FROM public.platform_plans WHERE id = v_request.plan_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'O plano solicitado não está mais disponível.'; END IF;

  -- Reuse the existing authoritative atomic provisioning flow. A trial creates only a new isolated tenant,
  -- never a membership in an existing institution. No payment or subscription is automatically initiated.
  v_created := public.create_tenant_with_admin_commercial(
    v_request.organization_name,
    'demo-' || replace(v_request.id::text, '-', ''),
    v_request.requester_id,
    pg_catalog.jsonb_build_object(
      'commercial_status', 'trial', 'plan_tier', v_plan.id,
      'trial_starts_at', v_start, 'trial_ends_at', v_start + interval '15 days',
      'monthly_fee', v_plan.default_monthly_fee, 'enabled_modules', v_plan.default_modules,
      'max_users', LEAST(v_plan.default_max_users, 5), 'contact_email', v_request.contact_email,
      'commercial_notes', 'Demonstração solicitada pelo portal público; sem contratação ou cobrança automática.'
    )
  );
  v_tenant_id := (v_created->>'tenant_id')::uuid;
  IF v_tenant_id IS NULL THEN RAISE EXCEPTION 'Provisionamento não retornou organização.'; END IF;
  PERFORM public.set_tenant_ai_limits(
    v_tenant_id, LEAST(COALESCE(v_plan.default_ai_monthly_budget_usd, 5), 5),
    LEAST(COALESCE(v_plan.default_ai_monthly_token_limit, 100000), 100000)
  );
  UPDATE public.platform_trial_requests
    SET status = 'approved', tenant_id = v_tenant_id, reviewed_at = v_start, reviewed_by = v_actor
    WHERE id = p_request_id;
  RETURN v_tenant_id;
END;
$$;
REVOKE ALL ON FUNCTION public.review_platform_trial_request(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_platform_trial_request(uuid, boolean) TO authenticated;

-- Prevent treating a signed but mismatched, underpaid, or sandbox event as a real payment.
CREATE FUNCTION public.confirm_verified_platform_payment(
  p_invoice_id uuid, p_external_reference text, p_provider text,
  p_event_id text, p_amount_cents bigint, p_currency text, p_live boolean
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_inv public.platform_invoices;
  v_provider text;
  v_reactivated boolean := false;
BEGIN
  SELECT provider INTO v_provider FROM public.platform_payment_integrations
  WHERE id=1 AND payments_enabled AND environment='production' AND status='credentials_saved';
  IF v_provider IS NULL OR v_provider IS DISTINCT FROM p_provider OR p_live IS DISTINCT FROM true
     OR p_currency IS NULL OR upper(p_currency) <> 'BRL' OR p_amount_cents IS NULL OR p_amount_cents <= 0
     OR p_event_id IS NULL OR btrim(p_event_id) = '' THEN
    RETURN jsonb_build_object('matched', false, 'reason', 'payment_not_verified');
  END IF;
  SELECT * INTO v_inv FROM public.platform_invoices
  WHERE id=p_invoice_id AND external_reference=p_external_reference
    AND payment_method='gateway' AND payment_url IS NOT NULL FOR UPDATE;
  IF NOT FOUND OR round(v_inv.amount*100)::bigint <> p_amount_cents THEN
    RETURN jsonb_build_object('matched', false, 'reason', 'invoice_mismatch');
  END IF;
  IF v_inv.status NOT IN ('pending','overdue') THEN
    RETURN jsonb_build_object('matched', true, 'already_paid', v_inv.status='paid', 'invoice_id', v_inv.id);
  END IF;
  PERFORM 1 FROM public.tenants WHERE id=v_inv.tenant_id FOR UPDATE;
  UPDATE public.platform_invoices SET status='paid', paid_at=now(), updated_at=now()
  WHERE id=v_inv.id;
  IF NOT EXISTS (SELECT 1 FROM public.platform_invoices WHERE tenant_id=v_inv.tenant_id AND status='overdue') THEN
    UPDATE public.tenants SET commercial_status='active'
    WHERE id=v_inv.tenant_id AND commercial_status='blocked_billing' AND status='active';
    v_reactivated := FOUND;
  END IF;
  INSERT INTO public.audit_events(tenant_id, actor_id, action, entity, entity_id, details, created_at)
  VALUES(v_inv.tenant_id, NULL, 'PLATFORM_INVOICE_WEBHOOK_PAID', 'platform_invoices', v_inv.id::text,
    jsonb_build_object('provider',p_provider,'event_id',p_event_id,'external_reference',p_external_reference,
      'amount',v_inv.amount,'currency','BRL','reactivated_tenant',v_reactivated),now());
  RETURN jsonb_build_object('matched', true, 'already_paid', false, 'invoice_id', v_inv.id,
    'tenant_id', v_inv.tenant_id,'reactivated_tenant',v_reactivated);
END;
$$;
REVOKE ALL ON FUNCTION public.confirm_verified_platform_payment(uuid,text,text,text,bigint,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_verified_platform_payment(uuid,text,text,text,bigint,text,boolean) TO service_role;
-- Retire the old unverified payment confirmation API; preserve definition/history.
REVOKE EXECUTE ON FUNCTION public.platform_billing_confirm_webhook_payment(text,uuid,text,text) FROM service_role;
