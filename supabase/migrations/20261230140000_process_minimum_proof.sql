-- Fase 4 do workflow de processos: prova mínima e fim ligado.
-- Publicação (canal/data), resultado (vencedor/escolhido + valor) e exceções
-- justificadas ficam registrados; o banco rejeita avanço sem prova ou sem
-- exceção. Legado já além do ponto não é punido: a trava só olha a etapa de
-- origem da passagem. Sem esta migration a tela degrada honestamente:
-- mostra o painel, avisa que nada é gravado e não finge trava.
-- DOWN (manual, somente após backup; perde registros de prova/exceções):
--   1. Recriar transition_process_stage e fn_guard_procurement_process_transition
--      da migration 20261230130000.
--   2. DROP FUNCTION IF EXISTS public.process_proof_blocker(uuid,uuid,text,text);
--   3. DROP FUNCTION IF EXISTS public.record_process_publication(uuid,uuid,text,text,date);
--   4. DROP FUNCTION IF EXISTS public.record_process_result(uuid,uuid,uuid,text,numeric,date,text);
--   5. DROP FUNCTION IF EXISTS public.register_process_stage_exception(uuid,uuid,text,text);
--   6. DROP TABLE IF EXISTS public.process_stage_exceptions;
--   7. ALTER TABLE public.procurement_processes DROP COLUMN IF EXISTS publication_channel,
--      DROP COLUMN IF EXISTS publication_reference, DROP COLUMN IF EXISTS publication_date,
--      DROP COLUMN IF EXISTS result_supplier_id, DROP COLUMN IF EXISTS result_supplier_name,
--      DROP COLUMN IF EXISTS result_value, DROP COLUMN IF EXISTS result_date,
--      DROP COLUMN IF EXISTS result_notes;
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

ALTER TABLE public.procurement_processes
  ADD COLUMN IF NOT EXISTS publication_channel text
    CHECK (publication_channel IS NULL OR publication_channel IN ('pncp','diario_oficial','portal_quadro','outro')),
  ADD COLUMN IF NOT EXISTS publication_reference text
    CHECK (publication_reference IS NULL OR length(btrim(publication_reference)) BETWEEN 1 AND 300),
  ADD COLUMN IF NOT EXISTS publication_date date,
  ADD COLUMN IF NOT EXISTS result_supplier_id uuid,
  ADD COLUMN IF NOT EXISTS result_supplier_name text
    CHECK (result_supplier_name IS NULL OR length(btrim(result_supplier_name)) BETWEEN 1 AND 300),
  ADD COLUMN IF NOT EXISTS result_value numeric(16,2)
    CHECK (result_value IS NULL OR result_value >= 0),
  ADD COLUMN IF NOT EXISTS result_date date,
  ADD COLUMN IF NOT EXISTS result_notes text
    CHECK (result_notes IS NULL OR length(result_notes) <= 2000);

DO $do$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'procurement_processes_result_supplier_fk'
  ) THEN
    ALTER TABLE public.procurement_processes
      ADD CONSTRAINT procurement_processes_result_supplier_fk
      FOREIGN KEY (tenant_id, result_supplier_id)
      REFERENCES public.suppliers(tenant_id, id) ON DELETE RESTRICT;
  END IF;
END;
$do$;

CREATE TABLE IF NOT EXISTS public.process_stage_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  process_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('publicacao','resultado','contrato','preco_aprovado','dotacao')),
  justification text NOT NULL CHECK (length(btrim(justification)) BETWEEN 10 AND 2000),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ux_process_stage_exceptions_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT process_stage_exceptions_process_fk
    FOREIGN KEY (tenant_id, process_id)
    REFERENCES public.procurement_processes(tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS ix_process_stage_exceptions_process
  ON public.process_stage_exceptions(tenant_id, process_id, created_at DESC);
ALTER TABLE public.process_stage_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.process_stage_exceptions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.process_stage_exceptions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.process_stage_exceptions TO authenticated;
DROP POLICY IF EXISTS process_stage_exceptions_read ON public.process_stage_exceptions;
CREATE POLICY process_stage_exceptions_read ON public.process_stage_exceptions
  FOR SELECT TO authenticated USING (
    app_auth.has_tenant_data_permission(tenant_id, 'documents:view')
    AND app_auth.is_tenant_in_good_standing(tenant_id)
    AND app_auth.is_tenant_module_enabled(tenant_id, 'processos')
  );

-- Bloqueio de prova ao sair da etapa; NULL = pode avançar.
CREATE OR REPLACE FUNCTION public.process_proof_blocker(
  p_tenant_id uuid, p_process_id uuid, p_from_stage text, p_to_stage text
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_process public.procurement_processes%ROWTYPE;
  v_sem_preco int;
BEGIN
  SELECT * INTO v_process FROM public.procurement_processes
  WHERE tenant_id = p_tenant_id AND id = p_process_id;
  IF NOT FOUND THEN RETURN 'Processo não encontrado.'; END IF;

  IF p_from_stage = 'pesquisa'
     AND NOT EXISTS (SELECT 1 FROM public.process_stage_exceptions
       WHERE tenant_id = p_tenant_id AND process_id = p_process_id AND kind = 'preco_aprovado') THEN
    SELECT count(*) INTO v_sem_preco
    FROM public.procurement_items i
    WHERE i.tenant_id = p_tenant_id AND i.process_id = p_process_id AND i.is_active
      AND NOT EXISTS (
        SELECT 1 FROM public.procurement_price_approvals a
        WHERE a.tenant_id = p_tenant_id AND a.process_id = p_process_id
          AND a.procurement_item_id = i.id AND a.status = 'approved'
      );
    IF v_sem_preco > 0 THEN
      RETURN 'Há ' || v_sem_preco || ' item(ns) sem preço aprovado. Aprove os preços ou registre uma exceção justificada.';
    END IF;
  END IF;

  IF p_from_stage = 'conclusao'
     AND NOT EXISTS (SELECT 1 FROM public.procurement_budget_allocations
       WHERE tenant_id = p_tenant_id AND process_id = p_process_id)
     AND NOT EXISTS (SELECT 1 FROM public.process_stage_exceptions
       WHERE tenant_id = p_tenant_id AND process_id = p_process_id AND kind = 'dotacao') THEN
    RETURN 'Nenhuma dotação orçamentária vinculada. Vincule a dotação ou registre uma exceção justificada.';
  END IF;

  IF p_from_stage = 'publicacao'
     AND (v_process.publication_channel IS NULL OR v_process.publication_date IS NULL)
     AND NOT EXISTS (SELECT 1 FROM public.process_stage_exceptions
       WHERE tenant_id = p_tenant_id AND process_id = p_process_id AND kind = 'publicacao') THEN
    RETURN 'Registre onde e quando foi publicado (canal e data) ou registre uma exceção justificada antes de avançar.';
  END IF;

  IF p_to_stage = 'assinatura'
     AND ((v_process.result_supplier_id IS NULL AND NULLIF(btrim(COALESCE(v_process.result_supplier_name, '')), '') IS NULL)
          OR v_process.result_value IS NULL)
     AND NOT EXISTS (SELECT 1 FROM public.process_stage_exceptions
       WHERE tenant_id = p_tenant_id AND process_id = p_process_id AND kind = 'resultado') THEN
    RETURN 'Registre o fornecedor vencedor/escolhido e o valor homologado/final ou registre uma exceção justificada antes de contratar.';
  END IF;

  IF p_from_stage = 'assinatura' AND p_to_stage = 'fiscalizacao'
     AND NOT EXISTS (SELECT 1 FROM public.contracts
       WHERE tenant_id = p_tenant_id AND process_id = p_process_id AND status <> 'arquivado')
     AND NOT EXISTS (SELECT 1 FROM public.process_stage_exceptions
       WHERE tenant_id = p_tenant_id AND process_id = p_process_id AND kind = 'contrato') THEN
    RETURN 'Vincule ou crie o contrato/ata a partir do processo, ou registre uma exceção justificada, antes de fiscalizar.';
  END IF;

  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.process_proof_blocker(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_process_publication(
  p_tenant_id uuid, p_process_id uuid, p_channel text, p_reference text, p_published_on date
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE v_actor uuid := (SELECT auth.uid());
BEGIN
  IF v_actor IS NULL OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:update')
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'processos') THEN
    RAISE EXCEPTION 'Sem permissão para registrar a publicação nesta Secretaria.';
  END IF;
  IF p_channel NOT IN ('pncp','diario_oficial','portal_quadro','outro') OR p_published_on IS NULL THEN
    RAISE EXCEPTION 'Informe o canal e a data da publicação.';
  END IF;
  UPDATE public.procurement_processes
  SET publication_channel = p_channel,
      publication_reference = NULLIF(btrim(COALESCE(p_reference, '')), ''),
      publication_date = p_published_on,
      updated_by = v_actor
  WHERE tenant_id = p_tenant_id AND id = p_process_id AND status <> 'arquivado';
  IF NOT FOUND THEN RAISE EXCEPTION 'Processo não encontrado nesta Secretaria.'; END IF;
  INSERT INTO public.audit_events(tenant_id, actor_id, action, entity, entity_id, details, created_at)
  VALUES (p_tenant_id, v_actor, 'process.publication_recorded', 'procurement_processes',
    p_process_id::text,
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'channel', p_channel, 'reference', NULLIF(btrim(COALESCE(p_reference, '')), ''),
      'published_on', p_published_on)),
    pg_catalog.now());
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_process_result(
  p_tenant_id uuid, p_process_id uuid, p_supplier_id uuid, p_supplier_name text,
  p_value numeric, p_result_on date, p_notes text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE v_actor uuid := (SELECT auth.uid()); v_name text := NULLIF(btrim(COALESCE(p_supplier_name, '')), '');
BEGIN
  IF v_actor IS NULL OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:update')
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'processos') THEN
    RAISE EXCEPTION 'Sem permissão para registrar o resultado nesta Secretaria.';
  END IF;
  IF (p_supplier_id IS NULL AND v_name IS NULL) OR p_value IS NULL OR p_value < 0 THEN
    RAISE EXCEPTION 'Informe o fornecedor vencedor/escolhido e o valor homologado/final.';
  END IF;
  IF p_supplier_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(btrim(trade_name), ''), legal_name) INTO v_name
    FROM public.suppliers WHERE tenant_id = p_tenant_id AND id = p_supplier_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Fornecedor não encontrado nesta Secretaria.'; END IF;
  END IF;
  UPDATE public.procurement_processes
  SET result_supplier_id = p_supplier_id, result_supplier_name = v_name,
      result_value = p_value, result_date = p_result_on,
      result_notes = NULLIF(btrim(COALESCE(p_notes, '')), ''),
      updated_by = v_actor
  WHERE tenant_id = p_tenant_id AND id = p_process_id AND status <> 'arquivado';
  IF NOT FOUND THEN RAISE EXCEPTION 'Processo não encontrado nesta Secretaria.'; END IF;
  INSERT INTO public.audit_events(tenant_id, actor_id, action, entity, entity_id, details, created_at)
  VALUES (p_tenant_id, v_actor, 'process.result_recorded', 'procurement_processes',
    p_process_id::text,
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'supplier_id', p_supplier_id, 'supplier_name', v_name, 'value', p_value,
      'result_on', p_result_on)),
    pg_catalog.now());
END;
$function$;

CREATE OR REPLACE FUNCTION public.register_process_stage_exception(
  p_tenant_id uuid, p_process_id uuid, p_kind text, p_justification text
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE v_actor uuid := (SELECT auth.uid()); v_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:update')
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'processos') THEN
    RAISE EXCEPTION 'Sem permissão para registrar exceção nesta Secretaria.';
  END IF;
  IF p_kind NOT IN ('publicacao','resultado','contrato','preco_aprovado','dotacao')
     OR length(btrim(COALESCE(p_justification, ''))) NOT BETWEEN 10 AND 2000 THEN
    RAISE EXCEPTION 'Informe o tipo e uma justificativa de 10 a 2000 caracteres.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.procurement_processes
    WHERE tenant_id = p_tenant_id AND id = p_process_id AND status <> 'arquivado') THEN
    RAISE EXCEPTION 'Processo não encontrado nesta Secretaria.';
  END IF;
  INSERT INTO public.process_stage_exceptions(tenant_id, process_id, kind, justification, created_by)
  VALUES (p_tenant_id, p_process_id, p_kind, btrim(p_justification), v_actor)
  RETURNING id INTO v_id;
  INSERT INTO public.audit_events(tenant_id, actor_id, action, entity, entity_id, details, created_at)
  VALUES (p_tenant_id, v_actor, 'process.stage_exception', 'procurement_processes',
    p_process_id::text,
    pg_catalog.jsonb_build_object('kind', p_kind, 'justification', btrim(p_justification)),
    pg_catalog.now());
  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_process_publication(uuid,uuid,text,text,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_process_publication(uuid,uuid,text,text,date) TO authenticated;
REVOKE ALL ON FUNCTION public.record_process_result(uuid,uuid,uuid,text,numeric,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_process_result(uuid,uuid,uuid,text,numeric,date,text) TO authenticated;
REVOKE ALL ON FUNCTION public.register_process_stage_exception(uuid,uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_process_stage_exception(uuid,uuid,text,text) TO authenticated;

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
  IF v_avanco THEN
    DECLARE v_bloqueio text := public.process_proof_blocker(p_tenant_id, p_process_id, p_from_stage, p_to_stage);
    BEGIN
      IF v_bloqueio IS NOT NULL THEN RAISE EXCEPTION '%', v_bloqueio; END IF;
    END;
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

    IF v_new_position > v_old_position THEN
      DECLARE v_bloqueio text := public.process_proof_blocker(OLD.tenant_id, OLD.id, OLD.stage, NEW.stage);
      BEGIN
        IF v_bloqueio IS NOT NULL THEN
          RAISE EXCEPTION '%', v_bloqueio USING ERRCODE = '23514';
        END IF;
      END;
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
