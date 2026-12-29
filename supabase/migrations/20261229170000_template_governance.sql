-- Fase 6 das prioridades: governança de modelos de documento.
--
-- Reaproveita o que já existia: document_templates (cabeça atual),
-- document_template_versions (histórico imutável por versão, já com
-- legal_basis), generated_documents.template_id/template_version +
-- content_snapshot (minuta congelada) e a permissão
-- documents:manage_templates (o "modelo.editar" deste projeto, padrão
-- modulo:acao), já exigida em RLS de insert/update de modelos, nas RPCs
-- de instalar/inativar/excluir e refletida na UI por can_manage_templates.
-- Operador comum (operator/manager/pregoeiro/fiscal/operador-contratos)
-- não recebe essa permissão por padrão; só o administrador a tem e
-- papéis personalizados só se o administrador conceder.
--
-- Regra explícita (espelhada em src/lib/template-governance.ts):
-- * Estados rascunho/aprovado/arquivado (draft/approved/archived) na
--   cabeça; is_active segue sendo a suspensão operacional separada.
-- * Modelo novo (criado, duplicado ou instalado do catálogo) nasce em
--   rascunho, dono = criador/instalador quando membro ativo da
--   Secretaria; só gera minuta oficial depois de aprovado.
-- * Aprovar (RPC set_document_template_governance) exige
--   documents:manage_templates, dono membro ativo e base legal
--   preenchida; grava versão aprovada, data e aprovador na cabeça e na
--   linha da versão. Arquivar suspende o uso sem apagar versões;
--   desarquivar reativa e volta a aprovado só se a versão atual é a
--   aprovada, senão a rascunho.
-- * Alterar conteúdo (mesmos campos que já criavam nova versão) em
--   modelo aprovado volta a cabeça a rascunho e cria nova versão; a
--   aprovada anterior continua consultável e é ela que gera a minuta
--   oficial até nova aprovação. Escopos/etapas, ativar/inativar e trocar
--   o dono não invalidam a aprovação. Campos de governança não mudam
--   por UPDATE direto: só pela RPC (flag transacional interna).
-- * Minuta oficial só nasce de versão aprovada de modelo ativo e não
--   arquivado (guard em generated_documents + RPC de geração lendo o
--   snapshot da versão aprovada). A minuta congela template_id, versão
--   aprovada, título, base legal, dono e aprovação; mudar o modelo
--   depois não atualiza minuta já gerada, e a referência é imutável.
-- * Migração de estado: modelos existentes entram aprovados na versão
--   atual com governance_legacy=true, sem inventar dono, base legal nem
--   data de aprovação (ficam nulos e sinalizados como pendência na UI).
--   A geração atual não quebra; reaprovar registra data/aprovador reais
--   depois de definir dono e base legal. Minutas existentes recebem
--   título/base legal da linha da versão usada; aprovação/dono legados
--   ficam nulos, sem invenção.
--
-- Ordem de aplicação: depois das migrations das Fases 1 a 5
-- (20261229130000 a 20261229160000) e das de aditivo/empenhos
-- (20261229120000/20261229121000). Sem esta migration a tela degrada:
-- campos de governança ausentes = comportamento anterior (modelo ativo
-- gera), e as ações de aprovar/arquivar/dono avisam a pendência.
--
-- DOWN (manual, somente após backup; perde estado/dono/aprovação e os
-- snapshots de governança das minutas, não apaga modelo nem minuta):
--   DROP TRIGGER IF EXISTS trg_generated_documents_template_governance
--     ON public.generated_documents;
--   DROP FUNCTION IF EXISTS public.fn_guard_generated_document_template_governance();
--   DROP FUNCTION IF EXISTS public.set_document_template_governance(uuid,uuid,text,uuid);
--   Recriar fn_guard_document_template (20261126170000),
--   app_auth.archive_document_template_version (20261106204304),
--   set_document_template_active e install_document_template
--   (20261126170000), fn_validate_generated_document_required_variables
--   (20261106205404), fn_guard_contract_renewal_addendum
--   (20261119172842), fn_audit_document_module (20261104201411) e
--   generate_document_from_process (20261229140000) nos corpos anteriores;
--   UPDATE public.permissions SET description =
--     'Importar e editar modelos de documentos'
--     WHERE code = 'documents:manage_templates';
--   ALTER TABLE public.generated_documents
--     DROP COLUMN IF EXISTS template_title_snapshot,
--     DROP COLUMN IF EXISTS template_legal_basis,
--     DROP COLUMN IF EXISTS template_approved_at,
--     DROP COLUMN IF EXISTS template_approved_by,
--     DROP COLUMN IF EXISTS template_owner_user_id;
--   ALTER TABLE public.document_template_versions
--     DROP COLUMN IF EXISTS owner_user_id,
--     DROP COLUMN IF EXISTS approved_at,
--     DROP COLUMN IF EXISTS approved_by;
--   ALTER TABLE public.document_templates
--     DROP CONSTRAINT IF EXISTS document_templates_owner_member_fk,
--     DROP COLUMN IF EXISTS governance_status,
--     DROP COLUMN IF EXISTS governance_legacy,
--     DROP COLUMN IF EXISTS owner_user_id,
--     DROP COLUMN IF EXISTS approved_version,
--     DROP COLUMN IF EXISTS approved_at,
--     DROP COLUMN IF EXISTS approved_by;
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

-- 1) Governança na cabeça, na versão e snapshot congelado na minuta.
ALTER TABLE public.document_templates
  ADD COLUMN IF NOT EXISTS governance_status text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS governance_legacy boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS owner_user_id uuid,
  ADD COLUMN IF NOT EXISTS approved_version integer,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.document_templates
  DROP CONSTRAINT IF EXISTS document_templates_governance_status_check,
  DROP CONSTRAINT IF EXISTS document_templates_approved_version_check,
  DROP CONSTRAINT IF EXISTS document_templates_owner_member_fk;
ALTER TABLE public.document_templates
  ADD CONSTRAINT document_templates_governance_status_check
    CHECK (governance_status IN ('draft', 'approved', 'archived')),
  ADD CONSTRAINT document_templates_approved_version_check
    CHECK (
      (approved_version IS NULL OR (approved_version >= 1 AND approved_version <= version))
      AND (governance_status <> 'approved' OR approved_version IS NOT NULL)
    ),
  ADD CONSTRAINT document_templates_owner_member_fk
    FOREIGN KEY (tenant_id, owner_user_id)
    REFERENCES public.tenant_memberships (tenant_id, user_id);

CREATE INDEX IF NOT EXISTS ix_document_templates_governance
  ON public.document_templates (tenant_id, governance_status);
CREATE INDEX IF NOT EXISTS ix_document_templates_owner
  ON public.document_templates (tenant_id, owner_user_id)
  WHERE owner_user_id IS NOT NULL;

ALTER TABLE public.document_template_versions
  ADD COLUMN IF NOT EXISTS owner_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.generated_documents
  ADD COLUMN IF NOT EXISTS template_title_snapshot text,
  ADD COLUMN IF NOT EXISTS template_legal_basis text,
  ADD COLUMN IF NOT EXISTS template_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS template_approved_by uuid,
  ADD COLUMN IF NOT EXISTS template_owner_user_id uuid;

-- 2) Estado legado: existente em uso entra aprovado na versão atual, sem
-- inventar dono/base legal/data. Inativo também entra aprovado (suspenso
-- por is_active); reativar volta a gerar como antes.
ALTER TABLE public.document_templates DISABLE TRIGGER trg_document_templates_audit;
ALTER TABLE public.generated_documents DISABLE TRIGGER trg_generated_documents_audit;

UPDATE public.document_templates
SET governance_status = 'approved',
    governance_legacy = true,
    approved_version = version
WHERE governance_status = 'draft'
  AND approved_version IS NULL;

-- Modelo legado sem linha da versão atual no histórico ganha o snapshot
-- inicial da cabeça, para a versão aprovada legada continuar gerando.
INSERT INTO public.document_template_versions(
  tenant_id, template_id, version, title, description, content,
  template_type, template_code, legal_basis, source_reference,
  variables_schema, change_summary, created_by, created_at)
SELECT tenant_id, id, version, title, description, content,
  template_type, template_code, legal_basis, source_reference,
  variables_schema, COALESCE(change_summary, 'Snapshot inicial preservado na governança de modelos.'),
  updated_by, updated_at
FROM public.document_templates
ON CONFLICT(template_id, version) DO NOTHING;

-- Minutas existentes: título/base legal da versão efetivamente usada.
UPDATE public.generated_documents g
SET template_title_snapshot = v.title,
    template_legal_basis = v.legal_basis
FROM public.document_template_versions v
WHERE g.template_id IS NOT NULL
  AND g.template_version IS NOT NULL
  AND v.template_id = g.template_id
  AND v.tenant_id = g.tenant_id
  AND v.version = g.template_version
  AND g.template_title_snapshot IS NULL;

ALTER TABLE public.document_templates ENABLE TRIGGER trg_document_templates_audit;
ALTER TABLE public.generated_documents ENABLE TRIGGER trg_generated_documents_audit;

UPDATE public.permissions
SET description = 'Importar, editar, aprovar e arquivar modelos de documentos'
WHERE code = 'documents:manage_templates';

-- 3) Guard da cabeça: nasce rascunho, governança só pela RPC e editar
-- conteúdo aprovado volta a rascunho preservando a aprovada anterior.
CREATE OR REPLACE FUNCTION public.fn_guard_document_template()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_internal boolean :=
    COALESCE(pg_catalog.current_setting('primus.template_governance', true), '') = 'on';
  v_content_changed boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := COALESCE(v_actor, NEW.created_by);
    NEW.updated_by := COALESCE(v_actor, NEW.updated_by, NEW.created_by);
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := pg_catalog.now();
    -- Modelo novo nunca nasce aprovado, nem por payload direto.
    NEW.governance_status := 'draft';
    NEW.governance_legacy := false;
    NEW.approved_version := NULL;
    NEW.approved_at := NULL;
    NEW.approved_by := NULL;
    IF NEW.owner_user_id IS NULL AND v_actor IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.tenant_memberships tm
      WHERE tm.tenant_id = NEW.tenant_id AND tm.user_id = v_actor AND tm.status = 'active'
    ) THEN
      NEW.owner_user_id := v_actor;
    END IF;
    IF NEW.owner_user_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.tenant_memberships tm
      WHERE tm.tenant_id = NEW.tenant_id
        AND tm.user_id = NEW.owner_user_id
        AND tm.status = 'active'
    ) THEN
      RAISE EXCEPTION 'O dono do modelo precisa ser membro ativo desta Secretaria.';
    END IF;
  ELSE
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
      OR NEW.created_by IS DISTINCT FROM OLD.created_by
      OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Identidade, Secretaria e dados de criacao do modelo sao imutaveis.';
    END IF;
    IF NOT v_internal AND (
      NEW.governance_status IS DISTINCT FROM OLD.governance_status
      OR NEW.governance_legacy IS DISTINCT FROM OLD.governance_legacy
      OR NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id
      OR NEW.approved_version IS DISTINCT FROM OLD.approved_version
      OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
      OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
    ) THEN
      RAISE EXCEPTION 'Governança do modelo só muda pelas ações de aprovar, arquivar, desarquivar ou definir o dono.';
    END IF;
    -- Mesmos campos que app_auth.bump_document_template_version versiona.
    v_content_changed :=
      ROW(NEW.title, NEW.description, NEW.content, NEW.template_type,
          NEW.template_code, NEW.legal_basis, NEW.source_reference,
          NEW.variables_schema, NEW.is_base_template)
      IS DISTINCT FROM
      ROW(OLD.title, OLD.description, OLD.content, OLD.template_type,
          OLD.template_code, OLD.legal_basis, OLD.source_reference,
          OLD.variables_schema, OLD.is_base_template);
    IF v_content_changed AND NOT v_internal AND OLD.governance_status = 'approved' THEN
      NEW.governance_status := 'draft';
    END IF;
    NEW.updated_by := COALESCE(v_actor, OLD.updated_by);
    NEW.updated_at := pg_catalog.now();
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_guard_document_template()
  FROM PUBLIC, anon, authenticated, service_role;

-- 4) Histórico da versão carrega dono e aprovação daquela versão.
CREATE OR REPLACE FUNCTION app_auth.archive_document_template_version()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $f$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.document_template_versions(
      tenant_id, template_id, version, title, description, content,
      template_type, template_code, legal_basis, source_reference,
      variables_schema, change_summary, created_by, created_at,
      owner_user_id, approved_at, approved_by)
    VALUES(
      NEW.tenant_id, NEW.id, NEW.version, NEW.title, NEW.description,
      NEW.content, NEW.template_type, NEW.template_code, NEW.legal_basis,
      NEW.source_reference, NEW.variables_schema,
      COALESCE(NEW.change_summary, 'Versao inicial.'), NEW.created_by,
      NEW.created_at, NEW.owner_user_id,
      CASE WHEN NEW.version = NEW.approved_version THEN NEW.approved_at END,
      CASE WHEN NEW.version = NEW.approved_version THEN NEW.approved_by END)
    ON CONFLICT(template_id, version) DO NOTHING;
  ELSIF NEW.version IS DISTINCT FROM OLD.version THEN
    INSERT INTO public.document_template_versions(
      tenant_id, template_id, version, title, description, content,
      template_type, template_code, legal_basis, source_reference,
      variables_schema, change_summary, created_by, created_at,
      owner_user_id, approved_at, approved_by)
    VALUES(
      OLD.tenant_id, OLD.id, OLD.version, OLD.title, OLD.description,
      OLD.content, OLD.template_type, OLD.template_code, OLD.legal_basis,
      OLD.source_reference, OLD.variables_schema,
      COALESCE(OLD.change_summary, 'Versao anterior.'), OLD.updated_by,
      OLD.updated_at, OLD.owner_user_id,
      CASE WHEN OLD.version = OLD.approved_version THEN OLD.approved_at END,
      CASE WHEN OLD.version = OLD.approved_version THEN OLD.approved_by END)
    ON CONFLICT(template_id, version) DO NOTHING;
    INSERT INTO public.document_template_versions(
      tenant_id, template_id, version, title, description, content,
      template_type, template_code, legal_basis, source_reference,
      variables_schema, change_summary, created_by, created_at,
      owner_user_id, approved_at, approved_by)
    VALUES(
      NEW.tenant_id, NEW.id, NEW.version, NEW.title, NEW.description,
      NEW.content, NEW.template_type, NEW.template_code, NEW.legal_basis,
      NEW.source_reference, NEW.variables_schema,
      COALESCE(NEW.change_summary, 'Nova versao.'), NEW.updated_by,
      NEW.updated_at, NEW.owner_user_id,
      CASE WHEN NEW.version = NEW.approved_version THEN NEW.approved_at END,
      CASE WHEN NEW.version = NEW.approved_version THEN NEW.approved_by END)
    ON CONFLICT(template_id, version) DO NOTHING;
  END IF;
  RETURN NULL;
END;
$f$;
REVOKE ALL ON FUNCTION app_auth.archive_document_template_version()
  FROM PUBLIC, anon, authenticated, service_role;

-- 5) Ação de governança: aprovar, arquivar, desarquivar ou definir dono.
CREATE OR REPLACE FUNCTION public.set_document_template_governance(
  p_tenant_id uuid,
  p_template_id uuid,
  p_action text,
  p_owner_user_id uuid DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  t public.document_templates%ROWTYPE;
  v_status text;
BEGIN
  IF v_actor IS NULL
     OR p_action NOT IN ('approve', 'archive', 'unarchive', 'set_owner')
     OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:manage_templates')
     OR NOT app_auth.is_tenant_in_good_standing(p_tenant_id)
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'modelos') THEN
    RAISE EXCEPTION 'Sem permissão para governar modelos nesta Secretaria.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO t
  FROM public.document_templates
  WHERE tenant_id = p_tenant_id AND id = p_template_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Modelo não encontrado nesta Secretaria.';
  END IF;

  PERFORM pg_catalog.set_config('primus.template_governance', 'on', true);

  IF p_action = 'approve' THEN
    IF t.governance_status = 'archived' THEN
      RAISE EXCEPTION 'Desarquive o modelo antes de aprovar.';
    END IF;
    IF t.owner_user_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.tenant_memberships tm
      WHERE tm.tenant_id = p_tenant_id
        AND tm.user_id = t.owner_user_id
        AND tm.status = 'active'
    ) THEN
      RAISE EXCEPTION 'Defina um dono membro ativo da Secretaria antes de aprovar o modelo.';
    END IF;
    IF NULLIF(pg_catalog.btrim(COALESCE(t.legal_basis, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Informe a base legal do modelo antes de aprovar.';
    END IF;
    UPDATE public.document_templates
    SET governance_status = 'approved',
        governance_legacy = false,
        approved_version = version,
        approved_at = pg_catalog.now(),
        approved_by = v_actor,
        updated_by = v_actor
    WHERE tenant_id = p_tenant_id AND id = p_template_id
    RETURNING governance_status, approved_at INTO v_status, t.approved_at;
    INSERT INTO public.document_template_versions(
      tenant_id, template_id, version, title, description, content,
      template_type, template_code, legal_basis, source_reference,
      variables_schema, change_summary, created_by, created_at,
      owner_user_id, approved_at, approved_by)
    VALUES(
      t.tenant_id, t.id, t.version, t.title, t.description, t.content,
      t.template_type, t.template_code, t.legal_basis, t.source_reference,
      t.variables_schema, COALESCE(t.change_summary, 'Versao aprovada.'),
      t.updated_by, t.updated_at, t.owner_user_id, t.approved_at, v_actor)
    ON CONFLICT(template_id, version) DO UPDATE
      SET owner_user_id = EXCLUDED.owner_user_id,
          approved_at = EXCLUDED.approved_at,
          approved_by = EXCLUDED.approved_by;
  ELSIF p_action = 'archive' THEN
    UPDATE public.document_templates
    SET governance_status = 'archived', is_active = false, updated_by = v_actor
    WHERE tenant_id = p_tenant_id AND id = p_template_id
    RETURNING governance_status INTO v_status;
  ELSIF p_action = 'unarchive' THEN
    IF t.governance_status <> 'archived' THEN
      RAISE EXCEPTION 'Somente modelo arquivado pode ser desarquivado.';
    END IF;
    UPDATE public.document_templates
    SET governance_status = CASE
          WHEN approved_version IS NOT NULL AND approved_version = version
            THEN 'approved' ELSE 'draft' END,
        is_active = true,
        updated_by = v_actor
    WHERE tenant_id = p_tenant_id AND id = p_template_id
    RETURNING governance_status INTO v_status;
  ELSE -- set_owner (nulo limpa e volta a pendência sinalizada)
    IF p_owner_user_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.tenant_memberships tm
      WHERE tm.tenant_id = p_tenant_id
        AND tm.user_id = p_owner_user_id
        AND tm.status = 'active'
    ) THEN
      RAISE EXCEPTION 'O dono do modelo precisa ser membro ativo desta Secretaria.';
    END IF;
    UPDATE public.document_templates
    SET owner_user_id = p_owner_user_id, updated_by = v_actor
    WHERE tenant_id = p_tenant_id AND id = p_template_id
    RETURNING governance_status INTO v_status;
    IF t.approved_version IS NOT NULL THEN
      UPDATE public.document_template_versions
      SET owner_user_id = p_owner_user_id
      WHERE tenant_id = p_tenant_id
        AND template_id = p_template_id
        AND version = t.approved_version;
    END IF;
  END IF;

  RETURN v_status;
END;
$function$;
REVOKE ALL ON FUNCTION public.set_document_template_governance(uuid, uuid, text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_document_template_governance(uuid, uuid, text, uuid)
  TO authenticated;

-- Inativar/reativar continua existindo; reativar arquivado desarquiva
-- pela mesma regra, para não deixar ativo sem poder gerar.
CREATE OR REPLACE FUNCTION public.set_document_template_active(
  p_tenant_id uuid,
  p_template_id uuid,
  p_is_active boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_updated boolean;
BEGIN
  IF v_actor IS NULL
     OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:manage_templates')
     OR NOT app_auth.is_tenant_in_good_standing(p_tenant_id)
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'modelos') THEN
    RAISE EXCEPTION 'Sem permissão para gerenciar modelos nesta Secretaria.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_catalog.set_config('primus.template_governance', 'on', true);

  UPDATE public.document_templates
  SET is_active = COALESCE(p_is_active, false),
      governance_status = CASE
        WHEN COALESCE(p_is_active, false) AND governance_status = 'archived'
          THEN CASE
            WHEN approved_version IS NOT NULL AND approved_version = version
              THEN 'approved' ELSE 'draft' END
        ELSE governance_status END,
      updated_by = v_actor
  WHERE tenant_id = p_tenant_id
    AND id = p_template_id
  RETURNING is_active INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Modelo não encontrado nesta Secretaria.';
  END IF;

  RETURN v_updated;
END;
$function$;
REVOKE ALL ON FUNCTION public.set_document_template_active(uuid, uuid, boolean)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_document_template_active(uuid, uuid, boolean)
  TO authenticated;

-- 6) Minuta oficial só da versão aprovada, com referência congelada.
CREATE OR REPLACE FUNCTION public.fn_guard_generated_document_template_governance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  t public.document_templates%ROWTYPE;
  v public.document_template_versions%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.template_id IS DISTINCT FROM OLD.template_id
       OR NEW.template_version IS DISTINCT FROM OLD.template_version
       OR NEW.template_title_snapshot IS DISTINCT FROM OLD.template_title_snapshot
       OR NEW.template_legal_basis IS DISTINCT FROM OLD.template_legal_basis
       OR NEW.template_approved_at IS DISTINCT FROM OLD.template_approved_at
       OR NEW.template_approved_by IS DISTINCT FROM OLD.template_approved_by
       OR NEW.template_owner_user_id IS DISTINCT FROM OLD.template_owner_user_id THEN
      RAISE EXCEPTION 'A referência ao modelo e à versão aprovada da minuta é imutável.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.template_id IS NULL THEN
    NEW.template_version := NULL;
    NEW.template_title_snapshot := NULL;
    NEW.template_legal_basis := NULL;
    NEW.template_approved_at := NULL;
    NEW.template_approved_by := NULL;
    NEW.template_owner_user_id := NULL;
    RETURN NEW;
  END IF;

  SELECT * INTO t
  FROM public.document_templates
  WHERE id = NEW.template_id AND tenant_id = NEW.tenant_id
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O modelo e o documento precisam pertencer a mesma Secretaria.';
  END IF;
  IF NOT t.is_active OR t.governance_status = 'archived' OR t.approved_version IS NULL THEN
    RAISE EXCEPTION 'Somente modelo ativo com versão aprovada gera minuta oficial. Aprove o modelo ou escolha outro.';
  END IF;
  IF NEW.template_version IS DISTINCT FROM t.approved_version THEN
    RAISE EXCEPTION 'A minuta precisa nascer da versão aprovada (v%) do modelo; a cabeça atual é a v% (%).',
      t.approved_version, t.version, t.governance_status;
  END IF;

  SELECT * INTO v
  FROM public.document_template_versions
  WHERE template_id = t.id AND tenant_id = t.tenant_id AND version = t.approved_version;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A versão aprovada do modelo não foi encontrada no histórico.';
  END IF;

  -- Snapshot vem do banco, nunca do payload do cliente.
  NEW.document_type := v.template_type;
  NEW.template_title_snapshot := v.title;
  NEW.template_legal_basis := v.legal_basis;
  NEW.template_approved_at := t.approved_at;
  NEW.template_approved_by := t.approved_by;
  NEW.template_owner_user_id := t.owner_user_id;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_guard_generated_document_template_governance()
  FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS trg_generated_documents_template_governance
  ON public.generated_documents;
CREATE TRIGGER trg_generated_documents_template_governance
  BEFORE INSERT OR UPDATE ON public.generated_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_generated_document_template_governance();

-- Campos obrigatórios validados pelo esquema da versão aprovada.
CREATE OR REPLACE FUNCTION public.fn_validate_generated_document_required_variables()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_schema jsonb;
  v_item jsonb;
  v_key text;
  v_value text;
BEGIN
  IF NEW.process_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT v.variables_schema
    INTO v_schema
  FROM public.document_templates t
  JOIN public.document_template_versions v
    ON v.template_id = t.id AND v.tenant_id = t.tenant_id
   AND v.version = t.approved_version
  WHERE t.id = NEW.template_id
    AND t.tenant_id = NEW.tenant_id
    AND t.is_active
    AND t.governance_status <> 'archived'
    AND t.approved_version IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'O modelo do documento nao esta ativo, aprovado ou nao pertence a Secretaria.';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_schema)
  LOOP
    IF v_item->>'required' = 'true' THEN
      v_key := v_item->>'key';
      v_value := NEW.variables_snapshot->>v_key;

      IF v_key IS NULL OR v_value IS NULL OR pg_catalog.btrim(v_value) = ''
         OR v_value LIKE '[PREENCHER:%' THEN
        RAISE EXCEPTION 'Campo obrigatorio nao preenchido no documento: %.',
          COALESCE(v_item->>'label', v_key, 'campo sem identificador')
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_validate_generated_document_required_variables()
  FROM PUBLIC, anon, authenticated, service_role;

-- Prorrogação: tipo e campos vêm da versão aprovada, não do rascunho.
CREATE OR REPLACE FUNCTION public.fn_guard_contract_renewal_addendum()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_template_ok boolean;
  v_can_generate boolean;
  v_blockers text[];
  v_contract_process_id uuid;
  v_template_variables jsonb;
  v_variable record;
  v_variable_key text;
  v_variable_value text;
BEGIN
  IF NEW.document_type IS DISTINCT FROM 'term_addendum_renewal' THEN
    RETURN NEW;
  END IF;

  IF NEW.template_id IS NULL OR NEW.contract_id IS NULL THEN
    RAISE EXCEPTION 'A minuta de prorrogação exige modelo e contrato vinculados.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.document_templates t
    JOIN public.document_template_versions v
      ON v.template_id = t.id AND v.tenant_id = t.tenant_id
     AND v.version = t.approved_version
    WHERE t.tenant_id = NEW.tenant_id
      AND t.id = NEW.template_id
      AND v.template_type = 'term_addendum_renewal'
      AND t.is_active
      AND t.governance_status <> 'archived'
      AND t.approved_version IS NOT NULL
  ) INTO v_template_ok;

  IF NOT v_template_ok THEN
    RAISE EXCEPTION 'Selecione um modelo ativo e aprovado de termo aditivo de prorrogação desta Secretaria.';
  END IF;

  SELECT v.variables_schema
    INTO v_template_variables
  FROM public.document_templates t
  JOIN public.document_template_versions v
    ON v.template_id = t.id AND v.tenant_id = t.tenant_id
   AND v.version = t.approved_version
  WHERE t.tenant_id = NEW.tenant_id
    AND t.id = NEW.template_id
    AND t.is_active
    AND t.governance_status <> 'archived'
    AND t.approved_version IS NOT NULL;

  SELECT c.process_id INTO v_contract_process_id
  FROM public.contracts c
  WHERE c.tenant_id = NEW.tenant_id
    AND c.id = NEW.contract_id
    AND c.instrument_type = 'contrato';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'O contrato vinculado não pertence à Secretaria ou não é um contrato elegível.';
  END IF;

  IF NEW.process_id IS DISTINCT FROM v_contract_process_id THEN
    RAISE EXCEPTION 'O processo vinculado ao documento deve ser o mesmo do contrato selecionado.';
  END IF;

  IF NEW.content_snapshot IS NULL
     OR pg_catalog.btrim(NEW.content_snapshot) = ''
     OR (pg_catalog.strpos(NEW.content_snapshot, '{{') > 0
         AND pg_catalog.strpos(NEW.content_snapshot, '}}') > 0) THEN
    RAISE EXCEPTION 'A minuta possui campos automáticos ou complementares não preenchidos. Revise o conteúdo antes de gerar.';
  END IF;

  FOR v_variable IN
    SELECT value AS item
    FROM pg_catalog.jsonb_array_elements(COALESCE(v_template_variables, '[]'::jsonb))
  LOOP
    IF v_variable.item->>'required' = 'true' THEN
      v_variable_key := v_variable.item->>'key';
      v_variable_value := NEW.variables_snapshot->>v_variable_key;
      IF v_variable_key IS NULL
         OR v_variable_value IS NULL
         OR pg_catalog.btrim(v_variable_value) = ''
         OR v_variable_value LIKE '[PREENCHER:%' THEN
        RAISE EXCEPTION 'Campo obrigatório não preenchido na minuta de renovação: %.',
          COALESCE(v_variable.item->>'label', v_variable_key, 'campo sem identificador')
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END LOOP;

  SELECT v.can_generate, v.blockers
    INTO v_can_generate, v_blockers
  FROM public.validate_contract_renewal_addendum(NEW.tenant_id, NEW.contract_id) v;

  IF NOT COALESCE(v_can_generate, false) THEN
    RAISE EXCEPTION 'A minuta de prorrogação foi bloqueada: %',
      pg_catalog.array_to_string(COALESCE(v_blockers, ARRAY[]::text[]), ' | ')
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_guard_contract_renewal_addendum()
  FROM PUBLIC, anon, authenticated, service_role;

-- 7) Auditoria da minuta enxerga modelo, versão, aprovação e base legal
-- (metadados, sem conteúdo do documento).
CREATE OR REPLACE FUNCTION public.fn_audit_document_module()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_fields jsonb;
  v_entity text := TG_TABLE_NAME;
  v_tenant_id uuid;
  v_id uuid;
  v_details jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_fields := '["created"]'::jsonb;
    v_tenant_id := NEW.tenant_id;
    v_id := NEW.id;
  ELSE
    SELECT COALESCE(pg_catalog.jsonb_agg(n.key ORDER BY n.key), '[]'::jsonb)
      INTO v_fields
    FROM pg_catalog.jsonb_each(pg_catalog.to_jsonb(NEW)) n(key, value)
    WHERE n.key NOT IN ('updated_at', 'updated_by')
      AND (pg_catalog.to_jsonb(OLD)->n.key) IS DISTINCT FROM n.value;
    v_tenant_id := NEW.tenant_id;
    v_id := NEW.id;
  END IF;
  v_details := pg_catalog.jsonb_build_object('changed_fields', v_fields);
  -- Extração via jsonb: a função é compartilhada com supplier_documents,
  -- que não tem os campos de modelo/governança.
  IF v_entity = 'generated_documents'
     AND pg_catalog.to_jsonb(NEW)->>'template_id' IS NOT NULL THEN
    v_details := v_details || pg_catalog.jsonb_build_object(
      'template_id', pg_catalog.to_jsonb(NEW)->'template_id',
      'template_title', pg_catalog.to_jsonb(NEW)->'template_title_snapshot',
      'template_version', pg_catalog.to_jsonb(NEW)->'template_version',
      'template_legal_basis', pg_catalog.to_jsonb(NEW)->'template_legal_basis',
      'template_approved_at', pg_catalog.to_jsonb(NEW)->'template_approved_at',
      'template_approved_by', pg_catalog.to_jsonb(NEW)->'template_approved_by',
      'template_owner_user_id', pg_catalog.to_jsonb(NEW)->'template_owner_user_id'
    );
  ELSIF v_entity = 'document_templates' THEN
    v_details := v_details || pg_catalog.jsonb_build_object(
      'governance_status', pg_catalog.to_jsonb(NEW)->'governance_status',
      'version', pg_catalog.to_jsonb(NEW)->'version',
      'approved_version', pg_catalog.to_jsonb(NEW)->'approved_version',
      'approved_at', pg_catalog.to_jsonb(NEW)->'approved_at',
      'owner_user_id', pg_catalog.to_jsonb(NEW)->'owner_user_id'
    );
  END IF;
  INSERT INTO public.audit_events(
    tenant_id, actor_id, action, entity, entity_id, details, created_at)
  VALUES(
    v_tenant_id, (SELECT auth.uid()), TG_OP, v_entity, v_id::text,
    v_details, pg_catalog.now());
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_audit_document_module()
  FROM PUBLIC, anon, authenticated, service_role;

-- 8) Geração a partir de processo lê o snapshot da versão aprovada
-- (corpo vigente da Fase 2; muda só a fonte do modelo).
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
  av public.document_template_versions%ROWTYPE;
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
    AND is_active
    AND governance_status <> 'archived'
    AND approved_version IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Modelo inexistente, inativo, arquivado, sem versão aprovada ou de outra Secretaria.';
  END IF;

  SELECT *
    INTO av
  FROM public.document_template_versions
  WHERE template_id = t.id
    AND tenant_id = t.tenant_id
    AND version = t.approved_version;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A versão aprovada do modelo não foi encontrada no histórico.';
  END IF;

  IF jsonb_typeof(av.variables_schema) <> 'array' THEN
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
         FROM jsonb_array_elements(av.variables_schema) AS declared(value)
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

  FOR item IN SELECT value FROM jsonb_array_elements(av.variables_schema) LOOP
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

  body := av.content;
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
    av.title || ' - Processo ' || p.number,
    body,
    'draft',
    av.template_type,
    av.version,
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

COMMENT ON COLUMN public.document_templates.governance_status IS
  'Governança do modelo: draft, approved ou archived (Fase 6).';
COMMENT ON COLUMN public.document_templates.owner_user_id IS
  'Dono do modelo (membro da Secretaria); nulo = pendência sinalizada.';
COMMENT ON COLUMN public.document_templates.approved_version IS
  'Versão aprovada que gera minuta oficial; pode ser anterior à cabeça em rascunho.';
COMMENT ON COLUMN public.document_templates.governance_legacy IS
  'Aprovado na migração da Fase 6 sem dono/data inventados; reaprovar registra o ato real.';
COMMENT ON COLUMN public.generated_documents.template_legal_basis IS
  'Base legal congelada da versão aprovada usada na minuta.';
COMMENT ON COLUMN public.generated_documents.template_approved_at IS
  'Data de aprovação congelada da versão do modelo usada na minuta; nula em aprovação legada.';

COMMIT;
