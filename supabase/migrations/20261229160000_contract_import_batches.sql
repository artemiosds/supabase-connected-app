-- Fase 4 das prioridades: importação assistida de contratos/empenhos.
--
-- A conferência e o plano de gravação vivem no cliente
-- (src/lib/contract-import.ts); a gravação usa as vias já existentes:
-- INSERT em contracts (RLS contracts:create, Fase 2), UPDATE explícito de
-- divergência (RLS contracts:update) e RPC register_contract_commitment
-- (commitments:create). Esta migration só acrescenta rastreabilidade:
--
--   * contract_import_batches: lote com ID, data, autor, arquivo/modo,
--     mapeamento usado, totais (entrou/falhou/ignorou) e relatório de
--     conferência por linha (linha, números e resultado — sem objeto, nome
--     de fornecedor nem conteúdo livre da planilha);
--   * contract_import_mappings: mapeamento de colunas reutilizável por
--     origem (nome dado pelo operador), guardando campo -> cabeçalho;
--   * contracts.origin/import_batch_id e
--     contract_commitments.origin/import_batch_id: origem 'importacao' e
--     lote que criou o registro (registros atuais e cadastros manuais ficam
--     'manual', sem lote).
--
-- Idempotência continua nas constraints existentes: contracts único por
-- (tenant_id, number) e empenho ativo único por (tenant_id, contract_id,
-- número normalizado); a conferência classifica repetição idêntica como
-- "já existe" e divergência nunca sobrescreve sem decisão explícita.
--
-- Ordem de aplicação: depois das migrations das Fases 1 a 3
-- (20261229130000, 20261229140000 e 20261229150000) e da de empenhos
-- (20261229121000). Sem esta migration a tela degrada: importa pelas vias
-- existentes sem registrar lote/origem, avisa o operador, mantém o
-- relatório baixável na tela e guarda o mapeamento no navegador.
--
-- DOWN (manual, somente após backup e exportar o histórico de lotes;
-- apaga lote/mapeamento/origem, não apaga contrato nem empenho):
--   ALTER TABLE public.contract_commitments
--     DROP CONSTRAINT IF EXISTS fk_contract_commitments_import_batch,
--     DROP COLUMN IF EXISTS import_batch_id,
--     DROP COLUMN IF EXISTS origin;
--   ALTER TABLE public.contracts
--     DROP CONSTRAINT IF EXISTS fk_contracts_import_batch,
--     DROP COLUMN IF EXISTS import_batch_id,
--     DROP COLUMN IF EXISTS origin;
--   DROP TABLE IF EXISTS public.contract_import_mappings;
--   DROP TABLE IF EXISTS public.contract_import_batches;
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE public.contract_import_batches (
  id uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  finished_at timestamptz,
  source_name text NOT NULL,
  source_kind text NOT NULL,
  mode text NOT NULL,
  column_mapping jsonb NOT NULL DEFAULT '{}'::jsonb,
  total_rows integer NOT NULL DEFAULT 0,
  imported_contracts integer NOT NULL DEFAULT 0,
  imported_commitments integer NOT NULL DEFAULT 0,
  updated_contracts integer NOT NULL DEFAULT 0,
  skipped_rows integer NOT NULL DEFAULT 0,
  failed_rows integer NOT NULL DEFAULT 0,
  report jsonb NOT NULL DEFAULT '[]'::jsonb,
  CONSTRAINT pk_contract_import_batches PRIMARY KEY (id),
  CONSTRAINT ux_contract_import_batches_tenant_id UNIQUE (tenant_id, id),
  CONSTRAINT ck_contract_import_batches_source_name CHECK (
    pg_catalog.char_length(pg_catalog.btrim(source_name)) BETWEEN 1 AND 255
  ),
  CONSTRAINT ck_contract_import_batches_source_kind CHECK (source_kind IN ('csv', 'xlsx')),
  CONSTRAINT ck_contract_import_batches_mode CHECK (
    mode IN ('contratos', 'contratos_empenhos', 'empenhos')
  ),
  CONSTRAINT ck_contract_import_batches_totals CHECK (
    total_rows >= 0 AND imported_contracts >= 0 AND imported_commitments >= 0
    AND updated_contracts >= 0 AND skipped_rows >= 0 AND failed_rows >= 0
  ),
  CONSTRAINT ck_contract_import_batches_report CHECK (
    pg_catalog.jsonb_typeof(report) = 'array'
    AND pg_catalog.jsonb_typeof(column_mapping) = 'object'
  )
);

CREATE INDEX ix_contract_import_batches_tenant_created
  ON public.contract_import_batches (tenant_id, created_at DESC);

CREATE TABLE public.contract_import_mappings (
  id uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  name text NOT NULL,
  name_key text GENERATED ALWAYS AS (pg_catalog.lower(pg_catalog.btrim(name))) STORED,
  mode text NOT NULL,
  fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT pk_contract_import_mappings PRIMARY KEY (id),
  CONSTRAINT ux_contract_import_mappings_tenant_name UNIQUE (tenant_id, name_key),
  CONSTRAINT ck_contract_import_mappings_name CHECK (
    pg_catalog.char_length(pg_catalog.btrim(name)) BETWEEN 1 AND 120
  ),
  CONSTRAINT ck_contract_import_mappings_mode CHECK (
    mode IN ('contratos', 'contratos_empenhos', 'empenhos')
  ),
  CONSTRAINT ck_contract_import_mappings_fields CHECK (
    pg_catalog.jsonb_typeof(fields) = 'object'
  )
);

ALTER TABLE public.contracts
  ADD COLUMN origin text NOT NULL DEFAULT 'manual',
  ADD COLUMN import_batch_id uuid;
ALTER TABLE public.contracts
  ADD CONSTRAINT ck_contracts_origin CHECK (origin IN ('manual', 'importacao')),
  ADD CONSTRAINT fk_contracts_import_batch
    FOREIGN KEY (tenant_id, import_batch_id)
    REFERENCES public.contract_import_batches (tenant_id, id) ON DELETE RESTRICT;

ALTER TABLE public.contract_commitments
  ADD COLUMN origin text NOT NULL DEFAULT 'manual',
  ADD COLUMN import_batch_id uuid;
ALTER TABLE public.contract_commitments
  ADD CONSTRAINT ck_contract_commitments_origin CHECK (origin IN ('manual', 'importacao')),
  ADD CONSTRAINT fk_contract_commitments_import_batch
    FOREIGN KEY (tenant_id, import_batch_id)
    REFERENCES public.contract_import_batches (tenant_id, id) ON DELETE RESTRICT;

-- RLS: consultar lote/mapeamento exige contracts:view; gravar exige
-- contracts:create ou commitments:create (os dois modos de importação), com
-- autor sendo o próprio usuário. Sem DELETE para authenticated: lote é
-- histórico e mapeamento se sobrescreve pelo mesmo nome (upsert).
ALTER TABLE public.contract_import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contract_import_batches FORCE ROW LEVEL SECURITY;
CREATE POLICY p_contract_import_batches_select
  ON public.contract_import_batches FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:view'))
    OR (SELECT app_auth.is_platform_admin())
  );
CREATE POLICY p_contract_import_batches_insert
  ON public.contract_import_batches FOR INSERT TO authenticated
  WITH CHECK (
    (
      (SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:create'))
      OR (SELECT app_auth.has_tenant_data_permission(tenant_id, 'commitments:create'))
    )
    AND created_by = (SELECT auth.uid())
  );
CREATE POLICY p_contract_import_batches_update
  ON public.contract_import_batches FOR UPDATE TO authenticated
  USING (created_by = (SELECT auth.uid()))
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND (
      (SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:create'))
      OR (SELECT app_auth.has_tenant_data_permission(tenant_id, 'commitments:create'))
    )
  );
CREATE POLICY p_commercial_select_contract_import_batches
  ON public.contract_import_batches AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.is_platform_admin())
    OR (
      (SELECT app_auth.is_tenant_in_good_standing(tenant_id))
      AND (SELECT app_auth.is_tenant_module_enabled(tenant_id, 'contratos'))
    )
  );
CREATE POLICY p_commercial_insert_contract_import_batches
  ON public.contract_import_batches AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT app_auth.is_tenant_in_good_standing(tenant_id))
    AND (SELECT app_auth.is_tenant_module_enabled(tenant_id, 'contratos'))
  );
CREATE POLICY p_commercial_update_contract_import_batches
  ON public.contract_import_batches AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (
    (SELECT app_auth.is_tenant_in_good_standing(tenant_id))
    AND (SELECT app_auth.is_tenant_module_enabled(tenant_id, 'contratos'))
  )
  WITH CHECK (
    (SELECT app_auth.is_tenant_in_good_standing(tenant_id))
    AND (SELECT app_auth.is_tenant_module_enabled(tenant_id, 'contratos'))
  );

ALTER TABLE public.contract_import_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contract_import_mappings FORCE ROW LEVEL SECURITY;
CREATE POLICY p_contract_import_mappings_select
  ON public.contract_import_mappings FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:view'))
    OR (SELECT app_auth.is_platform_admin())
  );
CREATE POLICY p_contract_import_mappings_insert
  ON public.contract_import_mappings FOR INSERT TO authenticated
  WITH CHECK (
    (
      (SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:create'))
      OR (SELECT app_auth.has_tenant_data_permission(tenant_id, 'commitments:create'))
    )
    AND created_by = (SELECT auth.uid())
    AND updated_by = (SELECT auth.uid())
  );
CREATE POLICY p_contract_import_mappings_update
  ON public.contract_import_mappings FOR UPDATE TO authenticated
  USING (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:create'))
    OR (SELECT app_auth.has_tenant_data_permission(tenant_id, 'commitments:create'))
  )
  WITH CHECK (
    (
      (SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:create'))
      OR (SELECT app_auth.has_tenant_data_permission(tenant_id, 'commitments:create'))
    )
    AND updated_by = (SELECT auth.uid())
  );
CREATE POLICY p_commercial_select_contract_import_mappings
  ON public.contract_import_mappings AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.is_platform_admin())
    OR (
      (SELECT app_auth.is_tenant_in_good_standing(tenant_id))
      AND (SELECT app_auth.is_tenant_module_enabled(tenant_id, 'contratos'))
    )
  );
CREATE POLICY p_commercial_insert_contract_import_mappings
  ON public.contract_import_mappings AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT app_auth.is_tenant_in_good_standing(tenant_id))
    AND (SELECT app_auth.is_tenant_module_enabled(tenant_id, 'contratos'))
  );
CREATE POLICY p_commercial_update_contract_import_mappings
  ON public.contract_import_mappings AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (
    (SELECT app_auth.is_tenant_in_good_standing(tenant_id))
    AND (SELECT app_auth.is_tenant_module_enabled(tenant_id, 'contratos'))
  )
  WITH CHECK (
    (SELECT app_auth.is_tenant_in_good_standing(tenant_id))
    AND (SELECT app_auth.is_tenant_module_enabled(tenant_id, 'contratos'))
  );

REVOKE ALL ON TABLE public.contract_import_batches FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.contract_import_batches TO authenticated;
GRANT ALL ON TABLE public.contract_import_batches TO service_role;
REVOKE ALL ON TABLE public.contract_import_mappings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.contract_import_mappings TO authenticated;
GRANT ALL ON TABLE public.contract_import_mappings TO service_role;

DROP TRIGGER IF EXISTS trg_contract_import_mappings_updated_at
  ON public.contract_import_mappings;
CREATE TRIGGER trg_contract_import_mappings_updated_at
  BEFORE UPDATE ON public.contract_import_mappings
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();
-- Auditoria append-only existente: registra só nomes de campos alterados,
-- nunca o relatório nem o conteúdo da planilha.
DROP TRIGGER IF EXISTS trg_audit_contract_import_batches ON public.contract_import_batches;
CREATE TRIGGER trg_audit_contract_import_batches
  AFTER INSERT OR UPDATE ON public.contract_import_batches
  FOR EACH ROW EXECUTE FUNCTION public.fn_audit_document_module();
DROP TRIGGER IF EXISTS trg_audit_contract_import_mappings ON public.contract_import_mappings;
CREATE TRIGGER trg_audit_contract_import_mappings
  AFTER INSERT OR UPDATE ON public.contract_import_mappings
  FOR EACH ROW EXECUTE FUNCTION public.fn_audit_document_module();

COMMENT ON TABLE public.contract_import_batches IS
  'Lotes da importação assistida de contratos/empenhos (Fase 4): autor, arquivo, mapeamento, totais e relatório por linha.';
COMMENT ON TABLE public.contract_import_mappings IS
  'Mapeamentos de colunas reutilizáveis por origem da importação assistida (Fase 4).';
COMMENT ON COLUMN public.contracts.origin IS
  'manual = cadastro na tela; importacao = criado pela importação assistida (Fase 4).';

-- Empenho importado também carrega origem/lote: a RPC ganha parâmetros
-- opcionais com padrão manual/sem lote, então a tela atual (5 argumentos)
-- continua funcionando. A assinatura antiga é removida para não gerar
-- sobrecarga ambígua no PostgREST. DOWN: restaurar a função de
-- 20261229140000 (6 argumentos) antes de dropar as colunas.
DROP FUNCTION public.register_contract_commitment(uuid, uuid, text, numeric, date, text);
CREATE FUNCTION public.register_contract_commitment(
  p_tenant_id uuid,
  p_contract_id uuid,
  p_number text,
  p_amount numeric,
  p_issued_on date,
  p_notes text DEFAULT NULL,
  p_origin text DEFAULT 'manual',
  p_import_batch_id uuid DEFAULT NULL
)
RETURNS public.contract_commitments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_contract public.contracts%ROWTYPE;
  v_committed numeric(15,2);
  v_row public.contract_commitments%ROWTYPE;
BEGIN
  IF v_actor IS NULL
     OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'commitments:create')
     OR NOT app_auth.is_tenant_in_good_standing(p_tenant_id)
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'contratos') THEN
    RAISE EXCEPTION 'Sem permissão para registrar empenho nesta Secretaria.'
      USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.char_length(pg_catalog.btrim(COALESCE(p_number,''))) NOT BETWEEN 1 AND 80
     OR p_amount IS NULL OR p_amount <= 0 OR p_issued_on IS NULL THEN
    RAISE EXCEPTION 'Informe número, valor positivo e data do empenho.';
  END IF;
  IF COALESCE(p_origin, 'manual') NOT IN ('manual', 'importacao') THEN
    RAISE EXCEPTION 'Origem do empenho inválida.';
  END IF;
  IF p_import_batch_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.contract_import_batches
    WHERE tenant_id = p_tenant_id AND id = p_import_batch_id
  ) THEN
    RAISE EXCEPTION 'Lote de importação não encontrado nesta Secretaria.';
  END IF;

  SELECT * INTO v_contract FROM public.contracts
  WHERE tenant_id = p_tenant_id AND id = p_contract_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contrato não encontrado nesta Secretaria.';
  END IF;

  SELECT COALESCE(pg_catalog.sum(amount),0) INTO v_committed
  FROM public.contract_commitments
  WHERE tenant_id = p_tenant_id AND contract_id = p_contract_id AND status = 'active';

  IF v_committed + p_amount > v_contract.total_value THEN
    RAISE EXCEPTION 'Empenho acima do saldo financeiro disponível do contrato.';
  END IF;

  INSERT INTO public.contract_commitments (
    tenant_id, contract_id, number, amount, issued_on, notes, origin,
    import_batch_id, created_by, updated_by
  ) VALUES (
    p_tenant_id, p_contract_id, pg_catalog.btrim(p_number), p_amount, p_issued_on,
    NULLIF(pg_catalog.btrim(COALESCE(p_notes,'')), ''),
    COALESCE(p_origin, 'manual'), p_import_batch_id, v_actor, v_actor
  ) RETURNING * INTO v_row;
  RETURN v_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.register_contract_commitment(
  uuid, uuid, text, numeric, date, text, text, uuid
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_contract_commitment(
  uuid, uuid, text, numeric, date, text, text, uuid
) TO authenticated;

COMMIT;
