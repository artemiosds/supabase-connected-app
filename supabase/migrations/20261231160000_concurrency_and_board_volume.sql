-- A4/A5 do plano de correções (31/12/2026): concorrência e volume.
--
-- A4: a trava otimista da tela confere `updated_at` na escrita. Contratos,
-- processos e itens de checklist já mantêm updated_at por trigger
-- (fn_set_updated_at), mas suppliers NÃO tinha o trigger — a conferência
-- de fornecedor existia na tela e nunca disparava. Esta migration fecha
-- isso. Antes dela, fornecedor degrada para o comportamento anterior.
--
-- A5: process_workflow_board agrega no banco o que a lista de gestão de
-- Processos precisa (itens só da etapa atual, etapas presentes para
-- detectar legado e última atividade), em vez de baixar o checklist
-- inteiro de todos os processos (medição isolada: ~11 MB com 2.000
-- processos x 30 itens). Antes dela, o front degrada para a consulta
-- completa anterior, com o mesmo resultado.
--
-- DOWN (manual, somente após backup; restaura o comportamento anterior):
--   DROP FUNCTION public.process_workflow_board(uuid);
--   DROP TRIGGER trg_suppliers_updated_at ON public.suppliers;

-- 1) updated_at de fornecedor mantido pelo banco.
DROP TRIGGER IF EXISTS trg_suppliers_updated_at ON public.suppliers;
CREATE TRIGGER trg_suppliers_updated_at
  BEFORE UPDATE ON public.suppliers
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

-- 2) Quadro de workflow agregado. Somente leitura, escopo da Secretaria
-- do chamador: exige vínculo/permissão de leitura de documentos (mesma
-- base de quem abre a tela de Processos) e filtra tenant_id em tudo.
CREATE OR REPLACE FUNCTION public.process_workflow_board(p_tenant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_result jsonb;
BEGIN
  IF v_actor IS NULL
     OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:view') THEN
    RAISE EXCEPTION 'Sem permissão para ver os processos desta Secretaria.';
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(row_data ORDER BY created_at DESC, id DESC), '[]'::jsonb)
    INTO v_result
  FROM (
    SELECT
      p.created_at,
      p.id,
      pg_catalog.jsonb_build_object(
        'id', p.id,
        'number', p.number,
        'title', p.title,
        'modality', p.modality,
        'stage', p.stage,
        'status', p.status,
        'priority', p.priority,
        'requesting_unit', p.requesting_unit,
        'responsible_name', p.responsible_name,
        'responsible_user_id', p.responsible_user_id,
        'estimated_value', p.estimated_value,
        'due_date', p.due_date,
        'updated_at', p.updated_at,
        'itens_etapa_atual', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'stage', i.stage,
              'title', i.title,
              'is_done', i.is_done,
              'sort_order', i.sort_order,
              'responsible_name', i.responsible_name,
              'responsible_user_id', i.responsible_user_id,
              'due_date', i.due_date,
              'updated_at', i.updated_at
            ) ORDER BY i.sort_order, i.title
          )
          FROM public.process_items i
          WHERE i.tenant_id = p_tenant_id
            AND i.process_id = p.id
            AND i.stage = p.stage
        ), '[]'::jsonb),
        'etapas_presentes', COALESCE((
          SELECT pg_catalog.jsonb_agg(DISTINCT i.stage)
          FROM public.process_items i
          WHERE i.tenant_id = p_tenant_id
            AND i.process_id = p.id
        ), '[]'::jsonb),
        'ultima_atividade', GREATEST(
          p.updated_at,
          COALESCE((
            SELECT pg_catalog.max(i.updated_at)
            FROM public.process_items i
            WHERE i.tenant_id = p_tenant_id
              AND i.process_id = p.id
          ), p.updated_at)
        )
      ) AS row_data
    FROM public.procurement_processes p
    WHERE p.tenant_id = p_tenant_id
      AND p.status <> 'arquivado'
  ) board;

  RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.process_workflow_board(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_workflow_board(uuid) TO authenticated;
