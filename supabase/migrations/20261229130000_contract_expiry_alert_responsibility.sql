-- Fase 1 das prioridades: alerta de vencimento para quem cuida do contrato.
-- Marcos 180/120/90/60/30 (fonte única em
-- supabase/functions/_shared/expiry-notification.ts); destinatário principal
-- é gestor/fiscal vinculado, admin só recebe órfão ou cópia de escalonamento
-- (sem ação registrada há 30 dias ou mais após o marco de 90 dias, ou sem
-- ação até o marco de 30 dias). Histórico preservado: nada é apagado.
--
-- DOWN (manual, somente após backup; perde leitura/ação registradas):
--   DROP FUNCTION IF EXISTS public.register_contract_expiry_alert_ack(uuid,uuid,text,text,date);
--   DROP TABLE IF EXISTS public.contract_expiry_alert_acknowledgements;
--   ALTER TABLE public.expiry_notification_deliveries
--     DROP COLUMN IF EXISTS recipient_role,
--     DROP COLUMN IF EXISTS read_at,
--     DROP COLUMN IF EXISTS action_at,
--     DROP COLUMN IF EXISTS action_by;
--   ALTER TABLE public.expiry_notification_deliveries
--     DROP CONSTRAINT IF EXISTS expiry_notification_deliveries_alert_level_check;
--   ALTER TABLE public.expiry_notification_deliveries
--     ADD CONSTRAINT expiry_notification_deliveries_alert_level_check
--     CHECK (alert_level IN ('overdue','due','30','60','90','120'));
--   (o DOWN só é possível sem entregas no marco '180')
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

-- Marco de 180 dias na outbox existente (enviado = status/sent_at).
ALTER TABLE public.expiry_notification_deliveries
  DROP CONSTRAINT IF EXISTS expiry_notification_deliveries_alert_level_check;
ALTER TABLE public.expiry_notification_deliveries
  ADD CONSTRAINT expiry_notification_deliveries_alert_level_check
  CHECK (alert_level IN ('overdue','due','30','60','90','120','180'));

-- Papel do destinatário e estado lido/ação espelhados na entrega.
ALTER TABLE public.expiry_notification_deliveries
  ADD COLUMN IF NOT EXISTS recipient_role text NOT NULL DEFAULT 'admin_legado'
    CHECK (recipient_role IN (
      'responsavel','admin_escalonamento','admin_sem_responsavel','admin_legado'
    )),
  ADD COLUMN IF NOT EXISTS read_at timestamptz,
  ADD COLUMN IF NOT EXISTS action_at timestamptz,
  ADD COLUMN IF NOT EXISTS action_by uuid REFERENCES auth.users(id);

-- Histórico append-only de leitura/ação registrada pelo usuário.
CREATE TABLE IF NOT EXISTS public.contract_expiry_alert_acknowledgements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  user_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('read','action')),
  alert_level text NOT NULL
    CHECK (alert_level IN ('overdue','due','30','60','90','120','180')),
  due_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT contract_expiry_alert_ack_contract_fk
    FOREIGN KEY (tenant_id, contract_id)
    REFERENCES public.contracts (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT contract_expiry_alert_ack_member_fk
    FOREIGN KEY (tenant_id, user_id)
    REFERENCES public.tenant_memberships (tenant_id, user_id),
  CONSTRAINT contract_expiry_alert_ack_unique
    UNIQUE (tenant_id, contract_id, user_id, kind, alert_level, due_on)
);

CREATE INDEX IF NOT EXISTS contract_expiry_alert_ack_contract_idx
  ON public.contract_expiry_alert_acknowledgements (tenant_id, contract_id, kind, created_at DESC);

ALTER TABLE public.contract_expiry_alert_acknowledgements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contract_expiry_alert_acknowledgements FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.contract_expiry_alert_acknowledgements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.contract_expiry_alert_acknowledgements TO authenticated;
GRANT ALL ON public.contract_expiry_alert_acknowledgements TO service_role;

DROP POLICY IF EXISTS contract_expiry_alert_ack_select
  ON public.contract_expiry_alert_acknowledgements;
CREATE POLICY contract_expiry_alert_ack_select
  ON public.contract_expiry_alert_acknowledgements FOR SELECT TO authenticated
  USING (
    app_auth.has_tenant_data_permission(tenant_id, 'documents:view')
    OR app_auth.is_platform_admin()
  );

-- Escrita somente pela RPC validada (identidade, permissão, tenant, módulo).
CREATE OR REPLACE FUNCTION public.register_contract_expiry_alert_ack(
  p_tenant_id uuid,
  p_contract_id uuid,
  p_kind text,
  p_alert_level text,
  p_due_on date
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_end_date date;
BEGIN
  IF v_user_id IS NULL
     OR p_kind NOT IN ('read','action')
     OR p_alert_level NOT IN ('overdue','due','30','60','90','120','180') THEN
    RAISE EXCEPTION 'Registro de alerta inválido.' USING ERRCODE = '22023';
  END IF;
  IF NOT app_auth.is_tenant_in_good_standing(p_tenant_id)
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'contratos')
     OR NOT app_auth.has_tenant_data_permission(
          p_tenant_id,
          CASE WHEN p_kind = 'action' THEN 'documents:update' ELSE 'documents:view' END
        ) THEN
    RAISE EXCEPTION 'Sem permissão para registrar o alerta.' USING ERRCODE = '42501';
  END IF;

  SELECT c.end_date INTO v_end_date
  FROM public.contracts c
  WHERE c.tenant_id = p_tenant_id AND c.id = p_contract_id AND c.status = 'vigente';
  IF NOT FOUND OR v_end_date IS DISTINCT FROM p_due_on THEN
    RAISE EXCEPTION 'Contrato vigente não encontrado para este vencimento.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.contract_expiry_alert_acknowledgements (
    tenant_id, contract_id, user_id, kind, alert_level, due_on
  ) VALUES (
    p_tenant_id, p_contract_id, v_user_id, p_kind, p_alert_level, p_due_on
  )
  ON CONFLICT (tenant_id, contract_id, user_id, kind, alert_level, due_on) DO NOTHING;

  -- Espelha lido/ação na entrega do próprio destinatário, se já enviada.
  UPDATE public.expiry_notification_deliveries d
  SET read_at = CASE WHEN p_kind = 'read'
                     THEN COALESCE(d.read_at, pg_catalog.now()) ELSE d.read_at END,
      action_at = CASE WHEN p_kind = 'action'
                       THEN COALESCE(d.action_at, pg_catalog.now()) ELSE d.action_at END,
      action_by = CASE WHEN p_kind = 'action'
                       THEN COALESCE(d.action_by, v_user_id) ELSE d.action_by END,
      updated_at = pg_catalog.now()
  WHERE d.tenant_id = p_tenant_id
    AND d.entity_type = 'contract'
    AND d.entity_id = p_contract_id
    AND d.recipient_user_id = v_user_id
    AND d.alert_level = p_alert_level
    AND d.due_on = p_due_on;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.register_contract_expiry_alert_ack(uuid,uuid,text,text,date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_contract_expiry_alert_ack(uuid,uuid,text,text,date)
  TO authenticated, service_role;

COMMENT ON TABLE public.contract_expiry_alert_acknowledgements IS
  'Histórico de leitura/ação dos alertas de vencimento de contrato (Fase 1). Escrita somente via register_contract_expiry_alert_ack.';

COMMIT;
