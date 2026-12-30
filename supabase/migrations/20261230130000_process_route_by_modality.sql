-- Fase 3 do workflow de processos: roteiro por modalidade.
-- Processo novo nasce com checklist só das etapas aplicáveis à modalidade e
-- a passagem pode pular etapas não aplicáveis. Processo antigo (legado) é
-- identificado pela evidência do checklist: se há item em etapa fora do
-- roteiro, ele mantém o roteiro completo de 10 etapas e só tramita entre
-- etapas físicas vizinhas, como hoje. Nada é reescrito ou apagado.
-- Sem esta migration a tela degrada honestamente: processo novo nasce com
-- checklist completo (legado) e a tela avisa; passagem que pula etapa é
-- bloqueada com aviso, sem fingir tramitação.
-- DOWN (manual, somente após backup; processos já criados com roteiro curto
-- continuam com o checklist deles e passam a tramitar só entre vizinhas):
--   1. Recriar create_procurement_process_with_checklist da migration
--      20261112123048 (checklist completo).
--   2. Recriar transition_process_stage da migration 20261230120000.
--   3. Recriar fn_guard_procurement_process_transition da migration
--      20261113121031 e o trigger BEFORE UPDATE OF tenant_id, stage, status.
--   4. DROP FUNCTION IF EXISTS public.process_route_stages(text);
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

-- Etapas aplicáveis por modalidade (mesma fonte do roteiro na tela).
CREATE OR REPLACE FUNCTION public.process_route_stages(p_modality text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT CASE p_modality
    WHEN 'dispensa' THEN ARRAY['planejamento','pesquisa','parecer','conclusao','publicacao','assinatura','fiscalizacao']
    WHEN 'inexigibilidade' THEN ARRAY['planejamento','pesquisa','parecer','conclusao','publicacao','assinatura','fiscalizacao']
    WHEN 'adesao_ata' THEN ARRAY['planejamento','objeto','pesquisa','conclusao','assinatura','fiscalizacao']
    ELSE ARRAY['planejamento','estudos','objeto','pesquisa','parecer','conclusao','publicacao','julgamento','assinatura','fiscalizacao']
  END;
$function$;

REVOKE ALL ON FUNCTION public.process_route_stages(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_route_stages(text) TO authenticated;

-- Criação atômica com checklist do roteiro da modalidade. Mesma assinatura,
-- permissões e validações de 20261112123048; só a semeadura muda. Conversão
-- do PCA e reposição de estoque chamam esta função e herdam o roteiro.
CREATE OR REPLACE FUNCTION public.create_procurement_process_with_checklist(
  p_tenant_id uuid,
  p_number text,
  p_title text,
  p_description text DEFAULT NULL,
  p_modality text DEFAULT 'pregao',
  p_priority text DEFAULT 'normal',
  p_requesting_unit text DEFAULT NULL,
  p_responsible_name text DEFAULT NULL,
  p_estimated_value numeric DEFAULT NULL,
  p_due_date date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_process_id uuid;
  v_roteiro text := CASE WHEN p_modality IN ('dispensa','inexigibilidade','adesao_ata')
    THEN p_modality ELSE 'completo' END;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sessão autenticada obrigatória.'
      USING ERRCODE = '42501';
  END IF;

  IF p_tenant_id IS NULL
     OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:create')
     OR NOT app_auth.is_tenant_in_good_standing(p_tenant_id)
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'processos')
     OR NOT EXISTS (
       SELECT 1 FROM public.tenants t
       WHERE t.id = p_tenant_id AND t.status = 'active'
     )
  THEN
    RAISE EXCEPTION 'Sem permissão ou módulo de processos indisponível nesta Secretaria.'
      USING ERRCODE = '42501';
  END IF;

  IF p_number IS NULL OR length(btrim(p_number)) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'Informe o número do processo (1 a 60 caracteres).';
  END IF;

  IF p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Informe o título do processo (3 a 300 caracteres).';
  END IF;

  IF p_modality NOT IN ('pregao', 'concorrencia', 'dispensa', 'inexigibilidade', 'adesao_ata', 'outro') THEN
    RAISE EXCEPTION 'Modalidade de contratação inválida.';
  END IF;

  IF p_priority NOT IN ('baixa', 'normal', 'alta', 'urgente') THEN
    RAISE EXCEPTION 'Prioridade do processo inválida.';
  END IF;

  IF p_estimated_value IS NOT NULL AND p_estimated_value < 0 THEN
    RAISE EXCEPTION 'O valor estimado não pode ser negativo.';
  END IF;

  INSERT INTO public.procurement_processes (
    tenant_id, number, title, description, modality, priority,
    requesting_unit, responsible_name, estimated_value, due_date,
    created_by, updated_by
  )
  VALUES (
    p_tenant_id,
    pg_catalog.btrim(p_number),
    pg_catalog.btrim(p_title),
    NULLIF(pg_catalog.btrim(p_description), ''),
    p_modality,
    p_priority,
    NULLIF(pg_catalog.btrim(p_requesting_unit), ''),
    NULLIF(pg_catalog.btrim(p_responsible_name), ''),
    p_estimated_value,
    p_due_date,
    v_actor,
    v_actor
  )
  RETURNING id INTO v_process_id;

  INSERT INTO public.process_items (
    tenant_id, process_id, stage, title, sort_order, created_by, updated_by
  )
  SELECT
    p_tenant_id, v_process_id, checklist.stage, checklist.title,
    checklist.sort_order, v_actor, v_actor
  FROM (
    VALUES
      ('completo', 'planejamento', 'DFD — Documento de Formalização da Demanda', 0),
      ('completo', 'planejamento', 'Previsão no PCA', 1),
      ('completo', 'estudos', 'ETP — Estudo Técnico Preliminar', 0),
      ('completo', 'estudos', 'Matriz de gerenciamento de riscos', 1),
      ('completo', 'objeto', 'Termo de Referência / Projeto Básico', 0),
      ('completo', 'pesquisa', 'Cotações de preços (mín. 3)', 0),
      ('completo', 'pesquisa', 'Mapa comparativo de preços', 1),
      ('completo', 'parecer', 'Parecer jurídico', 0),
      ('completo', 'parecer', 'Manifestação do controle interno', 1),
      ('completo', 'conclusao', 'Autorização da autoridade competente', 0),
      ('completo', 'conclusao', 'Encaminhamento à licitação', 1),
      ('completo', 'publicacao', 'Publicação do edital ou aviso de contratação', 0),
      ('completo', 'julgamento', 'Sessão pública / abertura das propostas', 0),
      ('completo', 'julgamento', 'Julgamento das propostas', 1),
      ('completo', 'julgamento', 'Habilitação', 2),
      ('completo', 'julgamento', 'Recursos', 3),
      ('completo', 'julgamento', 'Adjudicação', 4),
      ('completo', 'julgamento', 'Homologação', 5),
      ('completo', 'assinatura', 'Formalização e assinatura do contrato ou ata', 0),
      ('completo', 'fiscalizacao', 'Designação da fiscalização', 0),
      ('completo', 'fiscalizacao', 'Acompanhamento da execução e entregas', 1),
      ('dispensa', 'planejamento', 'DFD — Documento de Formalização da Demanda', 0),
      ('dispensa', 'planejamento', 'Previsão no PCA', 1),
      ('dispensa', 'planejamento', 'Justificativa e fundamento da dispensa', 2),
      ('dispensa', 'pesquisa', 'Cotações de preços (mín. 3)', 0),
      ('dispensa', 'pesquisa', 'Mapa comparativo de preços', 1),
      ('dispensa', 'parecer', 'Parecer jurídico ou registro de não cabimento', 0),
      ('dispensa', 'parecer', 'Manifestação do controle interno ou registro de não cabimento', 1),
      ('dispensa', 'conclusao', 'Autorização da autoridade competente', 0),
      ('dispensa', 'conclusao', 'Encaminhamento para contratação', 1),
      ('dispensa', 'publicacao', 'Publicação do ato de dispensa', 0),
      ('dispensa', 'assinatura', 'Formalização e assinatura do contrato ou ata', 0),
      ('dispensa', 'fiscalizacao', 'Designação da fiscalização', 0),
      ('dispensa', 'fiscalizacao', 'Acompanhamento da execução e entregas', 1),
      ('inexigibilidade', 'planejamento', 'DFD — Documento de Formalização da Demanda', 0),
      ('inexigibilidade', 'planejamento', 'Previsão no PCA', 1),
      ('inexigibilidade', 'planejamento', 'Justificativa da inviabilidade de competição', 2),
      ('inexigibilidade', 'planejamento', 'Razão da escolha do fornecedor', 3),
      ('inexigibilidade', 'pesquisa', 'Comprovação de preço praticado', 0),
      ('inexigibilidade', 'parecer', 'Parecer jurídico', 0),
      ('inexigibilidade', 'parecer', 'Manifestação do controle interno', 1),
      ('inexigibilidade', 'conclusao', 'Autorização da autoridade competente', 0),
      ('inexigibilidade', 'conclusao', 'Encaminhamento para contratação', 1),
      ('inexigibilidade', 'publicacao', 'Publicação do ato de inexigibilidade', 0),
      ('inexigibilidade', 'assinatura', 'Formalização e assinatura do contrato ou ata', 0),
      ('inexigibilidade', 'fiscalizacao', 'Designação da fiscalização', 0),
      ('inexigibilidade', 'fiscalizacao', 'Acompanhamento da execução e entregas', 1),
      ('adesao_ata', 'planejamento', 'DFD — Documento de Formalização da Demanda', 0),
      ('adesao_ata', 'planejamento', 'Previsão no PCA', 1),
      ('adesao_ata', 'planejamento', 'Justificativa da vantagem da adesão', 2),
      ('adesao_ata', 'objeto', 'Anuência do órgão gerenciador', 0),
      ('adesao_ata', 'objeto', 'Aceite do fornecedor', 1),
      ('adesao_ata', 'pesquisa', 'Preço registrado na ata conferido', 0),
      ('adesao_ata', 'conclusao', 'Autorização da autoridade competente', 0),
      ('adesao_ata', 'conclusao', 'Encaminhamento para contratação', 1),
      ('adesao_ata', 'assinatura', 'Formalização e assinatura do contrato ou ata', 0),
      ('adesao_ata', 'fiscalizacao', 'Designação da fiscalização', 0),
      ('adesao_ata', 'fiscalizacao', 'Acompanhamento da execução e entregas', 1)
  ) AS checklist(roteiro, stage, title, sort_order)
  WHERE checklist.roteiro = v_roteiro;

  RETURN v_process_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_procurement_process_with_checklist(
  uuid,text,text,text,text,text,text,text,numeric,date
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_procurement_process_with_checklist(
  uuid,text,text,text,text,text,text,text,numeric,date
) TO authenticated;

-- Passagem registrada (Fase 2) aceitando salto sobre etapas não aplicáveis,
-- somente quando o checklist não tem item fora do roteiro (não-legado).
CREATE OR REPLACE FUNCTION public.transition_process_stage(
  p_tenant_id uuid,
  p_process_id uuid,
  p_from_stage text,
  p_to_stage text,
  p_next_responsible_user_id uuid DEFAULT NULL,
  p_next_responsible_name text DEFAULT NULL,
  p_due_date date DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_process public.procurement_processes%ROWTYPE;
  v_stages text[] := ARRAY['planejamento','estudos','objeto','pesquisa','parecer','conclusao','publicacao','julgamento','assinatura','fiscalizacao'];
  v_route text[];
  v_from_idx int;
  v_to_idx int;
  v_route_from int;
  v_route_to int;
  v_legado boolean;
  v_avanco boolean;
  v_puladas text[];
  v_note text := NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), '');
BEGIN
  IF v_actor IS NULL
     OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:update') THEN
    RAISE EXCEPTION 'Sem permissão para tramitar processos nesta Secretaria.';
  END IF;
  IF v_note IS NOT NULL AND pg_catalog.length(v_note) > 1000 THEN
    RAISE EXCEPTION 'Nota de passagem muito longa.';
  END IF;

  SELECT * INTO v_process
  FROM public.procurement_processes
  WHERE tenant_id = p_tenant_id AND id = p_process_id
  FOR UPDATE;
  IF NOT FOUND OR v_process.stage <> p_from_stage OR v_process.status = 'arquivado' THEN
    RAISE EXCEPTION 'A etapa mudou ou não está disponível. Atualize o processo.';
  END IF;

  v_route := public.process_route_stages(v_process.modality);
  v_legado := EXISTS (
    SELECT 1 FROM public.process_items
    WHERE tenant_id = p_tenant_id AND process_id = p_process_id
      AND NOT (stage = ANY (v_route))
  );
  v_from_idx := pg_catalog.array_position(v_stages, p_from_stage);
  v_to_idx := pg_catalog.array_position(v_stages, p_to_stage);
  v_route_from := pg_catalog.array_position(v_route, p_from_stage);
  v_route_to := pg_catalog.array_position(v_route, p_to_stage);

  IF v_from_idx IS NULL OR v_to_idx IS NULL
     OR NOT (
       pg_catalog.abs(v_to_idx - v_from_idx) = 1
       OR (
         NOT v_legado
         AND v_route_from IS NOT NULL AND v_route_to IS NOT NULL
         AND pg_catalog.abs(v_route_to - v_route_from) = 1
       )
     ) THEN
    RAISE EXCEPTION 'A passagem precisa ser para a etapa vizinha do roteiro.';
  END IF;
  v_avanco := v_to_idx > v_from_idx;
  IF NOT v_avanco AND v_note IS NULL THEN
    RAISE EXCEPTION 'Informe o motivo da devolução.';
  END IF;
  IF v_avanco AND EXISTS (
    SELECT 1 FROM public.process_items
    WHERE tenant_id = p_tenant_id AND process_id = p_process_id
      AND stage = p_from_stage AND NOT is_done
  ) THEN
    RAISE EXCEPTION 'Conclua os itens pendentes da etapa atual antes de avançar.';
  END IF;

  SELECT COALESCE(pg_catalog.array_agg(s ORDER BY pg_catalog.array_position(v_stages, s)), ARRAY[]::text[])
    INTO v_puladas
  FROM pg_catalog.unnest(v_stages) AS s
  WHERE pg_catalog.array_position(v_stages, s) > LEAST(v_from_idx, v_to_idx)
    AND pg_catalog.array_position(v_stages, s) < GREATEST(v_from_idx, v_to_idx);

  UPDATE public.procurement_processes
  SET stage = p_to_stage,
      responsible_user_id = COALESCE(p_next_responsible_user_id, responsible_user_id),
      responsible_name = COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_next_responsible_name, '')), ''), responsible_name),
      due_date = COALESCE(p_due_date, due_date),
      updated_by = v_actor
  WHERE tenant_id = p_tenant_id AND id = p_process_id;

  INSERT INTO public.audit_events(tenant_id, actor_id, action, entity, entity_id, details, created_at)
  VALUES (
    p_tenant_id, v_actor,
    CASE WHEN v_avanco THEN 'process.stage_advanced' ELSE 'process.stage_returned' END,
    'procurement_processes', p_process_id::text,
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'from_stage', p_from_stage,
      'to_stage', p_to_stage,
      'modality', v_process.modality,
      'skipped_stages', CASE WHEN pg_catalog.cardinality(v_puladas) > 0
        THEN pg_catalog.to_jsonb(v_puladas) END,
      'next_responsible_user_id', p_next_responsible_user_id,
      'next_responsible_name', NULLIF(pg_catalog.btrim(COALESCE(p_next_responsible_name, '')), ''),
      'due_date', p_due_date,
      'note', v_note
    )),
    pg_catalog.now()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.transition_process_stage(uuid,uuid,text,text,uuid,text,date,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transition_process_stage(uuid,uuid,text,text,uuid,text,date,text)
  TO authenticated;

-- Guarda de transição: mesmo salto de não aplicáveis para escrita direta,
-- conclusão intacta e modalidade imutável após a criação (trocar modalidade
-- com checklist semeado apagaria o sentido do roteiro e do histórico).
CREATE OR REPLACE FUNCTION public.fn_guard_procurement_process_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_stages text[] := ARRAY[
    'planejamento','estudos','objeto','pesquisa','parecer',
    'conclusao','publicacao','julgamento','assinatura','fiscalizacao'
  ];
  v_route text[];
  v_old_position integer;
  v_new_position integer;
  v_route_old integer;
  v_route_new integer;
  v_legado boolean;
BEGIN
  IF OLD.status = 'concluido'
     AND (NEW.stage IS DISTINCT FROM OLD.stage OR NEW.status IS DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'Um processo concluído não pode ser reaberto nem ter sua etapa alterada.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'A identidade e a Secretaria vinculada ao processo não podem ser alteradas.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.modality IS DISTINCT FROM OLD.modality THEN
    RAISE EXCEPTION 'A modalidade não pode ser alterada após a criação do processo.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.stage IS DISTINCT FROM OLD.stage THEN
    v_route := public.process_route_stages(OLD.modality);
    v_legado := EXISTS (
      SELECT 1
      FROM public.process_items i
      WHERE i.tenant_id = OLD.tenant_id
        AND i.process_id = OLD.id
        AND NOT (i.stage = ANY (v_route))
    );
    v_old_position := pg_catalog.array_position(v_stages, OLD.stage);
    v_new_position := pg_catalog.array_position(v_stages, NEW.stage);
    v_route_old := pg_catalog.array_position(v_route, OLD.stage);
    v_route_new := pg_catalog.array_position(v_route, NEW.stage);

    IF v_old_position IS NULL OR v_new_position IS NULL
       OR NOT (
         pg_catalog.abs(v_new_position - v_old_position) = 1
         OR (
           NOT v_legado
           AND v_route_old IS NOT NULL AND v_route_new IS NOT NULL
           AND pg_catalog.abs(v_route_new - v_route_old) = 1
         )
       ) THEN
      RAISE EXCEPTION 'O processo deve avançar ou retornar uma etapa por vez no roteiro da modalidade.'
        USING ERRCODE = '23514';
    END IF;

    IF v_new_position > v_old_position
       AND EXISTS (
         SELECT 1
         FROM public.process_items i
         WHERE i.tenant_id = OLD.tenant_id
           AND i.process_id = OLD.id
           AND i.stage = OLD.stage
           AND i.is_done = false
       ) THEN
      RAISE EXCEPTION 'Conclua todos os itens da etapa atual antes de avançar.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.status = 'concluido' AND OLD.status IS DISTINCT FROM 'concluido' THEN
    IF NEW.stage <> 'fiscalizacao' THEN
      RAISE EXCEPTION 'O processo só pode ser concluído após a etapa de fiscalização e execução.'
        USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.process_items i
      WHERE i.tenant_id = OLD.tenant_id
        AND i.process_id = OLD.id
        AND i.is_done = false
    ) THEN
      RAISE EXCEPTION 'Conclua todos os itens do checklist antes de finalizar o processo.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_guard_procurement_process_transition()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_guard_procurement_process_transition
  ON public.procurement_processes;
CREATE TRIGGER trg_guard_procurement_process_transition
  BEFORE UPDATE OF tenant_id, stage, status, modality
  ON public.procurement_processes
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_procurement_process_transition();

COMMENT ON FUNCTION public.process_route_stages(text) IS
  'Etapas aplicáveis do roteiro de workflow por modalidade de contratação.';
COMMENT ON TRIGGER trg_guard_procurement_process_transition
  ON public.procurement_processes IS
  'Impede salto fora do roteiro da modalidade, troca de modalidade e conclusão com checklist pendente.';

COMMIT;
