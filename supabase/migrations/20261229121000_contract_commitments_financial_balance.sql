-- Fase 2: fonte mínima e auditável de empenhos por contrato para saldo financeiro.
-- Saldo = contracts.total_value (já atualizado pelos aditivos) - empenhos ativos.
-- DOWN (manual, somente após exportar/preservar o histórico):
--   DROP FUNCTION public.cancel_contract_commitment(uuid,uuid,text);
--   DROP FUNCTION public.register_contract_commitment(uuid,uuid,text,numeric,date,text);
--   DROP TABLE public.contract_commitments;
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE public.contract_commitments (
  id uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  contract_id uuid NOT NULL,
  number text NOT NULL,
  amount numeric(15,2) NOT NULL,
  issued_on date NOT NULL,
  status text NOT NULL DEFAULT 'active',
  notes text,
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  cancellation_reason text,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT pk_contract_commitments PRIMARY KEY (id),
  CONSTRAINT ux_contract_commitments_tenant_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_contract_commitments_contract
    FOREIGN KEY (tenant_id, contract_id)
    REFERENCES public.contracts (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ck_contract_commitments_number CHECK (
    pg_catalog.char_length(pg_catalog.btrim(number)) BETWEEN 1 AND 80
  ),
  CONSTRAINT ck_contract_commitments_amount CHECK (amount > 0),
  CONSTRAINT ck_contract_commitments_status CHECK (status IN ('active','cancelled')),
  CONSTRAINT ck_contract_commitments_cancellation CHECK (
    (status = 'active' AND cancelled_at IS NULL AND cancelled_by IS NULL
      AND cancellation_reason IS NULL)
    OR
    (status = 'cancelled' AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL
      AND pg_catalog.char_length(pg_catalog.btrim(cancellation_reason)) BETWEEN 3 AND 500)
  ),
  CONSTRAINT ck_contract_commitments_notes CHECK (
    notes IS NULL OR pg_catalog.char_length(pg_catalog.btrim(notes)) BETWEEN 1 AND 1000
  )
);

CREATE UNIQUE INDEX ux_contract_commitments_active_number
  ON public.contract_commitments (tenant_id, contract_id, pg_catalog.lower(pg_catalog.btrim(number)))
  WHERE status = 'active';
CREATE INDEX ix_contract_commitments_contract_status
  ON public.contract_commitments (tenant_id, contract_id, status, issued_on DESC);

ALTER TABLE public.contract_commitments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contract_commitments FORCE ROW LEVEL SECURITY;
CREATE POLICY p_contract_commitments_select
  ON public.contract_commitments FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:view'))
    OR (SELECT app_auth.is_platform_admin())
  );
CREATE POLICY p_commercial_select_contract_commitments
  ON public.contract_commitments AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.is_platform_admin())
    OR (
      (SELECT app_auth.is_tenant_in_good_standing(tenant_id))
      AND (SELECT app_auth.is_tenant_module_enabled(tenant_id, 'contratos'))
    )
  );
REVOKE ALL ON TABLE public.contract_commitments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.contract_commitments TO authenticated;
GRANT ALL ON TABLE public.contract_commitments TO service_role;

DROP TRIGGER IF EXISTS trg_contract_commitments_updated_at ON public.contract_commitments;
CREATE TRIGGER trg_contract_commitments_updated_at
  BEFORE UPDATE ON public.contract_commitments
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();
DROP TRIGGER IF EXISTS trg_audit_contract_commitments ON public.contract_commitments;
CREATE TRIGGER trg_audit_contract_commitments
  AFTER INSERT OR UPDATE ON public.contract_commitments
  FOR EACH ROW EXECUTE FUNCTION public.fn_audit_document_module();

CREATE OR REPLACE FUNCTION public.register_contract_commitment(
  p_tenant_id uuid,
  p_contract_id uuid,
  p_number text,
  p_amount numeric,
  p_issued_on date,
  p_notes text DEFAULT NULL
)
RETURNS public.contract_commitments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_contract public.contracts%ROWTYPE;
  v_committed numeric(15,2);
  v_row public.contract_commitments%ROWTYPE;
BEGIN
  IF v_actor IS NULL
     OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:update')
     OR NOT app_auth.is_tenant_in_good_standing(p_tenant_id)
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'contratos') THEN
    RAISE EXCEPTION 'Sem permissão para registrar empenho nesta Secretaria.'
      USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.char_length(pg_catalog.btrim(COALESCE(p_number,''))) NOT BETWEEN 1 AND 80
     OR p_amount IS NULL OR p_amount <= 0 OR p_issued_on IS NULL THEN
    RAISE EXCEPTION 'Informe número, valor positivo e data do empenho.';
  END IF;

  SELECT * INTO v_contract FROM public.contracts
  WHERE tenant_id = p_tenant_id AND id = p_contract_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contrato não encontrado nesta Secretaria.';
  END IF;

  SELECT COALESCE(pg_catalog.sum(amount),0) INTO v_committed
  FROM public.contract_commitments
  WHERE tenant_id = p_tenant_id AND contract_id = p_contract_id AND status = 'active';

  IF v_committed + p_amount > v_contract.total_value THEN
    RAISE EXCEPTION 'Empenho acima do saldo financeiro disponível do contrato.';
  END IF;

  INSERT INTO public.contract_commitments (
    tenant_id, contract_id, number, amount, issued_on, notes, created_by, updated_by
  ) VALUES (
    p_tenant_id, p_contract_id, pg_catalog.btrim(p_number), p_amount, p_issued_on,
    NULLIF(pg_catalog.btrim(COALESCE(p_notes,'')), ''), v_actor, v_actor
  ) RETURNING * INTO v_row;
  RETURN v_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_contract_commitment(
  p_tenant_id uuid,
  p_commitment_id uuid,
  p_reason text
)
RETURNS public.contract_commitments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_row public.contract_commitments%ROWTYPE;
BEGIN
  IF v_actor IS NULL
     OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:update')
     OR NOT app_auth.is_tenant_in_good_standing(p_tenant_id)
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'contratos') THEN
    RAISE EXCEPTION 'Sem permissão para cancelar empenho nesta Secretaria.'
      USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.char_length(pg_catalog.btrim(COALESCE(p_reason,''))) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Informe o motivo do cancelamento do empenho.';
  END IF;
  UPDATE public.contract_commitments
  SET status = 'cancelled',
      cancelled_at = pg_catalog.now(),
      cancelled_by = v_actor,
      cancellation_reason = pg_catalog.btrim(p_reason),
      updated_by = v_actor
  WHERE tenant_id = p_tenant_id AND id = p_commitment_id AND status = 'active'
  RETURNING * INTO v_row;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empenho ativo não encontrado nesta Secretaria.';
  END IF;
  RETURN v_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.register_contract_commitment(uuid,uuid,text,numeric,date,text)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_contract_commitment(uuid,uuid,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_contract_commitment(uuid,uuid,text,numeric,date,text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_contract_commitment(uuid,uuid,text)
  TO authenticated;

COMMIT;
