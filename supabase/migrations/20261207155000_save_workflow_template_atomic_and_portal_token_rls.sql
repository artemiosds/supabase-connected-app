-- Migration: 20261207155000_save_workflow_template_atomic_and_portal_token_rls.sql
-- 1) RPC transacional para atualizar modelo de fluxo, etapas e checklists de forma atômica.
-- 2) Restringe leitura da coluna plaintext `token` em supplier_portal_tokens para quem possui `suppliers:update`.

BEGIN;

CREATE OR REPLACE FUNCTION public.save_workflow_template_atomic(
  p_tenant_id   uuid,
  p_template_id uuid,
  p_name        text,
  p_description text,
  p_entity_type text,
  p_steps       jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid         uuid := (SELECT auth.uid());
  v_template_id uuid;
  v_step        jsonb;
  v_step_id     uuid;
  v_item_name   text;
  v_item_idx    integer;
  v_step_order  integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF NOT (SELECT app_auth.is_tenant_in_good_standing(p_tenant_id)) THEN
    RAISE EXCEPTION 'Secretaria suspensa ou assinatura inativa.' USING ERRCODE = '42501';
  END IF;

  IF NOT (SELECT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:manage_templates')) THEN
    RAISE EXCEPTION 'Sem permissão para gerenciar modelos de fluxo nesta Secretaria.' USING ERRCODE = '42501';
  END IF;

  IF p_steps IS NULL OR pg_catalog.jsonb_typeof(p_steps) <> 'array' OR pg_catalog.jsonb_array_length(p_steps) = 0 THEN
    RAISE EXCEPTION 'Informe ao menos uma etapa válida para o fluxo.' USING ERRCODE = '22023';
  END IF;

  IF p_template_id IS NULL THEN
    INSERT INTO public.workflow_templates (
      tenant_id, name, description, entity_type, created_by
    ) VALUES (
      p_tenant_id,
      pg_catalog.btrim(p_name),
      NULLIF(pg_catalog.btrim(COALESCE(p_description, '')), ''),
      p_entity_type,
      v_uid
    )
    RETURNING id INTO v_template_id;
  ELSE
    UPDATE public.workflow_templates
       SET name        = pg_catalog.btrim(p_name),
           description = NULLIF(pg_catalog.btrim(COALESCE(p_description, '')), ''),
           entity_type = p_entity_type
     WHERE tenant_id = p_tenant_id
       AND id = p_template_id
    RETURNING id INTO v_template_id;

    IF v_template_id IS NULL THEN
      RAISE EXCEPTION 'Modelo de fluxo não encontrado nesta Secretaria.' USING ERRCODE = 'P0002';
    END IF;

    DELETE FROM public.workflow_template_steps
     WHERE tenant_id = p_tenant_id
       AND template_id = v_template_id;
  END IF;

  FOR v_step IN SELECT value FROM pg_catalog.jsonb_array_elements(p_steps)
  LOOP
    v_step_order := COALESCE((v_step->>'sort_order')::integer, 0);

    INSERT INTO public.workflow_template_steps (
      tenant_id, template_id, name, description, sort_order
    ) VALUES (
      p_tenant_id,
      v_template_id,
      pg_catalog.btrim(COALESCE(v_step->>'name', '')),
      NULLIF(pg_catalog.btrim(COALESCE(v_step->>'description', '')), ''),
      v_step_order
    )
    RETURNING id INTO v_step_id;

    IF pg_catalog.jsonb_typeof(v_step->'checklist') = 'array' THEN
      v_item_idx := 0;
      FOR v_item_name IN
        SELECT pg_catalog.btrim(elem)
          FROM pg_catalog.jsonb_array_elements_text(v_step->'checklist') AS elem
      LOOP
        IF pg_catalog.char_length(v_item_name) >= 2 THEN
          INSERT INTO public.workflow_template_step_items (
            tenant_id, step_id, name, sort_order
          ) VALUES (
            p_tenant_id, v_step_id, v_item_name, v_item_idx
          );
          v_item_idx := v_item_idx + 1;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  RETURN v_template_id;
END;
$$;

REVOKE ALL ON FUNCTION public.save_workflow_template_atomic(uuid, uuid, text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_workflow_template_atomic(uuid, uuid, text, text, text, jsonb) TO authenticated;

-- Exige permissão de edição (`suppliers:update`) para ler links/tokens em claro do portal do fornecedor
DROP POLICY IF EXISTS p_supplier_portal_tokens_select ON public.supplier_portal_tokens;
CREATE POLICY p_supplier_portal_tokens_select ON public.supplier_portal_tokens
  FOR SELECT TO authenticated
  USING (app_auth.has_supplier_permission(tenant_id, 'suppliers:update'));

COMMIT;
