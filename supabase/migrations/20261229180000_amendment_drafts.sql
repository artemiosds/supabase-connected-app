-- Fase 7 das prioridades: aditivo em elaboração (rascunho editável,
-- formalizado imutável, cancelado/descartado com soft delete e registro)
-- e aditivo composto (vários efeitos no mesmo documento, aplicados só na
-- formalização).
--
-- Modelo:
--   * status: 'rascunho' | 'formalizado' | 'cancelado'. Legado entra
--     'formalizado' (default + backfill de formalized_at/by), preservando
--     aditivos formalizados existentes e a imutabilidade deles.
--   * effects (jsonb): [{kind, value_change, new_end_date}] com kind em
--     prorrogacao/reajuste/acrescimo/supressao, um por espécie. Rascunho
--     pode ter efeito parcial (valor/data nulos) e mantém os campos
--     oficiais zerados (value_change = 0, new_end_date nulo): nada entra
--     em saldo, limites, relatórios, qualidade ou linha do tempo oficial
--     antes de formalizar. Na formalização, kind/value_change/
--     new_end_date passam a espelhar os efeitos aplicados.
--   * signed_at vira anulável (rascunho pode não ter assinatura ainda);
--     formalizar exige data válida não futura.
--   * Número único por contrato entre não cancelados: rascunho reserva o
--     número, descartado libera, formalizado nunca reutiliza.
--   * Formalizar/cancelar exigem amendments:update (Fase 2); se o código
--     ainda não existe no catálogo (Fase 2 não aplicada), vale a
--     equivalência anterior documents:update. Criar/editar rascunho segue
--     as policies vigentes (amendments:create/update pós-Fase 2).
--   * Minuta vinculada pode nascer do rascunho ou do formalizado (vínculo
--     e unicidade da minuta ativa intactos); aditivo cancelado não gera
--     minuta nova.
--   * Sem esta migration, o front degrada: leitura legada marca tudo
--     formalizado e o registro formalizado atual continua funcionando.
--
-- DOWN (manual, somente após backup e exportar rascunhos/cancelados —
-- o DOWN apaga o estado em elaboração):
--   DROP FUNCTION public.cancel_contract_amendment_draft(uuid,uuid,text);
--   DROP FUNCTION public.formalize_contract_amendment(uuid,uuid,date,boolean,boolean);
--   DROP TRIGGER IF EXISTS trg_generated_documents_amendment_not_cancelled
--     ON public.generated_documents;
--   DROP FUNCTION IF EXISTS public.fn_guard_amendment_not_cancelled();
--   DROP TRIGGER trg_contract_amendments_deny_mutation ON public.contract_amendments;
--   DELETE FROM public.contract_amendments WHERE status <> 'formalizado';
--   DROP FUNCTION public.fn_validate_amendment_effects(jsonb);
--   DROP FUNCTION public.fn_amendment_update_permission(uuid);
--   -- composto formalizado não cabe no modelo antigo: exige decisão manual
--   -- (desmembrar em termos) antes de seguir; sem composto, continuar:
--   DROP TRIGGER trg_apply_contract_amendment ON public.contract_amendments;
--   CREATE TRIGGER trg_apply_contract_amendment AFTER INSERT
--     ON public.contract_amendments FOR EACH ROW
--     EXECUTE FUNCTION public.fn_apply_contract_amendment();
--   -- recriar fn_apply_contract_amendment e fn_deny_contract_amendment_mutation
--   -- a partir de 20261126160000_contracts_balances_and_renewals_hardening.sql;
--   DROP INDEX public.ux_amendment_number_active;
--   ALTER TABLE public.contract_amendments
--     ADD CONSTRAINT uq_amendment_number UNIQUE (contract_id, number);
--   ALTER TABLE public.contract_amendments
--     DROP CONSTRAINT contract_amendments_kind_check,
--     ADD CONSTRAINT contract_amendments_kind_check CHECK (kind IN
--       ('prorrogacao','acrescimo','supressao','reajuste','apostilamento','outro'));
--   UPDATE public.contract_amendments SET signed_at = created_at::date
--     WHERE signed_at IS NULL;
--   ALTER TABLE public.contract_amendments ALTER COLUMN signed_at SET NOT NULL;
--   DROP INDEX public.ix_amend_contract_status;
--   ALTER TABLE public.contract_amendments
--     DROP COLUMN status, DROP COLUMN effects,
--     DROP COLUMN formalized_at, DROP COLUMN formalized_by,
--     DROP COLUMN cancelled_at, DROP COLUMN cancelled_by,
--     DROP COLUMN cancellation_reason;
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

-- 1) Estado, efeitos e registro de formalização/cancelamento.
ALTER TABLE public.contract_amendments
  ADD COLUMN status text NOT NULL DEFAULT 'formalizado',
  ADD COLUMN effects jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN formalized_at timestamptz,
  ADD COLUMN formalized_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN cancelled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN cancellation_reason text;

-- O gatilho antigo nega qualquer UPDATE; o backfill do legado roda sem ele
-- e o substituto (item 3) é criado em seguida, na mesma transação.
DROP TRIGGER IF EXISTS trg_contract_amendments_deny_mutation
  ON public.contract_amendments;

UPDATE public.contract_amendments
SET formalized_at = created_at,
    formalized_by = created_by
WHERE status = 'formalizado';

ALTER TABLE public.contract_amendments
  ALTER COLUMN signed_at DROP NOT NULL,
  DROP CONSTRAINT IF EXISTS contract_amendments_kind_check,
  ADD CONSTRAINT contract_amendments_kind_check CHECK (kind IN
    ('prorrogacao','acrescimo','supressao','reajuste','apostilamento','outro','composto')),
  ADD CONSTRAINT contract_amendments_status_check CHECK
    (status IN ('rascunho','formalizado','cancelado')),
  ADD CONSTRAINT contract_amendments_effects_check CHECK
    (pg_catalog.jsonb_typeof(effects) = 'array'
     AND pg_catalog.jsonb_array_length(effects) <= 4),
  ADD CONSTRAINT contract_amendments_state_fields_check CHECK (
    (status = 'rascunho'
      AND formalized_at IS NULL AND formalized_by IS NULL
      AND cancelled_at IS NULL AND cancelled_by IS NULL
      AND cancellation_reason IS NULL
      AND value_change = 0 AND new_end_date IS NULL)
    OR (status = 'formalizado'
      AND formalized_at IS NOT NULL AND formalized_by IS NOT NULL
      AND cancelled_at IS NULL AND cancelled_by IS NULL
      AND cancellation_reason IS NULL
      AND signed_at IS NOT NULL)
    OR (status = 'cancelado'
      AND formalized_at IS NULL AND formalized_by IS NULL
      AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL
      AND pg_catalog.char_length(pg_catalog.btrim(cancellation_reason)) BETWEEN 3 AND 500
      AND value_change = 0 AND new_end_date IS NULL)
  );

ALTER TABLE public.contract_amendments
  DROP CONSTRAINT IF EXISTS uq_amendment_number;
CREATE UNIQUE INDEX ux_amendment_number_active
  ON public.contract_amendments (contract_id, number)
  WHERE status <> 'cancelado';
CREATE INDEX ix_amend_contract_status
  ON public.contract_amendments (tenant_id, contract_id, status, created_at DESC);

-- 2) Estrutura dos efeitos (parcial permitido; espécie repetida, não).
CREATE OR REPLACE FUNCTION public.fn_validate_amendment_effects(p_effects jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_effect jsonb;
  v_kinds text[] := ARRAY[]::text[];
  v_kind text;
  v_value text;
  v_date text;
BEGIN
  IF pg_catalog.jsonb_typeof(p_effects) <> 'array'
     OR pg_catalog.jsonb_array_length(p_effects) > 4 THEN
    RAISE EXCEPTION 'Efeitos do aditivo devem ser uma lista de até 4 efeitos.';
  END IF;
  FOR v_effect IN SELECT value FROM pg_catalog.jsonb_array_elements(p_effects) LOOP
    IF pg_catalog.jsonb_typeof(v_effect) <> 'object' THEN
      RAISE EXCEPTION 'Cada efeito do aditivo deve ser um objeto.';
    END IF;
    v_kind := v_effect ->> 'kind';
    IF v_kind IS NULL OR v_kind NOT IN ('prorrogacao','reajuste','acrescimo','supressao') THEN
      RAISE EXCEPTION 'Espécie de efeito de aditivo inválida.';
    END IF;
    IF v_kind = ANY (v_kinds) THEN
      RAISE EXCEPTION 'Cada efeito pode aparecer uma única vez no mesmo aditivo.';
    END IF;
    v_kinds := pg_catalog.array_append(v_kinds, v_kind);
    v_value := v_effect ->> 'value_change';
    IF v_value IS NOT NULL THEN
      BEGIN
        PERFORM v_value::numeric;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'Valor de efeito de aditivo inválido.';
      END;
    END IF;
    v_date := v_effect ->> 'new_end_date';
    IF v_date IS NOT NULL THEN
      BEGIN
        PERFORM v_date::date;
      EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
        RAISE EXCEPTION 'Nova data final do efeito de prorrogação inválida.';
      END;
    END IF;
  END LOOP;
END;
$function$;
-- Chamada pelo gatilho de guarda na sessão do usuário: authenticated precisa
-- executar; a função só valida formato, sem ler dados.
REVOKE ALL ON FUNCTION public.fn_validate_amendment_effects(jsonb)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_validate_amendment_effects(jsonb)
  TO authenticated, service_role;

-- 3) Imutabilidade seletiva: formalizado/cancelado não mudam; rascunho
-- edita, formaliza ou descarta. DELETE físico continua negado (soft delete).
CREATE OR REPLACE FUNCTION public.fn_deny_contract_amendment_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Termos aditivos não podem ser excluídos; descarte o rascunho com cancelamento registrado.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM public.fn_validate_amendment_effects(NEW.effects);

  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'cancelado' THEN
      RAISE EXCEPTION 'Aditivo nasce em elaboração ou formalizado; cancelamento é descarte de rascunho.';
    END IF;
    IF NEW.status = 'formalizado' THEN
      NEW.formalized_at := COALESCE(NEW.formalized_at, pg_catalog.now());
      NEW.formalized_by := COALESCE(NEW.formalized_by, NEW.updated_by);
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status <> 'rascunho' THEN
    RAISE EXCEPTION 'Termos aditivos formalizados não podem ser editados ou excluídos; registre um novo termo para retificação.'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.contract_id IS DISTINCT FROM OLD.contract_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'A identidade e o vínculo do aditivo em elaboração são imutáveis.';
  END IF;
  IF NEW.status = 'formalizado' THEN
    -- Formalizar é só pela RPC (tetos de 25%/consensual e registro); UPDATE
    -- direto do rascunho não contorna a validação. A RPC marca a transação.
    IF COALESCE(pg_catalog.current_setting('app.amendment_formalizing', true), '') <> '1' THEN
      RAISE EXCEPTION 'Formalize o aditivo pela ação Formalizar (formalize_contract_amendment).'
        USING ERRCODE = '42501';
    END IF;
    NEW.formalized_at := COALESCE(NEW.formalized_at, pg_catalog.now());
    NEW.formalized_by := COALESCE(NEW.formalized_by, NEW.updated_by);
  ELSIF NEW.status = 'cancelado' THEN
    NEW.cancelled_at := COALESCE(NEW.cancelled_at, pg_catalog.now());
    NEW.cancelled_by := COALESCE(NEW.cancelled_by, NEW.updated_by);
    IF pg_catalog.char_length(pg_catalog.btrim(COALESCE(NEW.cancellation_reason, '')))
         NOT BETWEEN 3 AND 500 THEN
      RAISE EXCEPTION 'Informe o motivo do descarte do aditivo em elaboração.';
    END IF;
  END IF;
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_deny_contract_amendment_mutation()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_contract_amendments_deny_mutation
  BEFORE INSERT OR UPDATE OR DELETE ON public.contract_amendments
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_deny_contract_amendment_mutation();

-- 4) Aplicação dos efeitos só na formalização (INSERT formalizado legado
-- ou transição rascunho -> formalizado), composto incluído, com as regras
-- da Lei nº 14.133/2021 já existentes. Histórico considerado: só
-- formalizados (rascunho/cancelado não consomem limite nem saldo).
CREATE OR REPLACE FUNCTION public.fn_apply_contract_amendment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_contract_total numeric;
  v_contract_start_date date;
  v_contract_end_date date;
  v_contract_status text;
  v_instrument_type text;
  v_items_total numeric;
  v_prior_net_change numeric := 0;
  v_prior_reajustes numeric := 0;
  v_prior_acrescimos numeric := 0;
  v_original_value numeric;
  v_valor_inicial_atualizado numeric;
  v_effects jsonb;
  v_effect jsonb;
  v_kind text;
  v_value numeric;
  v_new_end date;
  v_total numeric;
  v_end date;
  v_net numeric := 0;
  v_mirror_end date;
BEGIN
  IF NEW.status <> 'formalizado' THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'formalizado' THEN
    RETURN NULL;
  END IF;
  IF NEW.signed_at IS NULL OR NEW.signed_at > CURRENT_DATE THEN
    RAISE EXCEPTION 'A data de assinatura não pode ser futura.';
  END IF;

  SELECT c.total_value, c.start_date, c.end_date, c.status, c.instrument_type
    INTO v_contract_total, v_contract_start_date, v_contract_end_date,
         v_contract_status, v_instrument_type
  FROM public.contracts c
  WHERE c.id = NEW.contract_id
    AND c.tenant_id = NEW.tenant_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contrato do aditivo não encontrado nesta Secretaria.';
  END IF;
  IF v_contract_status IN ('arquivado', 'rescindido') THEN
    RAISE EXCEPTION 'Instrumentos rescindidos ou arquivados não podem receber novos termos aditivos.';
  END IF;

  IF pg_catalog.jsonb_array_length(NEW.effects) > 0 THEN
    v_effects := NEW.effects;
    IF pg_catalog.char_length(pg_catalog.btrim(COALESCE(NEW.notes, ''))) < 10 THEN
      RAISE EXCEPTION 'Informe a justificativa e o fundamento do termo com pelo menos 10 caracteres (art. 124 da Lei nº 14.133/2021).';
    END IF;
  ELSE
    v_effects := pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'kind', NEW.kind,
      'value_change', NEW.value_change,
      'new_end_date', NEW.new_end_date
    ));
  END IF;

  SELECT
    COALESCE(pg_catalog.sum(e.value_change), 0),
    COALESCE(pg_catalog.sum(CASE WHEN e.kind IN ('reajuste', 'apostilamento')
      THEN e.value_change ELSE 0 END), 0),
    COALESCE(pg_catalog.sum(CASE WHEN e.kind = 'acrescimo' AND e.value_change > 0
      THEN e.value_change ELSE 0 END), 0)
  INTO v_prior_net_change, v_prior_reajustes, v_prior_acrescimos
  FROM public.contract_amendments a
  CROSS JOIN LATERAL (
    SELECT elem.value ->> 'kind' AS kind,
           COALESCE((elem.value ->> 'value_change')::numeric, 0) AS value_change
    FROM pg_catalog.jsonb_array_elements(a.effects) AS elem(value)
    WHERE pg_catalog.jsonb_array_length(a.effects) > 0
    UNION ALL
    SELECT a.kind, a.value_change
    WHERE pg_catalog.jsonb_array_length(a.effects) = 0
  ) AS e
  WHERE a.tenant_id = NEW.tenant_id
    AND a.contract_id = NEW.contract_id
    AND a.status = 'formalizado'
    AND a.id <> NEW.id;

  v_original_value := v_contract_total - v_prior_net_change;
  -- Reajuste do próprio documento composto atualiza a base do art. 125
  -- antes do teto de acréscimo/supressão (mesma ordem da validação no front).
  SELECT v_original_value + v_prior_reajustes
         + COALESCE(pg_catalog.sum(CASE WHEN elem.value ->> 'kind' = 'reajuste'
             THEN COALESCE((elem.value ->> 'value_change')::numeric, 0) ELSE 0 END), 0)
    INTO v_valor_inicial_atualizado
  FROM pg_catalog.jsonb_array_elements(v_effects) AS elem(value);
  v_total := v_contract_total;
  v_end := v_contract_end_date;

  FOR v_effect IN
    SELECT value FROM pg_catalog.jsonb_array_elements(v_effects)
    ORDER BY CASE value ->> 'kind'
      WHEN 'prorrogacao' THEN 1
      WHEN 'reajuste' THEN 2
      WHEN 'acrescimo' THEN 3
      WHEN 'supressao' THEN 4
      ELSE 5
    END
  LOOP
    v_kind := v_effect ->> 'kind';
    v_value := (v_effect ->> 'value_change')::numeric;
    v_new_end := (v_effect ->> 'new_end_date')::date;

    IF v_kind = 'prorrogacao' THEN
      IF NEW.signed_at > v_end THEN
        RAISE EXCEPTION 'A prorrogação deve ser assinada até o término da vigência atual (vedada prorrogação retroativa).';
      END IF;
      IF v_new_end IS NULL THEN
        RAISE EXCEPTION 'Informe a nova data final para a prorrogação.';
      END IF;
      IF v_new_end <= v_end THEN
        RAISE EXCEPTION 'A nova data final deve ser posterior à vigência atual do contrato.';
      END IF;
      IF COALESCE(v_value, 0) <> 0 THEN
        RAISE EXCEPTION 'A prorrogação de prazo não pode alterar o valor do contrato.';
      END IF;
      IF v_instrument_type = 'ata_registro_precos'
         AND v_new_end > (v_contract_start_date + interval '2 years' - interval '1 day')::date THEN
        RAISE EXCEPTION 'Ata de Registro de Preços não pode ultrapassar 24 meses de vigência total (art. 84 da Lei nº 14.133/2021).';
      END IF;
      IF v_instrument_type = 'contrato'
         AND v_new_end > (v_contract_start_date + interval '10 years' - interval '1 day')::date THEN
        RAISE EXCEPTION 'A prorrogação ultrapassa o limite máximo decenal (120 meses) previsto no art. 107 da Lei nº 14.133/2021.';
      END IF;
      v_end := v_new_end;
      v_mirror_end := v_new_end;

    ELSIF v_kind = 'acrescimo' THEN
      IF v_instrument_type = 'ata_registro_precos' THEN
        RAISE EXCEPTION 'É vedado efetuar acréscimos nos quantitativos ou valores da Ata de Registro de Preços (Decreto nº 11.462/2023, art. 23).';
      END IF;
      IF v_value IS NULL OR v_value <= 0 THEN
        RAISE EXCEPTION 'O acréscimo deve possuir um valor positivo.';
      END IF;
      IF v_new_end IS NOT NULL THEN
        RAISE EXCEPTION 'Aditivo de acréscimo não pode alterar a data de vigência.';
      END IF;
      IF v_valor_inicial_atualizado > 0
         AND (v_prior_acrescimos + v_value)
             > (pg_catalog.round(v_valor_inicial_atualizado * 0.50, 2) + 0.01) THEN
        RAISE EXCEPTION 'A soma acumulada de acréscimos (sem compensação com supressões) ultrapassa o limite legal máximo de 50%% do valor inicial atualizado (art. 125 da Lei nº 14.133/2021).';
      END IF;
      v_prior_acrescimos := v_prior_acrescimos + v_value;
      v_total := v_total + v_value;
      v_net := v_net + v_value;

    ELSIF v_kind = 'supressao' THEN
      IF v_value IS NULL OR v_value >= 0 THEN
        RAISE EXCEPTION 'A supressão deve possuir um valor negativo.';
      END IF;
      IF v_new_end IS NOT NULL THEN
        RAISE EXCEPTION 'Aditivo de supressão não pode alterar a data de vigencia.';
      END IF;
      v_total := v_total + v_value;
      v_net := v_net + v_value;

    ELSIF v_kind IN ('reajuste', 'apostilamento') THEN
      IF v_new_end IS NOT NULL THEN
        RAISE EXCEPTION 'Termo de reajuste ou apostilamento não altera a data de vigência.';
      END IF;
      IF v_kind = 'reajuste' AND COALESCE(v_value, 0) = 0 THEN
        RAISE EXCEPTION 'Informe a variação financeira do reajuste ou repactuação.';
      END IF;
      v_total := v_total + COALESCE(v_value, 0);
      v_net := v_net + COALESCE(v_value, 0);

    ELSIF v_kind = 'outro' THEN
      IF COALESCE(v_value, 0) <> 0 OR v_new_end IS NOT NULL THEN
        RAISE EXCEPTION 'Aditivo do tipo outro não pode alterar prazo ou valor nesta versão.';
      END IF;
    ELSE
      RAISE EXCEPTION 'Espécie de termo aditivo inválida.';
    END IF;
  END LOOP;

  IF v_total < 0 THEN
    RAISE EXCEPTION 'A alteração não pode tornar negativo o valor do contrato.';
  END IF;
  SELECT COALESCE(pg_catalog.sum(i.total_value), 0)
    INTO v_items_total
  FROM public.contract_items i
  WHERE i.tenant_id = NEW.tenant_id
    AND i.contract_id = NEW.contract_id;
  IF v_items_total > v_total THEN
    RAISE EXCEPTION 'O novo valor do contrato não pode ficar abaixo da soma dos itens cadastrados. Ajuste os itens antes do aditivo.';
  END IF;

  IF pg_catalog.jsonb_array_length(NEW.effects) > 0
     AND (NEW.value_change <> v_net OR NEW.new_end_date IS DISTINCT FROM v_mirror_end) THEN
    RAISE EXCEPTION 'Os campos oficiais do aditivo devem espelhar os efeitos formalizados.';
  END IF;

  UPDATE public.contracts
  SET total_value = v_total,
      end_date = v_end,
      updated_by = NEW.updated_by
  WHERE id = NEW.contract_id
    AND tenant_id = NEW.tenant_id;

  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_apply_contract_amendment()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_apply_contract_amendment ON public.contract_amendments;
CREATE TRIGGER trg_apply_contract_amendment
  AFTER INSERT OR UPDATE OF status ON public.contract_amendments
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_apply_contract_amendment();

-- 5) Formalizar/cancelar: permissão explícita amendments:update (ou a
-- equivalência anterior enquanto a Fase 2 não foi aplicada).
CREATE OR REPLACE FUNCTION public.fn_amendment_update_permission(p_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.permissions WHERE code = 'amendments:update')
      THEN app_auth.has_tenant_data_permission(p_tenant_id, 'amendments:update')
    ELSE app_auth.has_tenant_data_permission(p_tenant_id, 'documents:update')
  END;
$function$;
REVOKE ALL ON FUNCTION public.fn_amendment_update_permission(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.formalize_contract_amendment(
  p_tenant_id uuid,
  p_amendment_id uuid,
  p_signed_at date,
  p_is_reforma boolean DEFAULT false,
  p_supressao_consensual boolean DEFAULT false
)
RETURNS public.contract_amendments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_row public.contract_amendments%ROWTYPE;
  v_contract public.contracts%ROWTYPE;
  v_prior_net numeric := 0;
  v_prior_reajustes numeric := 0;
  v_prior_acrescimos numeric := 0;
  v_prior_supressoes numeric := 0;
  v_via numeric;
  v_acrescimo numeric := 0;
  v_supressao numeric := 0;
  v_net numeric := 0;
  v_mirror_end date;
  v_kind text;
BEGIN
  IF v_actor IS NULL
     OR NOT public.fn_amendment_update_permission(p_tenant_id)
     OR NOT app_auth.is_tenant_in_good_standing(p_tenant_id)
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'contratos') THEN
    RAISE EXCEPTION 'Sem permissão para formalizar aditivo nesta Secretaria (amendments:update).'
      USING ERRCODE = '42501';
  END IF;
  IF p_signed_at IS NULL OR p_signed_at > CURRENT_DATE THEN
    RAISE EXCEPTION 'Informe uma data de assinatura válida, não futura.';
  END IF;

  SELECT * INTO v_row FROM public.contract_amendments
  WHERE tenant_id = p_tenant_id AND id = p_amendment_id
  FOR UPDATE;
  IF NOT FOUND OR v_row.status <> 'rascunho' THEN
    RAISE EXCEPTION 'Aditivo em elaboração não encontrado nesta Secretaria.';
  END IF;
  IF pg_catalog.char_length(pg_catalog.btrim(COALESCE(v_row.notes, ''))) < 10 THEN
    RAISE EXCEPTION 'Informe a justificativa e o fundamento do termo com pelo menos 10 caracteres (art. 124 da Lei nº 14.133/2021).';
  END IF;
  IF pg_catalog.jsonb_array_length(v_row.effects) = 0
     AND v_row.kind NOT IN ('apostilamento', 'outro') THEN
    RAISE EXCEPTION 'Selecione ao menos um efeito para formalizar o aditivo.';
  END IF;

  SELECT * INTO v_contract FROM public.contracts
  WHERE tenant_id = p_tenant_id AND id = v_row.contract_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contrato do aditivo não encontrado nesta Secretaria.';
  END IF;

  SELECT
    COALESCE(pg_catalog.sum(e.value_change), 0),
    COALESCE(pg_catalog.sum(CASE WHEN e.kind IN ('reajuste', 'apostilamento')
      THEN e.value_change ELSE 0 END), 0),
    COALESCE(pg_catalog.sum(CASE WHEN e.kind = 'acrescimo' AND e.value_change > 0
      THEN e.value_change ELSE 0 END), 0),
    COALESCE(pg_catalog.sum(CASE WHEN e.kind = 'supressao' AND e.value_change < 0
      THEN -e.value_change ELSE 0 END), 0)
  INTO v_prior_net, v_prior_reajustes, v_prior_acrescimos, v_prior_supressoes
  FROM public.contract_amendments a
  CROSS JOIN LATERAL (
    SELECT elem.value ->> 'kind' AS kind,
           COALESCE((elem.value ->> 'value_change')::numeric, 0) AS value_change
    FROM pg_catalog.jsonb_array_elements(a.effects) AS elem(value)
    WHERE pg_catalog.jsonb_array_length(a.effects) > 0
    UNION ALL
    SELECT a.kind, a.value_change
    WHERE pg_catalog.jsonb_array_length(a.effects) = 0
  ) AS e
  WHERE a.tenant_id = p_tenant_id
    AND a.contract_id = v_row.contract_id
    AND a.status = 'formalizado';

  SELECT
    COALESCE(pg_catalog.sum(CASE WHEN elem.value ->> 'kind' = 'acrescimo'
      THEN (elem.value ->> 'value_change')::numeric ELSE 0 END), 0),
    COALESCE(pg_catalog.sum(CASE WHEN elem.value ->> 'kind' = 'supressao'
      THEN -(elem.value ->> 'value_change')::numeric ELSE 0 END), 0),
    COALESCE(pg_catalog.sum(CASE WHEN elem.value ->> 'kind' <> 'prorrogacao'
      THEN (elem.value ->> 'value_change')::numeric ELSE 0 END), 0),
    pg_catalog.max(CASE WHEN elem.value ->> 'kind' = 'prorrogacao'
      THEN (elem.value ->> 'new_end_date')::date END)
  INTO v_acrescimo, v_supressao, v_net, v_mirror_end
  FROM pg_catalog.jsonb_array_elements(v_row.effects) AS elem(value);
  v_via := (v_contract.total_value - v_prior_net) + v_prior_reajustes
    + COALESCE((
        SELECT pg_catalog.sum((elem.value ->> 'value_change')::numeric)
        FROM pg_catalog.jsonb_array_elements(v_row.effects) AS elem(value)
        WHERE elem.value ->> 'kind' = 'reajuste'
      ), 0);

  -- Tetos do art. 125 na formalização (o gatilho repete a trava de 50% e
  -- aplica os efeitos; aqui vale 25%, ou 50% só para reforma declarada).
  IF v_via > 0 AND v_acrescimo > 0
     AND (v_prior_acrescimos + v_acrescimo)
         > (pg_catalog.round(v_via * CASE WHEN p_is_reforma THEN 0.50 ELSE 0.25 END, 2) + 0.01) THEN
    RAISE EXCEPTION 'Acréscimo excede o limite legal do art. 125 sobre o valor inicial atualizado (sem compensar supressões).';
  END IF;
  IF v_via > 0 AND v_supressao > 0
     AND (v_prior_supressoes + v_supressao) > (pg_catalog.round(v_via * 0.25, 2) + 0.01)
     AND NOT COALESCE(p_supressao_consensual, false) THEN
    RAISE EXCEPTION 'A supressão acumulada supera 25%% do valor inicial atualizado (art. 125). Confirme o acordo consensual formal (art. 124, II).';
  END IF;

  v_kind := CASE
    WHEN pg_catalog.jsonb_array_length(v_row.effects) > 1 THEN 'composto'
    WHEN pg_catalog.jsonb_array_length(v_row.effects) = 1
      THEN v_row.effects -> 0 ->> 'kind'
    ELSE v_row.kind
  END;

  PERFORM pg_catalog.set_config('app.amendment_formalizing', '1', true);
  UPDATE public.contract_amendments
  SET status = 'formalizado',
      kind = v_kind,
      value_change = v_net,
      new_end_date = v_mirror_end,
      signed_at = p_signed_at,
      formalized_at = pg_catalog.now(),
      formalized_by = v_actor,
      updated_by = v_actor
  WHERE tenant_id = p_tenant_id AND id = p_amendment_id AND status = 'rascunho'
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_contract_amendment_draft(
  p_tenant_id uuid,
  p_amendment_id uuid,
  p_reason text
)
RETURNS public.contract_amendments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_row public.contract_amendments%ROWTYPE;
BEGIN
  IF v_actor IS NULL
     OR NOT public.fn_amendment_update_permission(p_tenant_id)
     OR NOT app_auth.is_tenant_in_good_standing(p_tenant_id)
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'contratos') THEN
    RAISE EXCEPTION 'Sem permissão para descartar aditivo em elaboração nesta Secretaria (amendments:update).'
      USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.char_length(pg_catalog.btrim(COALESCE(p_reason, ''))) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Informe o motivo do descarte do aditivo em elaboração.';
  END IF;
  UPDATE public.contract_amendments
  SET status = 'cancelado',
      cancelled_at = pg_catalog.now(),
      cancelled_by = v_actor,
      cancellation_reason = pg_catalog.btrim(p_reason),
      updated_by = v_actor
  WHERE tenant_id = p_tenant_id AND id = p_amendment_id AND status = 'rascunho'
  RETURNING * INTO v_row;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aditivo em elaboração não encontrado nesta Secretaria.';
  END IF;
  RETURN v_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.formalize_contract_amendment(uuid, uuid, date, boolean, boolean)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_contract_amendment_draft(uuid, uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.formalize_contract_amendment(uuid, uuid, date, boolean, boolean)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_contract_amendment_draft(uuid, uuid, text)
  TO authenticated;

-- 6) Minuta do rascunho/formalizado sem duplicar (índice único da Fase 1
-- intacto); cancelado não gera minuta nova. Só se o vínculo já existe.
CREATE OR REPLACE FUNCTION public.fn_guard_amendment_not_cancelled()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW.amendment_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.contract_amendments a
    WHERE a.tenant_id = NEW.tenant_id
      AND a.id = NEW.amendment_id
      AND a.status = 'cancelado'
  ) THEN
    RAISE EXCEPTION 'Aditivo cancelado/descartado não gera minuta nova.';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_guard_amendment_not_cancelled()
  FROM PUBLIC, anon, authenticated, service_role;

DO $minuta_cancelado$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'generated_documents'
      AND column_name = 'amendment_id'
  ) THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_generated_documents_amendment_not_cancelled
               ON public.generated_documents';
    EXECUTE 'CREATE TRIGGER trg_generated_documents_amendment_not_cancelled
               BEFORE INSERT ON public.generated_documents
               FOR EACH ROW EXECUTE FUNCTION public.fn_guard_amendment_not_cancelled()';
  END IF;
END
$minuta_cancelado$;

COMMENT ON COLUMN public.contract_amendments.status IS
  'rascunho (em elaboração, editável, sem efeito) | formalizado (imutável, efeitos aplicados; legado) | cancelado (soft delete com motivo).';
COMMENT ON COLUMN public.contract_amendments.effects IS
  'Efeitos do aditivo [{kind, value_change, new_end_date}]; parcial no rascunho, aplicados na formalização. Vazio = efeito único legado.';

COMMIT;
