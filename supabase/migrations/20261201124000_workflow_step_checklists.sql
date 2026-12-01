-- Migration: 20261201150000_workflow_step_checklists.sql
-- Checklist obrigatorio por etapa nos fluxos personalizados.

BEGIN;

-- 1. Itens de checklist do modelo (por etapa)
CREATE TABLE IF NOT EXISTS public.workflow_template_step_items (
  id              uuid          NOT NULL DEFAULT gen_random_uuid(),
  tenant_id       uuid          NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  step_id         uuid          NOT NULL,
  name            text          NOT NULL,
  sort_order      integer       NOT NULL,
  is_required     boolean       NOT NULL DEFAULT true,
  created_at      timestamptz   NOT NULL DEFAULT now(),
  updated_at      timestamptz   NOT NULL DEFAULT now(),

  CONSTRAINT pk_workflow_template_step_items PRIMARY KEY (id),
  CONSTRAINT ux_workflow_template_step_items_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_workflow_template_step_items_step
    FOREIGN KEY (tenant_id, step_id)
    REFERENCES public.workflow_template_steps (tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT ck_workflow_template_step_items_name CHECK (
    pg_catalog.char_length(pg_catalog.btrim(name)) BETWEEN 2 AND 200
  ),
  CONSTRAINT ck_workflow_template_step_items_order CHECK (sort_order >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_workflow_template_step_items_order
  ON public.workflow_template_step_items (tenant_id, step_id, sort_order);

-- 2. Marcacoes do checklist por instancia
CREATE TABLE IF NOT EXISTS public.workflow_instance_item_checks (
  id            uuid          NOT NULL DEFAULT gen_random_uuid(),
  tenant_id     uuid          NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  instance_id   uuid          NOT NULL,
  item_id       uuid          NOT NULL,
  checked_by    uuid          REFERENCES auth.users(id) ON DELETE SET NULL,
  checked_at    timestamptz   NOT NULL DEFAULT now(),

  CONSTRAINT pk_workflow_instance_item_checks PRIMARY KEY (id),
  CONSTRAINT ux_workflow_instance_item_checks_unique UNIQUE (tenant_id, instance_id, item_id),
  CONSTRAINT fk_workflow_instance_item_checks_instance
    FOREIGN KEY (tenant_id, instance_id)
    REFERENCES public.workflow_instances (tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_workflow_instance_item_checks_item
    FOREIGN KEY (tenant_id, item_id)
    REFERENCES public.workflow_template_step_items (tenant_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_workflow_instance_item_checks_instance
  ON public.workflow_instance_item_checks (tenant_id, instance_id);

-- 3. updated_at
DROP TRIGGER IF EXISTS trg_workflow_template_step_items_updated_at
  ON public.workflow_template_step_items;
CREATE TRIGGER trg_workflow_template_step_items_updated_at
  BEFORE UPDATE ON public.workflow_template_step_items
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

-- 4. RLS
ALTER TABLE public.workflow_template_step_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_template_step_items FORCE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_instance_item_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_instance_item_checks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_workflow_template_step_items_select ON public.workflow_template_step_items;
CREATE POLICY p_workflow_template_step_items_select ON public.workflow_template_step_items
  FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:view'))
    OR (SELECT app_auth.is_platform_admin())
  );

DROP POLICY IF EXISTS p_workflow_instance_item_checks_select ON public.workflow_instance_item_checks;
CREATE POLICY p_workflow_instance_item_checks_select ON public.workflow_instance_item_checks
  FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:view'))
    OR (SELECT app_auth.is_platform_admin())
  );

GRANT SELECT ON public.workflow_template_step_items TO authenticated;
GRANT SELECT ON public.workflow_instance_item_checks TO authenticated;

-- 5. RPC: marcar/desmarcar item do checklist
CREATE OR REPLACE FUNCTION public.set_workflow_instance_item_checked(
  p_tenant_id uuid,
  p_instance_id uuid,
  p_item_id uuid,
  p_checked boolean
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_instance public.workflow_instances%ROWTYPE;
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

  IF NOT EXISTS (
    SELECT 1
      FROM public.workflow_template_step_items i
      JOIN public.workflow_template_steps s
        ON s.tenant_id = i.tenant_id AND s.id = i.step_id
     WHERE i.tenant_id = p_tenant_id
       AND i.id = p_item_id
       AND s.template_id = v_instance.template_id
  ) THEN
    RAISE EXCEPTION 'Item de checklist nao pertence ao fluxo informado.';
  END IF;

  IF p_checked THEN
    INSERT INTO public.workflow_instance_item_checks (
      tenant_id, instance_id, item_id, checked_by
    ) VALUES (p_tenant_id, p_instance_id, p_item_id, v_actor)
    ON CONFLICT (tenant_id, instance_id, item_id)
    DO UPDATE SET checked_by = EXCLUDED.checked_by, checked_at = pg_catalog.now();
  ELSE
    DELETE FROM public.workflow_instance_item_checks
     WHERE tenant_id = p_tenant_id
       AND instance_id = p_instance_id
       AND item_id = p_item_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_workflow_instance_item_checked(uuid, uuid, uuid, boolean)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_workflow_instance_item_checked(uuid, uuid, uuid, boolean)
  TO authenticated;

-- 6. Avanco exige checklist da etapa concluido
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
    FROM public.workflow_template_steps
   WHERE tenant_id = p_tenant_id AND template_id = v_instance.template_id;
  IF v_total = 0 THEN
    RAISE EXCEPTION 'O modelo de fluxo nao possui etapas.';
  END IF;

  SELECT id INTO v_step_id
    FROM public.workflow_template_steps
   WHERE tenant_id = p_tenant_id
     AND template_id = v_instance.template_id
     AND sort_order = v_instance.current_step_order;

  IF v_step_id IS NOT NULL THEN
    SELECT pg_catalog.count(*) INTO v_pendentes
      FROM public.workflow_template_step_items i
     WHERE i.tenant_id = p_tenant_id
       AND i.step_id = v_step_id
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
