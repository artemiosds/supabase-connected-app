-- Migration: 20261201145000_workflow_instance_step_snapshots.sql
-- Congela etapas e itens de checklist por instancia, permitindo editar
-- modelos em uso sem afetar fluxos ja iniciados.
--
-- Dados existentes de instancias/checks sao migrados (backfill) de forma
-- transacional. Nenhuma tabela de origem e removida.

BEGIN;

-- 1. Snapshot das etapas por instancia
CREATE TABLE IF NOT EXISTS public.workflow_instance_steps (
  id              uuid          NOT NULL DEFAULT gen_random_uuid(),
  tenant_id       uuid          NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  instance_id     uuid          NOT NULL,
  source_step_id  uuid,
  name            text          NOT NULL,
  description     text,
  sort_order      integer       NOT NULL,
  created_at      timestamptz   NOT NULL DEFAULT now(),

  CONSTRAINT pk_workflow_instance_steps PRIMARY KEY (id),
  CONSTRAINT ux_workflow_instance_steps_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT ux_workflow_instance_steps_order UNIQUE (tenant_id, instance_id, sort_order),
  CONSTRAINT fk_workflow_instance_steps_instance
    FOREIGN KEY (tenant_id, instance_id)
    REFERENCES public.workflow_instances (tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT ck_workflow_instance_steps_name CHECK (
    pg_catalog.char_length(pg_catalog.btrim(name)) BETWEEN 2 AND 160
  ),
  CONSTRAINT ck_workflow_instance_steps_order CHECK (sort_order >= 0)
);

-- 2. Snapshot dos itens de checklist por etapa da instancia
CREATE TABLE IF NOT EXISTS public.workflow_instance_step_items (
  id                uuid          NOT NULL DEFAULT gen_random_uuid(),
  tenant_id         uuid          NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  instance_id       uuid          NOT NULL,
  instance_step_id  uuid          NOT NULL,
  source_item_id    uuid,
  name              text          NOT NULL,
  is_required       boolean       NOT NULL DEFAULT true,
  sort_order        integer       NOT NULL,
  created_at        timestamptz   NOT NULL DEFAULT now(),

  CONSTRAINT pk_workflow_instance_step_items PRIMARY KEY (id),
  CONSTRAINT ux_workflow_instance_step_items_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT ux_workflow_instance_step_items_order UNIQUE (tenant_id, instance_step_id, sort_order),
  CONSTRAINT fk_workflow_instance_step_items_instance
    FOREIGN KEY (tenant_id, instance_id)
    REFERENCES public.workflow_instances (tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_workflow_instance_step_items_step
    FOREIGN KEY (tenant_id, instance_step_id)
    REFERENCES public.workflow_instance_steps (tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT ck_workflow_instance_step_items_name CHECK (
    pg_catalog.char_length(pg_catalog.btrim(name)) BETWEEN 2 AND 200
  ),
  CONSTRAINT ck_workflow_instance_step_items_order CHECK (sort_order >= 0)
);

CREATE INDEX IF NOT EXISTS idx_workflow_instance_steps_instance
  ON public.workflow_instance_steps (tenant_id, instance_id, sort_order);

CREATE INDEX IF NOT EXISTS idx_workflow_instance_step_items_instance
  ON public.workflow_instance_step_items (tenant_id, instance_id, instance_step_id);

-- 3. Backfill de instancias existentes
INSERT INTO public.workflow_instance_steps (
  tenant_id, instance_id, source_step_id, name, description, sort_order
)
SELECT i.tenant_id, i.id, s.id, s.name, s.description, s.sort_order
  FROM public.workflow_instances i
  JOIN public.workflow_template_steps s
    ON s.tenant_id = i.tenant_id AND s.template_id = i.template_id
ON CONFLICT (tenant_id, instance_id, sort_order) DO NOTHING;

INSERT INTO public.workflow_instance_step_items (
  tenant_id, instance_id, instance_step_id, source_item_id, name, is_required, sort_order
)
SELECT iste.tenant_id, iste.instance_id, iste.id, ti.id, ti.name, ti.is_required, ti.sort_order
  FROM public.workflow_instance_steps iste
  JOIN public.workflow_template_step_items ti
    ON ti.tenant_id = iste.tenant_id AND ti.step_id = iste.source_step_id
ON CONFLICT (tenant_id, instance_step_id, sort_order) DO NOTHING;

-- 4. Reponta as marcacoes para os itens da instancia
ALTER TABLE public.workflow_instance_item_checks
  ADD COLUMN IF NOT EXISTS instance_item_id uuid;

UPDATE public.workflow_instance_item_checks c
   SET instance_item_id = iis.id
  FROM public.workflow_instance_step_items iis
 WHERE iis.tenant_id = c.tenant_id
   AND iis.instance_id = c.instance_id
   AND iis.source_item_id = c.item_id
   AND c.instance_item_id IS NULL;

-- Marcacoes orfas (sem item correspondente no snapshot) nao tem como ser
-- preservadas com integridade; sao descartadas.
DELETE FROM public.workflow_instance_item_checks WHERE instance_item_id IS NULL;

ALTER TABLE public.workflow_instance_item_checks
  ALTER COLUMN instance_item_id SET NOT NULL;

ALTER TABLE public.workflow_instance_item_checks
  DROP CONSTRAINT IF EXISTS ux_workflow_instance_item_checks_unique;
ALTER TABLE public.workflow_instance_item_checks
  DROP CONSTRAINT IF EXISTS fk_workflow_instance_item_checks_item;
ALTER TABLE public.workflow_instance_item_checks
  DROP COLUMN IF EXISTS item_id;
ALTER TABLE public.workflow_instance_item_checks
  RENAME COLUMN instance_item_id TO item_id;

ALTER TABLE public.workflow_instance_item_checks
  ADD CONSTRAINT ux_workflow_instance_item_checks_unique
  UNIQUE (tenant_id, instance_id, item_id);
ALTER TABLE public.workflow_instance_item_checks
  ADD CONSTRAINT fk_workflow_instance_item_checks_item
  FOREIGN KEY (tenant_id, item_id)
  REFERENCES public.workflow_instance_step_items (tenant_id, id)
  ON DELETE CASCADE;

-- 5. RLS das novas tabelas
ALTER TABLE public.workflow_instance_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_instance_steps FORCE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_instance_step_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_instance_step_items FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_workflow_instance_steps_select ON public.workflow_instance_steps;
CREATE POLICY p_workflow_instance_steps_select ON public.workflow_instance_steps
  FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:view'))
    OR (SELECT app_auth.is_platform_admin())
  );

DROP POLICY IF EXISTS p_workflow_instance_step_items_select ON public.workflow_instance_step_items;
CREATE POLICY p_workflow_instance_step_items_select ON public.workflow_instance_step_items
  FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:view'))
    OR (SELECT app_auth.is_platform_admin())
  );

GRANT SELECT ON public.workflow_instance_steps TO authenticated;
GRANT SELECT ON public.workflow_instance_step_items TO authenticated;

-- 6. Inicio: copia etapas e checklist do modelo para a instancia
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
    tenant_id, instance_id, source_step_id, name, description, sort_order
  )
  SELECT p_tenant_id, v_instance_id, s.id, s.name, s.description, s.sort_order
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

-- 7. Marcacao usa o item da instancia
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
    SELECT 1 FROM public.workflow_instance_step_items i
     WHERE i.tenant_id = p_tenant_id
       AND i.instance_id = p_instance_id
       AND i.id = p_item_id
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

-- 8. Avanco usa o snapshot da instancia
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
