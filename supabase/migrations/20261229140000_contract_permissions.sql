-- Fase 2 das prioridades: permissões próprias de contratos.
--
-- Antes, contratos/aditivos/empenhos eram autorizados pelas permissões
-- genéricas de documentos. Cada ação passa a ter permissão distinta
-- (padrão modulo:acao já usado), com equivalência de migração sem excesso
-- e sem perda — inclusive papéis personalizados:
--   contracts:view      <- documents:view
--   contracts:create    <- documents:create
--   contracts:update    <- documents:update
--   contracts:delete    <- (não existia policy DELETE; só administrador)
--   amendments:create   <- documents:update
--   amendments:update   <- documents:update
--   commitments:create  <- documents:update (registrar e cancelar empenho)
--   documents:generate  <- documents:create (gerar minuta/documento)
--   documents:update    já existia, mantida sem renomear
--   reports:export      <- documents:view (quem via, exportava no cliente)
-- Fonte da matriz no front: src/lib/contract-permissions.ts.
-- Papel novo operador-contratos: escopado a contratos/aditivos/empenhos/
-- minutas/exportação, sem fornecedores, usuários, assinatura, aprovação,
-- modelos nem exclusão. Nenhum papel atual perde acesso; Gestor, Operador,
-- Pregoeiro e Fiscal seguem com o mesmo alcance em contratos porque todos
-- têm documents:view/create/update — restringir é decisão do administrador
-- na tela de perfis, sem migration.
-- Exportação continua gerada no cliente sobre dados já visíveis por RLS;
-- reports:export gateia a ação na UI e fica pronta para exportação server-side.
--
-- DOWN (manual, somente após backup; restaura o comportamento anterior):
--   1) Recriar as policies p_contracts_*, p_amend_*, p_contract_items_*,
--      p_contract_item_movements_select, p_contract_commitments_select e
--      p_generated_documents_insert com documents:view/create/update
--      (textos nas migrations 20261106194000, 20261108153139,
--      20261112123300, 20261104201411 e 20261229121000) e
--      DROP POLICY p_contracts_delete ON public.contracts;
--      REVOKE DELETE ON TABLE public.contracts FROM authenticated;
--   2) Recriar register/cancel_contract_commitment com documents:update
--      (20261229121000) e generate_document_from_process com
--      documents:create (20261112122950);
--   3) DROP FUNCTION public.get_contract_capabilities(uuid);
--   4) Recriar create_tenant_with_admin (20261123190000) e
--      apply_tenant_onboarding_defaults (20261126084000) sem os códigos novos;
--   5) DELETE FROM public.tenant_role_permissions WHERE permission_id IN
--        (SELECT id FROM public.permissions WHERE code IN
--          ('contracts:view','contracts:create','contracts:update',
--           'contracts:delete','amendments:create','amendments:update',
--           'commitments:create','documents:generate','reports:export'));
--      DELETE FROM public.permissions WHERE code IN (idem);
--      Papéis operador-contratos já atribuídos a membros devem ser
--      desvinculados antes de qualquer remoção do papel.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

-- 1) Catálogo das permissões novas (documents:update já existe).
INSERT INTO public.permissions (code, name, description, module) VALUES
  ('contracts:view', 'Visualizar contratos', 'Consultar contratos, atas, aditivos e empenhos da Secretaria', 'contracts'),
  ('contracts:create', 'Criar contratos', 'Cadastrar contratos e atas de registro de preços', 'contracts'),
  ('contracts:update', 'Editar contratos', 'Editar contratos, atas e seus itens/saldos', 'contracts'),
  ('contracts:delete', 'Excluir contratos', 'Excluir contrato sem vínculos (somente administrador)', 'contracts'),
  ('amendments:create', 'Registrar aditivos', 'Registrar aditivos e prorrogações de contratos e atas', 'amendments'),
  ('amendments:update', 'Editar aditivos', 'Editar aditivos registrados', 'amendments'),
  ('commitments:create', 'Registrar empenhos', 'Registrar e cancelar empenhos do saldo financeiro', 'commitments'),
  ('documents:generate', 'Gerar documentos', 'Gerar minutas e documentos a partir de modelos', 'documents'),
  ('reports:export', 'Exportar relatórios', 'Exportar relatórios e listas em CSV, XLSX e PDF', 'reports')
ON CONFLICT (code) DO NOTHING;

-- 2) Backfill por equivalência: todo papel (sistema, especializado ou
-- personalizado) que tinha a permissão genérica recebe a específica.
ALTER TABLE public.tenant_role_permissions DISABLE TRIGGER trg_role_permissions_protect_admin;

INSERT INTO public.tenant_role_permissions (role_id, permission_id)
SELECT rp.role_id, nova.id
FROM public.tenant_role_permissions rp
JOIN public.permissions antiga ON antiga.id = rp.permission_id
JOIN public.permissions nova ON nova.code = CASE antiga.code
  WHEN 'documents:view' THEN 'contracts:view'
  WHEN 'documents:create' THEN 'contracts:create'
  WHEN 'documents:update' THEN 'contracts:update'
END
WHERE antiga.code IN ('documents:view', 'documents:create', 'documents:update')
ON CONFLICT DO NOTHING;

INSERT INTO public.tenant_role_permissions (role_id, permission_id)
SELECT rp.role_id, nova.id
FROM public.tenant_role_permissions rp
JOIN public.permissions antiga ON antiga.id = rp.permission_id
JOIN public.permissions nova ON nova.code IN (
  CASE antiga.code
    WHEN 'documents:update' THEN 'amendments:create'
    WHEN 'documents:create' THEN 'documents:generate'
    WHEN 'documents:view' THEN 'reports:export'
  END,
  CASE WHEN antiga.code = 'documents:update' THEN 'amendments:update' END,
  CASE WHEN antiga.code = 'documents:update' THEN 'commitments:create' END
)
WHERE antiga.code IN ('documents:view', 'documents:create', 'documents:update')
ON CONFLICT DO NOTHING;

-- Administrador recebe tudo, incluindo contracts:delete (único papel).
INSERT INTO public.tenant_role_permissions (role_id, permission_id)
SELECT tr.id, p.id
FROM public.tenant_roles tr
CROSS JOIN public.permissions p
WHERE tr.is_system = true AND tr.slug = 'admin'
ON CONFLICT DO NOTHING;

ALTER TABLE public.tenant_role_permissions ENABLE TRIGGER trg_role_permissions_protect_admin;

-- 3) Papel Operador de Contratos nas Secretarias existentes (mesmo padrão
-- dos papéis especializados; não atribui a nenhum membro automaticamente).
DO $operador_contratos$
DECLARE
  v_tenant record;
  v_role_id uuid;
BEGIN
  FOR v_tenant IN SELECT id FROM public.tenants WHERE status = 'active' LOOP
    SELECT tr.id INTO v_role_id
    FROM public.tenant_roles tr
    WHERE tr.tenant_id = v_tenant.id AND tr.slug = 'operador-contratos'
    LIMIT 1;

    IF v_role_id IS NULL THEN
      INSERT INTO public.tenant_roles (tenant_id, name, slug, description, is_system)
      VALUES (
        v_tenant.id,
        'Operador de Contratos',
        'operador-contratos',
        'Contratos, aditivos, empenhos, minutas e exportações, sem administração',
        false
      )
      RETURNING id INTO v_role_id;
    END IF;

    INSERT INTO public.tenant_role_permissions (role_id, permission_id)
    SELECT v_role_id, p.id
    FROM public.permissions p
    WHERE p.code IN (
      'org:view',
      'documents:view', 'documents:update', 'documents:generate',
      'contracts:view', 'contracts:create', 'contracts:update',
      'amendments:create', 'amendments:update', 'commitments:create',
      'reports:export'
    )
    ON CONFLICT DO NOTHING;
  END LOOP;
END;
$operador_contratos$;

-- 4) RLS: permissão específica por ação. Policies comerciais restritivas
-- (módulo/standing) permanecem intactas.
DROP POLICY IF EXISTS p_contracts_select ON public.contracts;
CREATE POLICY p_contracts_select ON public.contracts
  FOR SELECT TO authenticated
  USING ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:view'))
      OR (SELECT app_auth.is_platform_admin()));
DROP POLICY IF EXISTS p_contracts_insert ON public.contracts;
CREATE POLICY p_contracts_insert ON public.contracts
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:create'))
    AND created_by = (SELECT auth.uid()) AND updated_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS p_contracts_update ON public.contracts;
CREATE POLICY p_contracts_update ON public.contracts
  FOR UPDATE TO authenticated
  USING ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:update')))
  WITH CHECK ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:update'))
    AND updated_by = (SELECT auth.uid()));
GRANT DELETE ON TABLE public.contracts TO authenticated;
DROP POLICY IF EXISTS p_contracts_delete ON public.contracts;
CREATE POLICY p_contracts_delete ON public.contracts
  FOR DELETE TO authenticated
  USING ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:delete')));

DROP POLICY IF EXISTS p_amend_select ON public.contract_amendments;
CREATE POLICY p_amend_select ON public.contract_amendments
  FOR SELECT TO authenticated
  USING ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:view'))
      OR (SELECT app_auth.is_platform_admin()));
DROP POLICY IF EXISTS p_amend_insert ON public.contract_amendments;
CREATE POLICY p_amend_insert ON public.contract_amendments
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'amendments:create'))
    AND created_by = (SELECT auth.uid()) AND updated_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS p_amend_update ON public.contract_amendments;
CREATE POLICY p_amend_update ON public.contract_amendments
  FOR UPDATE TO authenticated
  USING ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'amendments:update')))
  WITH CHECK ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'amendments:update'))
    AND updated_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS p_contract_commitments_select ON public.contract_commitments;
CREATE POLICY p_contract_commitments_select ON public.contract_commitments
  FOR SELECT TO authenticated
  USING ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:view'))
      OR (SELECT app_auth.is_platform_admin()));

DROP POLICY IF EXISTS p_contract_items_select ON public.contract_items;
CREATE POLICY p_contract_items_select ON public.contract_items
  FOR SELECT TO authenticated
  USING ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:view'))
      OR (SELECT app_auth.is_platform_admin()));
DROP POLICY IF EXISTS p_contract_items_insert ON public.contract_items;
CREATE POLICY p_contract_items_insert ON public.contract_items
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:update'))
    AND created_by = (SELECT auth.uid()) AND updated_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS p_contract_items_update ON public.contract_items;
CREATE POLICY p_contract_items_update ON public.contract_items
  FOR UPDATE TO authenticated
  USING ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:update')))
  WITH CHECK ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:update'))
    AND updated_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS p_contract_item_movements_select ON public.contract_item_movements;
CREATE POLICY p_contract_item_movements_select ON public.contract_item_movements
  FOR SELECT TO authenticated
  USING ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'contracts:view'))
      OR (SELECT app_auth.is_platform_admin()));

-- Gerar minuta/documento exige documents:generate; editar/assinar seguem
-- documents:update/documents:sign, e a leitura documents:view.
DROP POLICY IF EXISTS p_generated_documents_insert ON public.generated_documents;
CREATE POLICY p_generated_documents_insert ON public.generated_documents
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:generate'))
    AND created_by = (SELECT auth.uid()) AND updated_by = (SELECT auth.uid()));

-- 5) Capacidades para a UI esconder/desabilitar ação negada (mesmo padrão de
-- get_document_capabilities; autorização final continua RLS/RPC).
CREATE OR REPLACE FUNCTION public.get_contract_capabilities(p_tenant_id uuid)
RETURNS TABLE(
  can_view_contracts boolean,
  can_create_contracts boolean,
  can_update_contracts boolean,
  can_delete_contracts boolean,
  can_create_amendments boolean,
  can_update_amendments boolean,
  can_create_commitments boolean,
  can_generate_documents boolean,
  can_update_documents boolean,
  can_export_reports boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT app_auth.has_tenant_data_permission(p_tenant_id, 'contracts:view'),
         app_auth.has_tenant_data_permission(p_tenant_id, 'contracts:create'),
         app_auth.has_tenant_data_permission(p_tenant_id, 'contracts:update'),
         app_auth.has_tenant_data_permission(p_tenant_id, 'contracts:delete'),
         app_auth.has_tenant_data_permission(p_tenant_id, 'amendments:create'),
         app_auth.has_tenant_data_permission(p_tenant_id, 'amendments:update'),
         app_auth.has_tenant_data_permission(p_tenant_id, 'commitments:create'),
         app_auth.has_tenant_data_permission(p_tenant_id, 'documents:generate'),
         app_auth.has_tenant_data_permission(p_tenant_id, 'documents:update'),
         app_auth.has_tenant_data_permission(p_tenant_id, 'reports:export');
$function$;
REVOKE ALL ON FUNCTION public.get_contract_capabilities(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_contract_capabilities(uuid) TO authenticated;

-- 6) RPCs de empenho passam a exigir commitments:create (corpo idêntico ao
-- de 20261229121000, só a permissão muda).
CREATE OR REPLACE FUNCTION public.register_contract_commitment(
  p_tenant_id uuid,
  p_contract_id uuid,
  p_number text,
  p_amount numeric,
  p_issued_on date,
  p_notes text DEFAULT NULL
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
    tenant_id, contract_id, number, amount, issued_on, notes, created_by, updated_by
  ) VALUES (
    p_tenant_id, p_contract_id, pg_catalog.btrim(p_number), p_amount, p_issued_on,
    NULLIF(pg_catalog.btrim(COALESCE(p_notes,'')), ''), v_actor, v_actor
  ) RETURNING * INTO v_row;
  RETURN v_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_contract_commitment(
  p_tenant_id uuid,
  p_commitment_id uuid,
  p_reason text
)
RETURNS public.contract_commitments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_row public.contract_commitments%ROWTYPE;
BEGIN
  IF v_actor IS NULL
     OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'commitments:create')
     OR NOT app_auth.is_tenant_in_good_standing(p_tenant_id)
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'contratos') THEN
    RAISE EXCEPTION 'Sem permissão para cancelar empenho nesta Secretaria.'
      USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.char_length(pg_catalog.btrim(COALESCE(p_reason,''))) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Informe o motivo do cancelamento do empenho.';
  END IF;
  UPDATE public.contract_commitments
  SET status = 'cancelled',
      cancelled_at = pg_catalog.now(),
      cancelled_by = v_actor,
      cancellation_reason = pg_catalog.btrim(p_reason),
      updated_by = v_actor
  WHERE tenant_id = p_tenant_id AND id = p_commitment_id AND status = 'active'
  RETURNING * INTO v_row;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empenho ativo não encontrado nesta Secretaria.';
  END IF;
  RETURN v_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.register_contract_commitment(uuid,uuid,text,numeric,date,text)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_contract_commitment(uuid,uuid,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_contract_commitment(uuid,uuid,text,numeric,date,text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_contract_commitment(uuid,uuid,text)
  TO authenticated;

-- 7) Geração vinculada a processo exige documents:generate (corpo idêntico
-- ao de 20261112122950, só a permissão muda; documents:view permanece).
CREATE OR REPLACE FUNCTION public.generate_document_from_process(
  p_process_id uuid,
  p_template_id uuid,
  p_overrides jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  p public.procurement_processes%ROWTYPE;
  t public.document_templates%ROWTYPE;
  v_contract public.contracts%ROWTYPE;
  v_supplier public.suppliers%ROWTYPE;
  org record;
  new_id uuid;
  v_contract_id uuid;
  vars jsonb;
  snap jsonb;
  body text;
  k text;
  v text;
  checklist jsonb;
  item jsonb;
BEGIN
  IF (SELECT auth.uid()) IS NULL
     OR p_overrides IS NULL
     OR jsonb_typeof(p_overrides) <> 'object' THEN
    RAISE EXCEPTION 'Sessão e complementos em objeto JSON obrigatórios.'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
    INTO p
  FROM public.procurement_processes
  WHERE id = p_process_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Processo não encontrado ou sem acesso.';
  END IF;

  IF NOT app_auth.has_tenant_data_permission(p.tenant_id, 'documents:generate')
     OR NOT app_auth.has_tenant_data_permission(p.tenant_id, 'documents:view')
     OR NOT app_auth.is_tenant_in_good_standing(p.tenant_id)
     OR NOT app_auth.is_tenant_module_enabled(p.tenant_id, 'processos')
     OR NOT app_auth.is_tenant_module_enabled(p.tenant_id, 'documentos')
     OR NOT app_auth.is_tenant_module_enabled(p.tenant_id, 'modelos') THEN
    RAISE EXCEPTION 'Acesso negado: verifique permissões e módulos.'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
    INTO t
  FROM public.document_templates
  WHERE id = p_template_id
    AND tenant_id = p.tenant_id
    AND is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Modelo inexistente, inativo ou de outra Secretaria.';
  END IF;

  IF jsonb_typeof(t.variables_schema) <> 'array' THEN
    RAISE EXCEPTION 'O modelo não possui um esquema válido de campos.';
  END IF;

  FOR k IN SELECT jsonb_object_keys(p_overrides) LOOP
    IF k = 'contract_id' THEN
      IF jsonb_typeof(p_overrides -> k) <> 'string'
         OR pg_catalog.length(p_overrides ->> k) > 36 THEN
        RAISE EXCEPTION 'O identificador do contrato informado é inválido.';
      END IF;
    ELSIF k !~ '^[a-z][a-z0-9_]{1,79}$'
       OR jsonb_typeof(p_overrides -> k) <> 'string'
       OR pg_catalog.length(p_overrides ->> k) > 12000
       OR k = ANY (ARRAY[
         'secretaria','municipio','uf','cnpj_secretaria','codigo_ibge',
         'fornecedor','nome_fantasia','cnpj','fornecedor_email','fornecedor_telefone',
         'numero_processo','objeto','objeto_contrato','justificativa','modalidade',
         'etapa_atual','situacao_processo','prioridade','unidade_requisitante',
         'responsavel','valor_estimado','prazo_desejado','numero_contrato',
         'valor_contrato','valor','data_inicio','data_fim','vigencia_inicio',
         'vigencia_fim','gestor','gestor_nome','gestor_contrato','fiscal',
         'fiscal_nome','fiscal_contrato','portaria_fiscal','quantitativos',
         'levantamento_mercado','metodo_estimativa','dotacao_orcamentaria',
         'data','data_geracao','usuario','usuario_email'
       ]::text[])
       OR NOT EXISTS (
         SELECT 1
         FROM jsonb_array_elements(t.variables_schema) AS declared(value)
         WHERE declared.value ->> 'key' = k
           AND COALESCE(declared.value ->> 'source', 'manual') = 'manual'
       ) THEN
      RAISE EXCEPTION 'Campo complementar inválido ou não editável: %.', k;
    END IF;
  END LOOP;
  IF p_overrides ? 'contract_id' THEN
    BEGIN
      v_contract_id := (p_overrides ->> 'contract_id')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'O identificador do contrato informado é inválido.';
    END;

    SELECT *
      INTO v_contract
    FROM public.contracts c
    WHERE c.id = v_contract_id
      AND c.tenant_id = p.tenant_id
      AND c.process_id = p.id
    FOR KEY SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'O contrato precisa pertencer à mesma Secretaria e ao processo selecionado.';
    END IF;
  END IF;

  SELECT name, municipality, state, cnpj, ibge_code
    INTO org
  FROM public.tenants
  WHERE id = p.tenant_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'stage', stage,
        'title', title,
        'completed', is_done,
        'sort_order', sort_order
      )
      ORDER BY sort_order, created_at
    ),
    '[]'::jsonb
  )
    INTO checklist
  FROM public.process_items
  WHERE process_id = p.id
    AND tenant_id = p.tenant_id;

  vars := jsonb_build_object(
    'secretaria', COALESCE(org.name, '[PREENCHER: secretaria]'),
    'municipio', COALESCE(org.municipality, '[PREENCHER: municipio]'),
    'uf', COALESCE(org.state, '[PREENCHER: uf]'),
    'cnpj_secretaria', COALESCE(org.cnpj, '[PREENCHER: cnpj_secretaria]'),
    'codigo_ibge', COALESCE(org.ibge_code, '[PREENCHER: codigo_ibge]'),
    'numero_processo', p.number,
    'objeto', p.title,
    'justificativa', COALESCE(p.description, '[PREENCHER: justificativa]'),
    'modalidade', p.modality,
    'etapa_atual', p.stage,
    'situacao_processo', p.status,
    'prioridade', p.priority,
    'unidade_requisitante', COALESCE(p.requesting_unit, '[PREENCHER: unidade requisitante]'),
    'responsavel', COALESCE(p.responsible_name, '[PREENCHER: responsavel]'),
    'usuario_email', COALESCE((SELECT auth.jwt() ->> 'email'), ''),
    'usuario', COALESCE((SELECT auth.jwt() ->> 'email'), ''),
    'data', pg_catalog.to_char(pg_catalog.now(), 'DD/MM/YYYY'),
    'valor_estimado',
      CASE
        WHEN p.estimated_value IS NULL THEN '[PREENCHER: valor estimado]'
        ELSE 'R$ ' || pg_catalog.to_char(p.estimated_value, 'FM999G999G999G990D00')
      END,
    'prazo_desejado',
      COALESCE(pg_catalog.to_char(p.due_date, 'DD/MM/YYYY'), '[PREENCHER: prazo desejado]'),
    'data_geracao', pg_catalog.to_char(pg_catalog.now(), 'DD/MM/YYYY')
  );

  FOR item IN SELECT value FROM jsonb_array_elements(t.variables_schema) LOOP
    k := item ->> 'key';
    IF k IS NOT NULL AND NOT (vars ? k) THEN
      vars := vars || jsonb_build_object(
        k,
        '[PREENCHER: ' || COALESCE(item ->> 'label', k) || ']'
      );
    END IF;
  END LOOP;

  vars := vars || (p_overrides - 'contract_id');

  IF v_contract_id IS NOT NULL THEN
    IF v_contract.supplier_id IS NOT NULL THEN
      SELECT *
        INTO v_supplier
      FROM public.suppliers
      WHERE id = v_contract.supplier_id
        AND tenant_id = p.tenant_id;
    END IF;

    vars := vars || jsonb_build_object(
      'numero_contrato', v_contract.number,
      'objeto_contrato', v_contract.object,
      'valor_contrato', 'R$ ' || pg_catalog.to_char(v_contract.total_value, 'FM999G999G999G990D00'),
      'valor', 'R$ ' || pg_catalog.to_char(v_contract.total_value, 'FM999G999G999G990D00'),
      'data_inicio', pg_catalog.to_char(v_contract.start_date, 'DD/MM/YYYY'),
      'data_fim', pg_catalog.to_char(v_contract.end_date, 'DD/MM/YYYY'),
      'vigencia_inicio', pg_catalog.to_char(v_contract.start_date, 'DD/MM/YYYY'),
      'vigencia_fim', pg_catalog.to_char(v_contract.end_date, 'DD/MM/YYYY'),
      'gestor', COALESCE(v_contract.manager_name, '[PREENCHER: gestor]'),
      'gestor_nome', COALESCE(v_contract.manager_name, '[PREENCHER: gestor_nome]'),
      'gestor_contrato', COALESCE(v_contract.manager_name, '[PREENCHER: gestor_contrato]'),
      'fiscal', COALESCE(v_contract.inspector_name, '[PREENCHER: fiscal]'),
      'fiscal_nome', COALESCE(v_contract.inspector_name, '[PREENCHER: fiscal_nome]'),
      'fiscal_contrato', COALESCE(v_contract.inspector_name, '[PREENCHER: fiscal_contrato]'),
      'portaria_fiscal', COALESCE(v_contract.ordinance, '[PREENCHER: portaria_fiscal]')
    );

    IF v_supplier.id IS NOT NULL THEN
      vars := vars || jsonb_build_object(
        'fornecedor', v_supplier.legal_name,
        'nome_fantasia', COALESCE(v_supplier.trade_name, ''),
        'cnpj', v_supplier.cnpj,
        'fornecedor_email', COALESCE(v_supplier.contact_email, ''),
        'fornecedor_telefone', COALESCE(v_supplier.contact_phone, '')
      );
    END IF;
  END IF;

  snap := jsonb_build_object(
    'id', p.id,
    'tenant_id', p.tenant_id,
    'number', p.number,
    'title', p.title,
    'description', p.description,
    'modality', p.modality,
    'stage', p.stage,
    'status', p.status,
    'priority', p.priority,
    'requesting_unit', p.requesting_unit,
    'responsible_name', p.responsible_name,
    'estimated_value', p.estimated_value,
    'due_date', p.due_date,
    'checklist', checklist,
    'captured_at', pg_catalog.now()
  );

  body := t.content;
  FOR k, v IN SELECT key, value FROM jsonb_each_text(vars) LOOP
    body := replace(body, '{{' || k || '}}', COALESCE(v, '[PREENCHER: ' || k || ']'));
  END LOOP;

  INSERT INTO public.generated_documents (
    tenant_id,
    process_id,
    contract_id,
    supplier_id,
    template_id,
    title,
    content_snapshot,
    status,
    document_type,
    template_version,
    process_snapshot,
    variables_snapshot
  )
  VALUES (
    p.tenant_id,
    p.id,
    v_contract_id,
    v_contract.supplier_id,
    t.id,
    t.title || ' - Processo ' || p.number,
    body,
    'draft',
    t.template_type,
    t.version,
    snap,
    vars
  )
  RETURNING id INTO new_id;

  RETURN new_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.generate_document_from_process(uuid, uuid, jsonb)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.generate_document_from_process(uuid, uuid, jsonb)
  TO authenticated;

-- 8) Provisionamento de novas Secretarias já nasce com a matriz da Fase 2
-- (corpos idênticos aos vigentes, só as listas de permissões mudam).
CREATE OR REPLACE FUNCTION public.create_tenant_with_admin(p_name text, p_slug text, p_admin_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_tenant_id uuid;
  v_membership_id uuid;
  v_admin_role_id uuid;
  v_manager_role_id uuid;
  v_operator_role_id uuid;
  v_viewer_role_id uuid;
  v_slug text;
BEGIN
  IF NOT app_auth.is_platform_admin() THEN
    RAISE EXCEPTION 'Acesso negado: somente superadministrador da plataforma pode provisionar organizacoes.';
  END IF;

  IF p_admin_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM auth.users u
    JOIN public.profiles p ON p.id = u.id
    WHERE u.id = p_admin_user_id
  ) THEN
    RAISE EXCEPTION 'O usuario administrador precisa existir em Auth e possuir perfil.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = p_admin_user_id) THEN
    RAISE EXCEPTION 'Superadministrador global nao pode ser administrador municipal.';
  END IF;

  IF p_name IS NULL OR pg_catalog.length(pg_catalog.btrim(p_name)) NOT BETWEEN 3 AND 160 THEN
    RAISE EXCEPTION 'Nome da organizacao invalido (3 a 160 caracteres).';
  END IF;

  v_slug := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_slug, '')));
  IF v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
     OR pg_catalog.length(v_slug) NOT BETWEEN 3 AND 63 THEN
    RAISE EXCEPTION 'Slug invalido. Use letras minusculas, numeros e hifens entre termos.';
  END IF;

  INSERT INTO public.tenants (name, slug, created_by, status)
  VALUES (pg_catalog.btrim(p_name), v_slug, (SELECT auth.uid()), 'active')
  RETURNING id INTO v_tenant_id;

  INSERT INTO public.tenant_roles (tenant_id, name, slug, description, is_system)
  VALUES (v_tenant_id, 'Administrador da Organizacao', 'admin', 'Administracao completa da organizacao', true)
  RETURNING id INTO v_admin_role_id;

  INSERT INTO public.tenant_roles (tenant_id, name, slug, description, is_system)
  VALUES (v_tenant_id, 'Gestor', 'manager', 'Gestao com operacao completa de fornecedores e compras', true)
  RETURNING id INTO v_manager_role_id;

  INSERT INTO public.tenant_roles (tenant_id, name, slug, description, is_system)
  VALUES (v_tenant_id, 'Operador', 'operator', 'Operacao completa de fornecedores e rotinas administrativas', true)
  RETURNING id INTO v_operator_role_id;

  INSERT INTO public.tenant_roles (tenant_id, name, slug, description, is_system)
  VALUES (v_tenant_id, 'Consulta', 'viewer', 'Consulta com privilegios limitados', true)
  RETURNING id INTO v_viewer_role_id;

  -- Admin recebe todas as permissoes do sistema
  INSERT INTO public.tenant_role_permissions (role_id, permission_id)
  SELECT v_admin_role_id, p.id FROM public.permissions p;

  -- Gestor e Operador recebem operacao completa na Fase 2.1 (Fornecedores + Documentos + Auditoria)
  INSERT INTO public.tenant_role_permissions (role_id, permission_id)
  SELECT v_manager_role_id, p.id FROM public.permissions p
  WHERE p.code IN (
    'org:view', 'users:view', 'procurement:approve_price',
    'suppliers:view', 'suppliers:create', 'suppliers:update', 'suppliers:deactivate', 'suppliers:homologate', 'suppliers:verify',
    'contracts:view', 'contracts:create', 'contracts:update',
    'amendments:create', 'amendments:update', 'commitments:create',
    'documents:generate', 'reports:export',
    'documents:view', 'documents:create', 'documents:update', 'documents:approve', 'documents:sign',
    'audit:view'
  )
  ON CONFLICT DO NOTHING;

  INSERT INTO public.tenant_role_permissions (role_id, permission_id)
  SELECT v_operator_role_id, p.id FROM public.permissions p
  WHERE p.code IN (
    'org:view',
    'suppliers:view', 'suppliers:create', 'suppliers:update', 'suppliers:deactivate', 'suppliers:homologate', 'suppliers:verify',
    'contracts:view', 'contracts:create', 'contracts:update',
    'amendments:create', 'amendments:update', 'commitments:create',
    'documents:generate', 'reports:export',
    'documents:view', 'documents:create', 'documents:update', 'documents:approve', 'documents:sign',
    'audit:view'
  )
  ON CONFLICT DO NOTHING;

  -- Consulta permanece somente leitura
  INSERT INTO public.tenant_role_permissions (role_id, permission_id)
  SELECT v_viewer_role_id, p.id FROM public.permissions p
  WHERE p.code IN ('org:view', 'suppliers:view', 'documents:view', 'contracts:view', 'reports:export')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.tenant_memberships (tenant_id, user_id, status)
  VALUES (v_tenant_id, p_admin_user_id, 'active')
  RETURNING id INTO v_membership_id;

  INSERT INTO public.membership_roles (membership_id, role_id, tenant_id)
  VALUES (v_membership_id, v_admin_role_id, v_tenant_id);

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'tenant_id', v_tenant_id,
    'slug', v_slug,
    'admin_user_id', p_admin_user_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_tenant_onboarding_defaults(p_tenant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_modelos_enabled boolean := true;
  v_role_id uuid;
  v_roles_created integer := 0;
  v_templates_installed integer := 0;
  v_rec record;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sessão autenticada obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    app_auth.is_platform_admin()
    OR (
      app_auth.has_tenant_data_permission(p_tenant_id, 'roles:manage')
      AND app_auth.has_tenant_data_permission(p_tenant_id, 'documents:manage_templates')
    )
  ) THEN
    RAISE EXCEPTION 'Sem permissão para aplicar o onboarding padrão nesta Secretaria.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE((t.enabled_modules->>'modelos')::boolean, true)
  INTO v_modelos_enabled
  FROM public.tenants t
  WHERE t.id = p_tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Secretaria não encontrada.';
  END IF;

  -- 1. Pregoeiro / Agente de Contratação
  SELECT tr.id INTO v_role_id
  FROM public.tenant_roles tr
  WHERE tr.tenant_id = p_tenant_id AND tr.slug = 'pregoeiro'
  LIMIT 1;

  IF v_role_id IS NULL THEN
    INSERT INTO public.tenant_roles (tenant_id, name, slug, description, is_system)
    VALUES (
      p_tenant_id,
      'Pregoeiro / Agente de Contratação',
      'pregoeiro',
      'Condução de processos licitatórios, pesquisa de preços, aprovação de estimativas e portal de cotações',
      false
    )
    RETURNING id INTO v_role_id;
    v_roles_created := v_roles_created + 1;
  END IF;

  INSERT INTO public.tenant_role_permissions (role_id, permission_id)
  SELECT v_role_id, p.id
  FROM public.permissions p
  WHERE p.code IN (
    'org:view', 'users:view', 'procurement:approve_price',
    'suppliers:view', 'suppliers:create', 'suppliers:update',
    'contracts:view', 'contracts:create', 'contracts:update',
    'amendments:create', 'amendments:update', 'commitments:create',
    'documents:generate', 'reports:export',
    'documents:view', 'documents:create', 'documents:update', 'documents:approve', 'documents:sign',
    'audit:view'
  )
  ON CONFLICT DO NOTHING;

  -- 2. Fiscal de Contrato
  SELECT tr.id INTO v_role_id
  FROM public.tenant_roles tr
  WHERE tr.tenant_id = p_tenant_id AND tr.slug = 'fiscal'
  LIMIT 1;

  IF v_role_id IS NULL THEN
    INSERT INTO public.tenant_roles (tenant_id, name, slug, description, is_system)
    VALUES (
      p_tenant_id,
      'Fiscal de Contrato',
      'fiscal',
      'Acompanhamento de execução contratual, saldos, prorrogações, atestes e ocorrências',
      false
    )
    RETURNING id INTO v_role_id;
    v_roles_created := v_roles_created + 1;
  END IF;

  INSERT INTO public.tenant_role_permissions (role_id, permission_id)
  SELECT v_role_id, p.id
  FROM public.permissions p
  WHERE p.code IN (
    'org:view',
    'suppliers:view',
    'contracts:view', 'contracts:create', 'contracts:update',
    'amendments:create', 'amendments:update', 'commitments:create',
    'documents:generate', 'reports:export',
    'documents:view', 'documents:create', 'documents:update', 'documents:sign',
    'audit:view'
  )
  ON CONFLICT DO NOTHING;

  -- 3. Controle Interno
  SELECT tr.id INTO v_role_id
  FROM public.tenant_roles tr
  WHERE tr.tenant_id = p_tenant_id AND tr.slug = 'controle-interno'
  LIMIT 1;

  IF v_role_id IS NULL THEN
    INSERT INTO public.tenant_roles (tenant_id, name, slug, description, is_system)
    VALUES (
      p_tenant_id,
      'Controle Interno',
      'controle-interno',
      'Auditoria preventiva, conformidade Lei nº 14.133/2021 e conferência de dossiês TCE',
      false
    )
    RETURNING id INTO v_role_id;
    v_roles_created := v_roles_created + 1;
  END IF;

  INSERT INTO public.tenant_role_permissions (role_id, permission_id)
  SELECT v_role_id, p.id
  FROM public.permissions p
  WHERE p.code IN (
    'org:view', 'users:view',
    'suppliers:view',
    'documents:view', 'contracts:view', 'reports:export',
    'audit:view'
  )
  ON CONFLICT DO NOTHING;

  -- 4. Operador de Contratos (Fase 2): escopado a contratos, aditivos,
  -- empenhos, minutas e exportação; sem fornecedores, usuários, assinatura,
  -- aprovação, modelos nem exclusão de contrato.
  SELECT tr.id INTO v_role_id
  FROM public.tenant_roles tr
  WHERE tr.tenant_id = p_tenant_id AND tr.slug = 'operador-contratos'
  LIMIT 1;

  IF v_role_id IS NULL THEN
    INSERT INTO public.tenant_roles (tenant_id, name, slug, description, is_system)
    VALUES (
      p_tenant_id,
      'Operador de Contratos',
      'operador-contratos',
      'Contratos, aditivos, empenhos, minutas e exportações, sem administração',
      false
    )
    RETURNING id INTO v_role_id;
    v_roles_created := v_roles_created + 1;
  END IF;

  INSERT INTO public.tenant_role_permissions (role_id, permission_id)
  SELECT v_role_id, p.id
  FROM public.permissions p
  WHERE p.code IN (
    'org:view',
    'documents:view', 'documents:update', 'documents:generate',
    'contracts:view', 'contracts:create', 'contracts:update',
    'amendments:create', 'amendments:update', 'commitments:create',
    'reports:export'
  )
  ON CONFLICT DO NOTHING;

  -- 5. Instalação automática dos modelos oficiais ativos do catálogo (quando módulo modelos ativo)
  IF v_modelos_enabled THEN
    FOR v_rec IN
      SELECT c.*
      FROM public.document_template_catalog c
      WHERE c.is_active = true
        AND NOT EXISTS (
          SELECT 1
          FROM public.document_templates dt
          WHERE dt.tenant_id = p_tenant_id
            AND dt.catalog_template_id = c.id
        )
      ORDER BY c.template_code
    LOOP
      INSERT INTO public.document_templates (
        tenant_id,
        title,
        description,
        content,
        is_active,
        template_type,
        template_code,
        version,
        catalog_template_id,
        legal_basis,
        source_reference,
        variables_schema,
        change_summary,
        is_base_template
      )
      VALUES (
        p_tenant_id,
        v_rec.title,
        v_rec.description,
        v_rec.content,
        true,
        v_rec.template_type,
        v_rec.template_code,
        1,
        v_rec.id,
        v_rec.legal_basis,
        v_rec.source_reference,
        v_rec.variables_schema,
        'Instalado automaticamente no onboarding da Secretaria.',
        true
      );
      v_templates_installed := v_templates_installed + 1;
    END LOOP;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'roles_created', v_roles_created,
    'templates_installed', v_templates_installed
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_tenant_onboarding_defaults(uuid)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.apply_tenant_onboarding_defaults(uuid)
  TO authenticated;

COMMIT;
