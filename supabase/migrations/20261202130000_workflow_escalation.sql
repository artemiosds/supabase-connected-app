-- Migration: 20261202130000_workflow_escalation.sql
-- Escalonamento manual de fluxos com etapa parada (gargalo), sem jobs.

BEGIN;

ALTER TABLE public.workflow_instances
  ADD COLUMN IF NOT EXISTS escalated_at timestamptz,
  ADD COLUMN IF NOT EXISTS escalated_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.workflow_instance_events
  DROP CONSTRAINT IF EXISTS ck_workflow_instance_events_type;
ALTER TABLE public.workflow_instance_events
  ADD CONSTRAINT ck_workflow_instance_events_type CHECK (
    event_type IN ('criado', 'avancado', 'concluido', 'cancelado', 'nota', 'escalado')
  );

CREATE OR REPLACE FUNCTION public.escalate_workflow_instance(
  p_tenant_id uuid,
  p_instance_id uuid,
  p_manager_id uuid,
  p_note text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_instance public.workflow_instances%ROWTYPE;
  v_nota text := NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), '');
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sessao invalida.' USING ERRCODE = '42501';
  END IF;
  IF NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:update')
     OR NOT app_auth.is_tenant_in_good_standing(p_tenant_id) THEN
    RAISE EXCEPTION 'Sem permissao para escalar fluxos nesta Secretaria.' USING ERRCODE = '42501';
  END IF;
  IF p_manager_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.tenant_memberships tm
     WHERE tm.tenant_id = p_tenant_id AND tm.user_id = p_manager_id AND tm.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Gestor nao pertence a esta Secretaria.';
  END IF;

  SELECT * INTO v_instance
    FROM public.workflow_instances
   WHERE tenant_id = p_tenant_id AND id = p_instance_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fluxo nao encontrado.';
  END IF;
  IF v_instance.status <> 'em_andamento' THEN
    RAISE EXCEPTION 'Este fluxo nao esta em andamento.';
  END IF;

  UPDATE public.workflow_instances
     SET assigned_to = p_manager_id,
         escalated_at = pg_catalog.now(),
         escalated_to = p_manager_id
   WHERE tenant_id = p_tenant_id AND id = p_instance_id;

  INSERT INTO public.workflow_instance_events (
    tenant_id, instance_id, event_type, from_step_order, to_step_order, note, actor_id
  ) VALUES (
    p_tenant_id, p_instance_id, 'escalado',
    v_instance.current_step_order, v_instance.current_step_order,
    pg_catalog.left(v_nota, 2000), v_actor
  );
END;
$$;

REVOKE ALL ON FUNCTION public.escalate_workflow_instance(uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.escalate_workflow_instance(uuid, uuid, uuid, text) TO authenticated;

COMMIT;
