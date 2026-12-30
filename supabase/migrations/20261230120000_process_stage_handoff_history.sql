-- Fase 2 do workflow de processos: passagem de etapa registrada.
-- Sem esta migration a tela degrada: avança/devolve pela atualização atual e
-- avisa que nota/motivo ainda não ficam gravados no histórico.
-- DOWN (manual, somente após backup; perde só a RPC, histórico já gravado fica):
--   DROP FUNCTION IF EXISTS public.transition_process_stage(uuid,uuid,text,text,uuid,text,date,text);
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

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
  v_from_idx int;
  v_to_idx int;
  v_note text := NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), '');
BEGIN
  IF v_actor IS NULL
     OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:update') THEN
    RAISE EXCEPTION 'Sem permissão para tramitar processos nesta Secretaria.';
  END IF;
  v_from_idx := pg_catalog.array_position(v_stages, p_from_stage);
  v_to_idx := pg_catalog.array_position(v_stages, p_to_stage);
  IF v_from_idx IS NULL OR v_to_idx IS NULL OR pg_catalog.abs(v_to_idx - v_from_idx) <> 1 THEN
    RAISE EXCEPTION 'A passagem precisa ser para a etapa vizinha.';
  END IF;
  IF v_to_idx < v_from_idx AND v_note IS NULL THEN
    RAISE EXCEPTION 'Informe o motivo da devolução.';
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
  IF v_to_idx > v_from_idx AND EXISTS (
    SELECT 1 FROM public.process_items
    WHERE tenant_id = p_tenant_id AND process_id = p_process_id
      AND stage = p_from_stage AND NOT is_done
  ) THEN
    RAISE EXCEPTION 'Conclua os itens pendentes da etapa atual antes de avançar.';
  END IF;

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
    CASE WHEN v_to_idx > v_from_idx THEN 'process.stage_advanced' ELSE 'process.stage_returned' END,
    'procurement_processes', p_process_id::text,
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'from_stage', p_from_stage,
      'to_stage', p_to_stage,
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

COMMIT;
