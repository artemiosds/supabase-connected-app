-- Fase 1: vínculo real e bidirecional entre aditivo formalizado e minuta gerada.
-- DOWN (manual, somente após backup e sem minutas vinculadas):
--   DROP TRIGGER trg_generated_documents_amendment_link ON public.generated_documents;
--   DROP FUNCTION public.fn_guard_generated_document_amendment_link();
--   DROP INDEX public.uq_generated_documents_active_amendment;
--   DROP INDEX public.ix_generated_documents_amendment;
--   ALTER TABLE public.generated_documents DROP CONSTRAINT generated_documents_amendment_tenant_fk;
--   ALTER TABLE public.generated_documents DROP COLUMN amendment_snapshot, DROP COLUMN amendment_id;
--   ALTER TABLE public.contract_amendments DROP CONSTRAINT contract_amendments_tenant_id_unique;
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

ALTER TABLE public.contract_amendments
  ADD CONSTRAINT contract_amendments_tenant_id_unique UNIQUE (tenant_id, id);

ALTER TABLE public.generated_documents
  ADD COLUMN amendment_id uuid,
  ADD COLUMN amendment_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.generated_documents
  ADD CONSTRAINT generated_documents_amendment_tenant_fk
  FOREIGN KEY (tenant_id, amendment_id)
  REFERENCES public.contract_amendments (tenant_id, id)
  ON DELETE RESTRICT;

CREATE INDEX ix_generated_documents_amendment
  ON public.generated_documents (tenant_id, amendment_id)
  WHERE amendment_id IS NOT NULL;

-- Uma única minuta ativa por aditivo; cancelar preserva o histórico e libera nova geração.
CREATE UNIQUE INDEX uq_generated_documents_active_amendment
  ON public.generated_documents (tenant_id, amendment_id)
  WHERE amendment_id IS NOT NULL AND status <> 'cancelled';

CREATE OR REPLACE FUNCTION public.fn_guard_generated_document_amendment_link()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_amendment public.contract_amendments%ROWTYPE;
  v_contract public.contracts%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.amendment_id IS DISTINCT FROM OLD.amendment_id
       OR NEW.amendment_snapshot IS DISTINCT FROM OLD.amendment_snapshot THEN
      RAISE EXCEPTION 'O vínculo e o snapshot de origem da minuta são imutáveis.';
    END IF;
  END IF;

  IF NEW.amendment_id IS NULL THEN
    IF NEW.amendment_snapshot <> '{}'::jsonb THEN
      RAISE EXCEPTION 'Snapshot de aditivo exige uma minuta vinculada ao aditivo.';
    END IF;
    RETURN NEW;
  END IF;

  SELECT * INTO v_amendment
  FROM public.contract_amendments a
  WHERE a.tenant_id = NEW.tenant_id AND a.id = NEW.amendment_id
  FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O aditivo selecionado não pertence a esta Secretaria.';
  END IF;

  SELECT * INTO v_contract
  FROM public.contracts c
  WHERE c.tenant_id = NEW.tenant_id AND c.id = v_amendment.contract_id
  FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O contrato do aditivo não pertence a esta Secretaria.';
  END IF;

  IF NEW.contract_id IS DISTINCT FROM v_amendment.contract_id THEN
    RAISE EXCEPTION 'A minuta precisa estar vinculada ao contrato do aditivo.';
  END IF;
  IF NEW.process_id IS DISTINCT FROM v_contract.process_id THEN
    RAISE EXCEPTION 'A minuta, o contrato e o processo precisam ter o mesmo vínculo.';
  END IF;
  IF NEW.supplier_id IS NULL THEN
    NEW.supplier_id := v_contract.supplier_id;
  ELSIF NEW.supplier_id IS DISTINCT FROM v_contract.supplier_id THEN
    RAISE EXCEPTION 'O fornecedor da minuta precisa ser o fornecedor do contrato.';
  END IF;
  IF jsonb_typeof(NEW.amendment_snapshot) <> 'object'
     OR NEW.amendment_snapshot = '{}'::jsonb THEN
    RAISE EXCEPTION 'A minuta do aditivo exige snapshot de origem.';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_guard_generated_document_amendment_link()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_generated_documents_amendment_link
  ON public.generated_documents;
CREATE TRIGGER trg_generated_documents_amendment_link
  BEFORE INSERT OR UPDATE OF tenant_id, amendment_id, amendment_snapshot,
    contract_id, process_id, supplier_id
  ON public.generated_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_generated_document_amendment_link();

COMMENT ON COLUMN public.generated_documents.amendment_id IS
  'Aditivo formalizado que originou a minuta; nulo em documento avulso.';
COMMENT ON COLUMN public.generated_documents.amendment_snapshot IS
  'Snapshot imutável da origem para sinalizar minuta desatualizada sem sobrescrevê-la.';

COMMIT;
