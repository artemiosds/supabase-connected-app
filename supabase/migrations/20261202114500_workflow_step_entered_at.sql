-- Migration: 20261202114500_workflow_step_entered_at.sql
-- Registra a data real de entrada em cada etapa da instancia, permitindo
-- calculo preciso de SLA e identificacao de gargalos.

BEGIN;

ALTER TABLE public.workflow_instance_steps
  ADD COLUMN IF NOT EXISTS entered_at timestamptz;

-- Backfill: a etapa atual usa updated_at da instancia (melhor estimativa
-- disponivel); etapas ja percorridas usam started_at; etapas futuras ficam
-- sem data de entrada.
UPDATE public.workflow_instance_steps iste
   SET entered_at = CASE
     WHEN iste.sort_order = wi.current_step_order THEN wi.updated_at
     WHEN iste.sort_order < wi.current_step_order THEN wi.started_at
     ELSE NULL
   END
  FROM public.workflow_instances wi
 WHERE wi.tenant_id = iste.tenant_id
   AND wi.id = iste.instance_id
   AND iste.entered_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_workflow_instance_steps_entered
  ON public.workflow_instance_steps (tenant_id, instance_id, entered_at);

-- Inicio: apenas a primeira etapa e marcada como entrada
CREATE OR REPLACE FUNCTION public.start_workflow_instance(
  p_tenant_id uuid,
  p_template_id uuid,
  p_title text,
  p_entity_id uuid DEFAULT NULL,
  p_entity_label text DEFAULT NULL,
  p_assigned_to uuid DEFAULT NULL,
  p_due_date date DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_template public.workflow_templates%ROWTYPE;
  v_instance_id uuid;
  v_titulo text := pg_catalog.btrim(COALESCE(p_title, ''));
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sessao invalida.' USING ERRCODE = '42501';
  END IF;
  IF NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:create')
     OR NOT app_auth.is_tenant_in_good_standing(p_tenant_id) THEN
    RAISE EXCEPTION 'Sem permissao para iniciar fluxos nesta Secretaria.' USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.char_length(v_titulo) < 3 THEN
    RAISE EXCEPTION 'Informe um titulo com pelo menos 3 caracteres.';
  END IF;

  SELECT * INTO v_template
    FROM public.workflow_templates
   WHERE tenant_id = p_tenant_id AND id = p_template_id AND is_active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Modelo de fluxo nao encontrado ou inativo.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.workflow_template_steps s
     WHERE s.tenant_id = p_tenant_id AND s.template_id = p_template_id
  ) THEN
    RAISE EXCEPTION 'O modelo de fluxo nao possui etapas.';
  END IF;
  IF p_assigned_to IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.tenant_memberships tm
     WHERE tm.tenant_id = p_tenant_id AND tm.user_id = p_assigned_to AND tm.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Responsavel nao pertence a esta Secretaria.';
  END IF;

  INSERT INTO public.workflow_instances (
    tenant_id, template_id, template_name, entity_type, entity_id, entity_label,
    title, assigned_to, due_date, started_by
  ) VALUES (
    p_tenant_id, p_template_id, v_template.name, v_template.entity_type, p_entity_id,
    NULLIF(pg_catalog.btrim(COALESCE(p_entity_label, '')), ''), v_titulo,
    p_assigned_to, p_due_date, v_actor
  ) RETURNING id INTO v_instance_id;

  INSERT INTO public.workflow_instance_steps (
    tenant_id, instance_id, source_step_id, name, description, sort_order, entered_at
  )
  SELECT p_tenant_id, v_instance_id, s.id, s.name, s.description, s.sort_order,
         CASE WHEN s.sort_order = 0 THEN pg_catalog.now() ELSE NULL END
    FROM public.workflow_template_steps s
   WHERE s.tenant_id = p_tenant_id AND s.template_id = p_template_id;

  INSERT INTO public.workflow_instance_step_items (
    tenant_id, instance_id, instance_step_id, source_item_id, name, is_required, sort_order
  )
  SELECT p_tenant_id, v_instance_id, iste.id, ti.id, ti.name, ti.is_required, ti.sort_order
    FROM public.workflow_instance_steps iste
    JOIN public.workflow_template_step_items ti
      ON ti.tenant_id = iste.tenant_id AND ti.step_id = iste.source_step_id
   WHERE iste.instance_id = v_instance_id;

  INSERT INTO public.workflow_instance_events (
    tenant_id, instance_id, event_type, to_step_order, actor_id
  ) VALUES (p_tenant_id, v_instance_id, 'criado', 0, v_actor);

  RETURN v_instance_id;
END;
$$;

REVOKE ALL ON FUNCTION public.start_workflow_instance(uuid, uuid, text, uuid, text, uuid, date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_workflow_instance(uuid, uuid, text, uuid, text, uuid, date)
  TO authenticated;

-- Avanco: marca a entrada da proxima etapa
CREATE OR REPLACE FUNCTION public.advance_workflow_instance(
  p_tenant_id uuid,
  p_instance_id uuid,
  p_note text DEFAULT NULL,
  p_next_assignee uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_instance public.workflow_instances%ROWTYPE;
  v_total integer;
  v_next integer;
  v_status text;
  v_nota text := NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), '');
  v_step_id uuid;
  v_pendentes integer;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sessao invalida.' USING ERRCODE = '42501';
  END IF;
  IF NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:update')
     OR NOT app_auth.is_tenant_in_good_standing(p_tenant_id) THEN
    RAISE EXCEPTION 'Sem permissao para movimentar fluxos nesta Secretaria.' USING ERRCODE = '42501';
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
  IF p_next_assignee IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.tenant_memberships tm
     WHERE tm.tenant_id = p_tenant_id AND tm.user_id = p_next_assignee AND tm.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Responsavel nao pertence a esta Secretaria.';
  END IF;

  SELECT pg_catalog.count(*) INTO v_total
    FROM public.workflow_instance_steps
   WHERE tenant_id = p_tenant_id AND instance_id = p_instance_id;
  IF v_total = 0 THEN
    RAISE EXCEPTION 'O fluxo nao possui etapas.';
  END IF;

  SELECT id INTO v_step_id
    FROM public.workflow_instance_steps
   WHERE tenant_id = p_tenant_id
     AND instance_id = p_instance_id
     AND sort_order = v_instance.current_step_order;

  IF v_step_id IS NOT NULL THEN
    SELECT pg_catalog.count(*) INTO v_pendentes
      FROM public.workflow_instance_step_items i
     WHERE i.tenant_id = p_tenant_id
       AND i.instance_step_id = v_step_id
       AND i.is_required
       AND NOT EXISTS (
         SELECT 1
           FROM public.workflow_instance_item_checks c
          WHERE c.tenant_id = p_tenant_id
            AND c.instance_id = p_instance_id
            AND c.item_id = i.id
       );
    IF v_pendentes > 0 THEN
      RAISE EXCEPTION 'Conclua o checklist da etapa (% item(ns) pendente(s)).', v_pendentes;
    END IF;
  END IF;

  v_next := LEAST(v_instance.current_step_order + 1, v_total - 1);

  IF v_instance.current_step_order + 1 >= v_total THEN
    v_status := 'concluido';
    UPDATE public.workflow_instances
       SET status = 'concluido',
           current_step_order = v_next,
           completed_at = pg_catalog.now(),
           assigned_to = COALESCE(p_next_assignee, assigned_to)
     WHERE tenant_id = p_tenant_id AND id = p_instance_id;
  ELSE
    v_status := 'em_andamento';
    UPDATE public.workflow_instances
       SET current_step_order = v_next,
           assigned_to = COALESCE(p_next_assignee, assigned_to)
     WHERE tenant_id = p_tenant_id AND id = p_instance_id;

    UPDATE public.workflow_instance_steps
       SET entered_at = COALESCE(entered_at, pg_catalog.now())
     WHERE tenant_id = p_tenant_id
       AND instance_id = p_instance_id
       AND sort_order = v_next;
  END IF;

  INSERT INTO public.workflow_instance_events (
    tenant_id, instance_id, event_type, from_step_order, to_step_order, note, actor_id
  ) VALUES (
    p_tenant_id, p_instance_id,
    CASE WHEN v_status = 'concluido' THEN 'concluido' ELSE 'avancado' END,
    v_instance.current_step_order, v_next,
    pg_catalog.left(v_nota, 2000), v_actor
  );

  RETURN pg_catalog.jsonb_build_object(
    'status', v_status,
    'current_step_order', v_next,
    'total_steps', v_total
  );
END;
$$;

REVOKE ALL ON FUNCTION public.advance_workflow_instance(uuid, uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_workflow_instance(uuid, uuid, text, uuid) TO authenticated;

COMMIT;
