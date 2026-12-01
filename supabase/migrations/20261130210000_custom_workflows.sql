-- Migration: 20261130210000_custom_workflows.sql
-- Modulo de fluxos personalizaveis: modelos de fluxo por Secretaria,
-- com etapas proprias e vinculo a diferentes tipos de registro.

BEGIN;

-- 1. Modelos de fluxo
CREATE TABLE IF NOT EXISTS public.workflow_templates (
  id            uuid          NOT NULL DEFAULT gen_random_uuid(),
  tenant_id     uuid          NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name          text          NOT NULL,
  description   text,
  entity_type   text          NOT NULL DEFAULT 'outro',
  is_active     boolean       NOT NULL DEFAULT true,
  created_by    uuid          NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at    timestamptz   NOT NULL DEFAULT now(),
  updated_at    timestamptz   NOT NULL DEFAULT now(),

  CONSTRAINT pk_workflow_templates PRIMARY KEY (id),
  CONSTRAINT ux_workflow_templates_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT ux_workflow_templates_tenant_name UNIQUE (tenant_id, name),
  CONSTRAINT ck_workflow_templates_name CHECK (
    pg_catalog.char_length(pg_catalog.btrim(name)) BETWEEN 3 AND 120
  ),
  CONSTRAINT ck_workflow_templates_entity_type CHECK (
    entity_type IN ('processo', 'contrato', 'fornecedor', 'documento', 'outro')
  )
);

-- 2. Etapas do modelo de fluxo
CREATE TABLE IF NOT EXISTS public.workflow_template_steps (
  id            uuid          NOT NULL DEFAULT gen_random_uuid(),
  tenant_id     uuid          NOT NULL,
  template_id   uuid          NOT NULL,
  name          text          NOT NULL,
  description   text,
  sort_order    integer       NOT NULL,
  created_at    timestamptz   NOT NULL DEFAULT now(),
  updated_at    timestamptz   NOT NULL DEFAULT now(),

  CONSTRAINT pk_workflow_template_steps PRIMARY KEY (id),
  CONSTRAINT ux_workflow_template_steps_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_workflow_template_steps_template
    FOREIGN KEY (tenant_id, template_id)
    REFERENCES public.workflow_templates (tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT ck_workflow_template_steps_name CHECK (
    pg_catalog.char_length(pg_catalog.btrim(name)) BETWEEN 2 AND 160
  ),
  CONSTRAINT ck_workflow_template_steps_sort_order CHECK (sort_order >= 0)
);

CREATE INDEX IF NOT EXISTS idx_workflow_templates_tenant_active
  ON public.workflow_templates (tenant_id, is_active, name);

CREATE UNIQUE INDEX IF NOT EXISTS ux_workflow_template_steps_order
  ON public.workflow_template_steps (tenant_id, template_id, sort_order);

-- 3. updated_at
DROP TRIGGER IF EXISTS trg_workflow_templates_updated_at ON public.workflow_templates;
CREATE TRIGGER trg_workflow_templates_updated_at
  BEFORE UPDATE ON public.workflow_templates
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_workflow_template_steps_updated_at ON public.workflow_template_steps;
CREATE TRIGGER trg_workflow_template_steps_updated_at
  BEFORE UPDATE ON public.workflow_template_steps
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

-- 4. RLS
ALTER TABLE public.workflow_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_templates FORCE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_template_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_template_steps FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_workflow_templates_select ON public.workflow_templates;
CREATE POLICY p_workflow_templates_select ON public.workflow_templates
  FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:view'))
    OR (SELECT app_auth.is_platform_admin())
  );

DROP POLICY IF EXISTS p_workflow_templates_insert ON public.workflow_templates;
CREATE POLICY p_workflow_templates_insert ON public.workflow_templates
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:manage_templates'))
    AND (SELECT app_auth.is_tenant_in_good_standing(tenant_id))
    AND created_by = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS p_workflow_templates_update ON public.workflow_templates;
CREATE POLICY p_workflow_templates_update ON public.workflow_templates
  FOR UPDATE TO authenticated
  USING ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:manage_templates')))
  WITH CHECK (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:manage_templates'))
  );

DROP POLICY IF EXISTS p_workflow_templates_delete ON public.workflow_templates;
CREATE POLICY p_workflow_templates_delete ON public.workflow_templates
  FOR DELETE TO authenticated
  USING ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:manage_templates')));

DROP POLICY IF EXISTS p_workflow_template_steps_select ON public.workflow_template_steps;
CREATE POLICY p_workflow_template_steps_select ON public.workflow_template_steps
  FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:view'))
    OR (SELECT app_auth.is_platform_admin())
  );

DROP POLICY IF EXISTS p_workflow_template_steps_insert ON public.workflow_template_steps;
CREATE POLICY p_workflow_template_steps_insert ON public.workflow_template_steps
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:manage_templates'))
    AND (SELECT app_auth.is_tenant_in_good_standing(tenant_id))
  );

DROP POLICY IF EXISTS p_workflow_template_steps_update ON public.workflow_template_steps;
CREATE POLICY p_workflow_template_steps_update ON public.workflow_template_steps
  FOR UPDATE TO authenticated
  USING ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:manage_templates')))
  WITH CHECK (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:manage_templates'))
  );

DROP POLICY IF EXISTS p_workflow_template_steps_delete ON public.workflow_template_steps;
CREATE POLICY p_workflow_template_steps_delete ON public.workflow_template_steps
  FOR DELETE TO authenticated
  USING ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:manage_templates')));

-- 5. Grants (somente authenticated; anon permanece sem acesso)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workflow_templates TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workflow_template_steps TO authenticated;

COMMIT;
