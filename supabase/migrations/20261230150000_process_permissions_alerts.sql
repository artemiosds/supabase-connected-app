-- Fase 5 do workflow de Processos: papéis e gestão da equipe.
--
-- Permissões próprias de processo, separadas de documentos, no padrão
-- modulo:acao das permissões de contratos (20261229140000):
--   processes:create     <- documents:create (criar demanda/processo)
--   processes:transition <- documents:update (tramitar etapa, devolver,
--                           concluir, registrar publicação e exceção)
--   processes:opinion    <- documents:update (sair da etapa de parecer e
--                           concluir itens do checklist dessa etapa)
--   processes:authorize  <- documents:update (sair de autorização e de
--                           julgamento/homologação, registrar vencedor/valor)
-- Backfill por equivalência: quem hoje opera continua operando, nenhum
-- papel ganha ato novo e nenhum perde. Restringir depois (ex.: só o
-- jurídico emite parecer) é decisão do administrador na tela de perfis,
-- sem migration. Administrador recebe todas.
-- Autorização final é do banco: guard de inserção, guard de transição/
-- conclusão por etapa, trigger de checklist por etapa e RPCs recriadas
-- com a permissão própria. A tela só esconde/desabilita com motivo.
-- Antes desta migration o front degrada para documents:* e avisa na tela
-- que a segregação ainda não vale — sem fingir segregação.
--
-- Alertas: etapa recebida e processo parado já tinham e-mail pela outbox
-- operacional (operational_email_events, kinds stage/idle, processada por
-- send-expiry-notifications). Esta migration só acrescenta os kinds
-- process_due (prazo vencendo/atrasado ao responsável, 1x/dia por etapa)
-- e process_escalation (gestor/admin, 1x/semana: atrasado há 7+ dias,
-- parado há 16+ dias ou sem responsável), enfileirados por
-- queue_process_alert_emails() chamada pelo job existente. Deduplicação
-- pela unicidade já existente da outbox. Régua em tela:
-- src/lib/process-team.ts. Sem esta migration + função publicada, os
-- e-mails novos não são prometidos; o alerta em tela funciona sem ela.
--
-- DOWN (manual, somente após backup; restaura o comportamento anterior):
--   1) DROP TRIGGER trg_process_permission_insert ON public.procurement_processes;
--      DROP TRIGGER trg_process_permission_transition ON public.procurement_processes;
--      DROP TRIGGER trg_process_item_permission ON public.process_items;
--      DROP FUNCTION public.fn_guard_process_permission_insert();
--      DROP FUNCTION public.fn_guard_process_permission_transition();
--      DROP FUNCTION public.fn_guard_process_item_permission();
--      DROP FUNCTION public.process_permission_for_stage(text);
--   2) Recriar create_procurement_process_with_checklist (20261230130000),
--      transition_process_stage, record_process_publication,
--      record_process_result e register_process_stage_exception
--      (20261230140000) com documents:create/documents:update;
--   3) DROP FUNCTION public.get_process_capabilities(uuid);
--   4) DROP FUNCTION public.queue_process_alert_emails();
--      DELETE FROM public.operational_email_events
--        WHERE kind IN ('process_due','process_escalation');
--      Restaurar o CHECK de kind para ('manager','inspector','stage','idle');
--   5) DELETE FROM public.tenant_role_permissions WHERE permission_id IN
--        (SELECT id FROM public.permissions WHERE code IN
--          ('processes:create','processes:transition',
--           'processes:opinion','processes:authorize'));
--      DELETE FROM public.permissions WHERE code IN (idem);
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

-- 1) Catálogo das permissões novas.
INSERT INTO public.permissions (code, name, description, module) VALUES
  ('processes:create', 'Criar demanda', 'Criar demanda/processo de contratação (DFD)', 'processes'),
  ('processes:transition', 'Tramitar etapa', 'Avançar, devolver e concluir etapas do processo', 'processes'),
  ('processes:opinion', 'Emitir parecer', 'Concluir a etapa de parecer jurídico do processo', 'processes'),
  ('processes:authorize', 'Autorizar e homologar', 'Autorizar, homologar e registrar vencedor/valor do processo', 'processes')
ON CONFLICT (code) DO NOTHING;

-- 2) Backfill por equivalência, sem excesso e sem perda.
ALTER TABLE public.tenant_role_permissions DISABLE TRIGGER trg_role_permissions_protect_admin;

INSERT INTO public.tenant_role_permissions (role_id, permission_id)
SELECT rp.role_id, nova.id
FROM public.tenant_role_permissions rp
JOIN public.permissions antiga ON antiga.id = rp.permission_id
JOIN public.permissions nova ON nova.code = CASE antiga.code
  WHEN 'documents:create' THEN 'processes:create'
  WHEN 'documents:update' THEN 'processes:transition'
END
WHERE antiga.code IN ('documents:create', 'documents:update')
ON CONFLICT DO NOTHING;

INSERT INTO public.tenant_role_permissions (role_id, permission_id)
SELECT rp.role_id, nova.id
FROM public.tenant_role_permissions rp
JOIN public.permissions antiga ON antiga.id = rp.permission_id
JOIN public.permissions nova ON nova.code IN ('processes:opinion', 'processes:authorize')
WHERE antiga.code = 'documents:update'
ON CONFLICT DO NOTHING;

INSERT INTO public.tenant_role_permissions (role_id, permission_id)
SELECT tr.id, p.id
FROM public.tenant_roles tr
CROSS JOIN public.permissions p
WHERE tr.is_system = true AND tr.slug = 'admin'
  AND p.code IN ('processes:create', 'processes:transition',
                 'processes:opinion', 'processes:authorize')
ON CONFLICT DO NOTHING;

ALTER TABLE public.tenant_role_permissions ENABLE TRIGGER trg_role_permissions_protect_admin;

-- 3) Capacidades para a tela (só UX; autorização final é guard/RPC).
CREATE OR REPLACE FUNCTION public.get_process_capabilities(p_tenant_id uuid)
RETURNS TABLE(
  can_create boolean,
  can_transition boolean,
  can_opinion boolean,
  can_authorize boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT app_auth.has_tenant_data_permission(p_tenant_id, 'processes:create'),
         app_auth.has_tenant_data_permission(p_tenant_id, 'processes:transition'),
         app_auth.has_tenant_data_permission(p_tenant_id, 'processes:opinion'),
         app_auth.has_tenant_data_permission(p_tenant_id, 'processes:authorize');
$function$;
REVOKE ALL ON FUNCTION public.get_process_capabilities(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_process_capabilities(uuid) TO authenticated;

-- 4) Permissão exigida para sair de cada etapa (mesma regra do front,
-- src/lib/process-permissions.ts).
CREATE OR REPLACE FUNCTION public.process_permission_for_stage(p_stage text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE p_stage
    WHEN 'parecer' THEN 'processes:opinion'
    WHEN 'conclusao' THEN 'processes:authorize'
    WHEN 'julgamento' THEN 'processes:authorize'
    ELSE 'processes:transition'
  END;
$function$;
REVOKE ALL ON FUNCTION public.process_permission_for_stage(text) FROM PUBLIC, anon, authenticated;

-- 5) Guard de criação: cobre RPC, PCA e inserção direta. service_role e
-- rotinas internas sem auth.uid() não são barradas aqui (RLS já negou
-- cliente sem permissão de escrita).
CREATE OR REPLACE FUNCTION public.fn_guard_process_permission_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL
     AND NOT app_auth.has_tenant_data_permission(NEW.tenant_id, 'processes:create') THEN
    RAISE EXCEPTION 'Seu perfil não possui a permissão de criar demanda nesta Secretaria.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_guard_process_permission_insert() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_process_permission_insert ON public.procurement_processes;
CREATE TRIGGER trg_process_permission_insert
  BEFORE INSERT ON public.procurement_processes
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_process_permission_insert();

-- 6) Guard de transição/conclusão por etapa, mesmo por escrita direta.
-- Devolução (etapa anterior no roteiro) pede processes:transition; avanço
-- pede a permissão da etapa de origem; conclusão pede transition.
CREATE OR REPLACE FUNCTION public.fn_guard_process_permission_transition()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_rota text[] := public.process_route_stages(NEW.modality);
  v_origem int;
  v_destino int;
  v_codigo text;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.status = 'concluido' AND OLD.status IS DISTINCT FROM 'concluido' THEN
    v_codigo := 'processes:transition';
  ELSIF NEW.stage IS DISTINCT FROM OLD.stage THEN
    v_origem := pg_catalog.array_position(v_rota, OLD.stage);
    v_destino := pg_catalog.array_position(v_rota, NEW.stage);
    IF v_origem IS NOT NULL AND v_destino IS NOT NULL AND v_destino < v_origem THEN
      v_codigo := 'processes:transition';
    ELSE
      v_codigo := public.process_permission_for_stage(OLD.stage);
    END IF;
  ELSE
    RETURN NEW;
  END IF;
  IF NOT app_auth.has_tenant_data_permission(NEW.tenant_id, v_codigo) THEN
    RAISE EXCEPTION 'Seu perfil não possui a permissão exigida para este ato do processo (%).', v_codigo
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_guard_process_permission_transition() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_process_permission_transition ON public.procurement_processes;
CREATE TRIGGER trg_process_permission_transition
  BEFORE UPDATE OF stage, status ON public.procurement_processes
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_process_permission_transition();

-- 7) Checklist: concluir/reabrir item pede a permissão da etapa do item.
CREATE OR REPLACE FUNCTION public.fn_guard_process_item_permission()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE v_codigo text;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NEW.is_done IS NOT DISTINCT FROM OLD.is_done THEN
    RETURN NEW;
  END IF;
  v_codigo := public.process_permission_for_stage(NEW.stage);
  IF NOT app_auth.has_tenant_data_permission(NEW.tenant_id, v_codigo) THEN
    RAISE EXCEPTION 'Seu perfil não possui a permissão exigida para concluir item desta etapa (%).', v_codigo
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_guard_process_item_permission() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_process_item_permission ON public.process_items;
CREATE TRIGGER trg_process_item_permission
  BEFORE UPDATE OF is_done ON public.process_items
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_process_item_permission();

-- 8) Alertas novos na outbox operacional existente (sem duplicar os
-- kinds stage/idle de etapa recebida e processo parado).
DO $kind_check$
DECLARE v_nome text;
BEGIN
  SELECT conname INTO v_nome
  FROM pg_catalog.pg_constraint
  WHERE conrelid = 'public.operational_email_events'::regclass
    AND contype = 'c'
    AND pg_catalog.pg_get_constraintdef(oid) LIKE '%kind%';
  IF v_nome IS NOT NULL THEN
    EXECUTE pg_catalog.format(
      'ALTER TABLE public.operational_email_events DROP CONSTRAINT %I', v_nome);
  END IF;
  ALTER TABLE public.operational_email_events
    ADD CONSTRAINT operational_email_events_kind_check
    CHECK (kind IN ('manager', 'inspector', 'stage', 'idle',
                    'process_due', 'process_escalation'));
END;
$kind_check$;

-- Enfileira prazo (diário) e escalonamento (semanal, segunda) de
-- processos. Responsável atual = item pendente da etapa atual, senão
-- responsável geral. Prazo atual idem. Parado = última movimentação
-- conhecida (processo ou checklist) há 16+ dias para escalonar.
CREATE OR REPLACE FUNCTION public.queue_process_alert_emails()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje date := (pg_catalog.now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_semana date := pg_catalog.date_trunc('week', pg_catalog.now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  INSERT INTO public.operational_email_events
    (tenant_id, kind, entity_id, stage, recipient, event_day, status, reason)
  SELECT p.tenant_id, 'process_due', p.id, p.stage, atual.responsavel, v_hoje,
         CASE WHEN atual.responsavel IS NULL THEN 'skipped' ELSE 'pending' END,
         CASE WHEN atual.responsavel IS NULL THEN 'NO_ASSIGNEE' END
  FROM public.procurement_processes p
  CROSS JOIN LATERAL (
    SELECT COALESCE(
             (SELECT i.responsible_user_id FROM public.process_items i
              WHERE i.tenant_id = p.tenant_id AND i.process_id = p.id
                AND i.stage = p.stage AND NOT i.is_done
                AND i.responsible_user_id IS NOT NULL
              ORDER BY i.created_at LIMIT 1),
             p.responsible_user_id) AS responsavel,
           COALESCE(
             (SELECT i.due_date FROM public.process_items i
              WHERE i.tenant_id = p.tenant_id AND i.process_id = p.id
                AND i.stage = p.stage AND NOT i.is_done
                AND i.due_date IS NOT NULL
              ORDER BY i.due_date LIMIT 1),
             p.due_date) AS prazo
  ) atual
  WHERE p.status = 'em_andamento'
    AND atual.prazo IS NOT NULL
    AND atual.prazo <= v_hoje + 3
  ON CONFLICT DO NOTHING;

  INSERT INTO public.operational_email_events
    (tenant_id, kind, entity_id, stage, recipient, event_day, status, reason)
  SELECT p.tenant_id, 'process_escalation', p.id, '', gestor.user_id, v_semana,
         'pending', NULL
  FROM public.procurement_processes p
  CROSS JOIN LATERAL (
    SELECT COALESCE(
             (SELECT i.responsible_user_id FROM public.process_items i
              WHERE i.tenant_id = p.tenant_id AND i.process_id = p.id
                AND i.stage = p.stage AND NOT i.is_done
                AND i.responsible_user_id IS NOT NULL
              ORDER BY i.created_at LIMIT 1),
             p.responsible_user_id) AS responsavel,
           COALESCE(
             (SELECT i.due_date FROM public.process_items i
              WHERE i.tenant_id = p.tenant_id AND i.process_id = p.id
                AND i.stage = p.stage AND NOT i.is_done
                AND i.due_date IS NOT NULL
              ORDER BY i.due_date LIMIT 1),
             p.due_date) AS prazo,
           GREATEST(p.updated_at,
             COALESCE((SELECT pg_catalog.max(i.updated_at) FROM public.process_items i
                       WHERE i.tenant_id = p.tenant_id AND i.process_id = p.id),
                      p.updated_at)) AS ultima_atividade
  ) atual
  JOIN public.tenant_memberships m
    ON m.tenant_id = p.tenant_id AND m.status = 'active'
  JOIN public.membership_roles mr
    ON mr.membership_id = m.id AND mr.tenant_id = p.tenant_id
  JOIN public.tenant_roles tr
    ON tr.id = mr.role_id AND tr.tenant_id = p.tenant_id
   AND tr.slug IN ('manager', 'admin')
  CROSS JOIN LATERAL (SELECT m.user_id) gestor
  WHERE p.status = 'em_andamento'
    AND (atual.responsavel IS NULL
         OR (atual.prazo IS NOT NULL AND atual.prazo <= v_hoje - 7)
         OR atual.ultima_atividade <= pg_catalog.now() - pg_catalog.make_interval(days => 16))
  ON CONFLICT DO NOTHING;
END;
$function$;
REVOKE ALL ON FUNCTION public.queue_process_alert_emails() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_process_alert_emails() TO service_role;

-- 9) RPCs recriadas com a permissão própria (corpo idêntico ao vigente,
-- só a permissão muda; transition aceita qualquer ato e o guard da
-- seção 6 exige a permissão exata da etapa).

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
     OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'processes:create')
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

CREATE OR REPLACE FUNCTION public.record_process_publication(
  p_tenant_id uuid, p_process_id uuid, p_channel text, p_reference text, p_published_on date
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE v_actor uuid := (SELECT auth.uid());
BEGIN
  IF v_actor IS NULL OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'processes:transition')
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
  IF v_actor IS NULL OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'processes:authorize')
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
  IF v_actor IS NULL OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'processes:transition')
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
     OR NOT (app_auth.has_tenant_data_permission(p_tenant_id, 'processes:transition')
       OR app_auth.has_tenant_data_permission(p_tenant_id, 'processes:opinion')
       OR app_auth.has_tenant_data_permission(p_tenant_id, 'processes:authorize')) THEN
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

COMMIT;
