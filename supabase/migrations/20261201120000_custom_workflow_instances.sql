-- Migration: 20261201120000_custom_workflow_instances.sql
-- Parte 2: instancias de fluxo vinculadas a registros, com acompanhamento,
-- responsavel, prazos e historico de eventos.

BEGIN;

-- 1. Instancias
CREATE TABLE IF NOT EXISTS public.workflow_instances (
  id                  uuid          NOT NULL DEFAULT gen_random_uuid(),
  tenant_id           uuid          NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  template_id         uuid          NOT NULL,
  template_name       text          NOT NULL,
  entity_type         text          NOT NULL DEFAULT 'outro',
  entity_id           uuid,
  entity_label        text,
  title               text          NOT NULL,
  status              text          NOT NULL DEFAULT 'em_andamento',
  current_step_order  integer       NOT NULL DEFAULT 0,
  assigned_to         uuid          REFERENCES public.profiles(id) ON DELETE SET NULL,
  due_date            date,
  started_by          uuid          NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  started_at          timestamptz   NOT NULL DEFAULT now(),
  completed_at        timestamptz,
  cancelled_at        timestamptz,
  created_at          timestamptz   NOT NULL DEFAULT now(),
  updated_at          timestamptz   NOT NULL DEFAULT now(),

  CONSTRAINT pk_workflow_instances PRIMARY KEY (id),
  CONSTRAINT ux_workflow_instances_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_workflow_instances_template
    FOREIGN KEY (tenant_id, template_id)
    REFERENCES public.workflow_templates (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT ck_workflow_instances_entity_type CHECK (
    entity_type IN ('processo', 'contrato', 'fornecedor', 'documento', 'outro')
  ),
  CONSTRAINT ck_workflow_instances_status CHECK (
    status IN ('em_andamento', 'concluido', 'cancelado')
  ),
  CONSTRAINT ck_workflow_instances_title CHECK (
    pg_catalog.char_length(pg_catalog.btrim(title)) BETWEEN 3 AND 200
  ),
  CONSTRAINT ck_workflow_instances_step_order CHECK (current_step_order >= 0)
);

-- 2. Historico (append-only)
CREATE TABLE IF NOT EXISTS public.workflow_instance_events (
  id                uuid          NOT NULL DEFAULT gen_random_uuid(),
  tenant_id         uuid          NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  instance_id       uuid          NOT NULL,
  event_type        text          NOT NULL,
  from_step_order   integer,
  to_step_order     integer,
  note              text,
  actor_id          uuid          REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at        timestamptz   NOT NULL DEFAULT now(),

  CONSTRAINT pk_workflow_instance_events PRIMARY KEY (id),
  CONSTRAINT ux_workflow_instance_events_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_workflow_instance_events_instance
    FOREIGN KEY (tenant_id, instance_id)
    REFERENCES public.workflow_instances (tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT ck_workflow_instance_events_type CHECK (
    event_type IN ('criado', 'avancado', 'concluido', 'cancelado', 'nota')
  )
);

CREATE INDEX IF NOT EXISTS idx_workflow_instances_tenant_status
  ON public.workflow_instances (tenant_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_workflow_instances_tenant_template
  ON public.workflow_instances (tenant_id, template_id);

CREATE INDEX IF NOT EXISTS idx_workflow_instances_tenant_assigned
  ON public.workflow_instances (tenant_id, assigned_to)
  WHERE status = 'em_andamento';

CREATE INDEX IF NOT EXISTS idx_workflow_instance_events_instance
  ON public.workflow_instance_events (tenant_id, instance_id, created_at);

-- 3. updated_at
DROP TRIGGER IF EXISTS trg_workflow_instances_updated_at ON public.workflow_instances;
CREATE TRIGGER trg_workflow_instances_updated_at
  BEFORE UPDATE ON public.workflow_instances
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

-- 4. RLS
ALTER TABLE public.workflow_instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_instances FORCE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_instance_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_instance_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_workflow_instances_select ON public.workflow_instances;
CREATE POLICY p_workflow_instances_select ON public.workflow_instances
  FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:view'))
    OR (SELECT app_auth.is_platform_admin())
  );

DROP POLICY IF EXISTS p_workflow_instance_events_select ON public.workflow_instance_events;
CREATE POLICY p_workflow_instance_events_select ON public.workflow_instance_events
  FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:view'))
    OR (SELECT app_auth.is_platform_admin())
  );

-- Escrita somente via RPCs protegidas abaixo.
GRANT SELECT ON public.workflow_instances TO authenticated;
GRANT SELECT ON public.workflow_instance_events TO authenticated;

-- 5. RPC: iniciar instancia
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

-- 6. RPC: avancar etapa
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

-- 7. RPC: cancelar
CREATE OR REPLACE FUNCTION public.cancel_workflow_instance(
  p_tenant_id uuid,
  p_instance_id uuid,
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
    RAISE EXCEPTION 'Sem permissao para cancelar fluxos nesta Secretaria.' USING ERRCODE = '42501';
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
     SET status = 'cancelado', cancelled_at = pg_catalog.now()
   WHERE tenant_id = p_tenant_id AND id = p_instance_id;

  INSERT INTO public.workflow_instance_events (
    tenant_id, instance_id, event_type, from_step_order, to_step_order, note, actor_id
  ) VALUES (
    p_tenant_id, p_instance_id, 'cancelado',
    v_instance.current_step_order, v_instance.current_step_order,
    pg_catalog.left(v_nota, 2000), v_actor
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_workflow_instance(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_workflow_instance(uuid, uuid, text) TO authenticated;

COMMIT;
