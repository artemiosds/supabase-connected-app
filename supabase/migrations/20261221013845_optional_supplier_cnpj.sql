-- CNPJ optional on supplier registration. An empty text value means absent,
-- not a fiscal identifier. Preserve typed consumers, existing IDs and tenant RLS.
ALTER TABLE public.suppliers ALTER COLUMN cnpj SET DEFAULT '';

-- Install replacement uniqueness before dropping existing constraint.
CREATE UNIQUE INDEX suppliers_tenant_cnpj_present_unique
  ON public.suppliers (tenant_id, cnpj) WHERE cnpj <> '';
ALTER TABLE public.suppliers DROP CONSTRAINT suppliers_tenant_cnpj_unique;
ALTER INDEX public.suppliers_tenant_cnpj_present_unique RENAME TO suppliers_tenant_cnpj_unique;

ALTER TABLE public.suppliers DROP CONSTRAINT suppliers_cnpj_normalized;
ALTER TABLE public.suppliers ADD CONSTRAINT suppliers_cnpj_normalized
  CHECK (cnpj = '' OR (cnpj = public.normalize_cnpj(cnpj) AND public.is_valid_cnpj(cnpj)));

CREATE OR REPLACE FUNCTION public.fn_protect_supplier_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.cnpj := COALESCE(public.normalize_cnpj(NEW.cnpj), '');
    NEW.created_by := (SELECT auth.uid());
    NEW.updated_by := (SELECT auth.uid());
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := pg_catalog.now();
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'A identidade, a Secretaria e os dados de criacao do fornecedor sao imutaveis.';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NOT app_auth.has_supplier_permission(OLD.tenant_id, 'suppliers:deactivate') THEN
    RAISE EXCEPTION 'Voce nao possui permissao para inativar ou reativar fornecedores.';
  END IF;
  NEW.cnpj := COALESCE(public.normalize_cnpj(NEW.cnpj), '');
  NEW.updated_by := (SELECT auth.uid());
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$function$;

-- Permit recording direct quotations before fiscal identification is available.
-- Existing approval and PNCP gates still require sufficient formal evidence.
CREATE OR REPLACE FUNCTION public.fn_guard_procurement_quote_source_metadata()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.quoted_at > CURRENT_DATE THEN
    RAISE EXCEPTION 'A data da cotação não pode ser futura.';
  END IF;

  IF TG_OP='UPDATE' AND ROW(
      NEW.source_type,NEW.reference_identifier,NEW.accessed_at,NEW.source_tax_id,
      NEW.source_contact_name,NEW.source_contact_email,NEW.source_contact_phone,NEW.source_address,
      NEW.supplier_selection_justification,NEW.supplier_consultation_sent_at,
      NEW.evidence_storage_path,NEW.evidence_file_name,NEW.evidence_mime_type,NEW.evidence_file_size,
      NEW.supplier_consultation_response_deadline
    ) IS NOT DISTINCT FROM ROW(
      OLD.source_type,OLD.reference_identifier,OLD.accessed_at,OLD.source_tax_id,
      OLD.source_contact_name,OLD.source_contact_email,OLD.source_contact_phone,OLD.source_address,
      OLD.supplier_selection_justification,OLD.supplier_consultation_sent_at,
      OLD.evidence_storage_path,OLD.evidence_file_name,OLD.evidence_mime_type,OLD.evidence_file_size,
      OLD.supplier_consultation_response_deadline
    ) THEN
    RETURN NEW;
  END IF;

  IF NEW.source_type IN ('painel_precos','contratacoes_publicas','midia_especializada','site_especializado','banco_precos_saude')
    AND NEW.accessed_at IS NULL THEN
    RAISE EXCEPTION 'Registre a data e hora de acesso da fonte consultada.';
  END IF;

  IF NEW.source_type='fornecedor' AND pg_catalog.length(pg_catalog.btrim(COALESCE(NEW.supplier_selection_justification,'')))<10 THEN
    RAISE EXCEPTION 'A cotação direta exige justificativa da escolha do fornecedor (mínimo de 10 caracteres).';
  END IF;
  IF NEW.source_type='fornecedor' AND (
    NEW.supplier_consultation_sent_at IS NULL
    OR NEW.supplier_consultation_response_deadline IS NULL
    OR NEW.supplier_consultation_response_deadline<NEW.supplier_consultation_sent_at
  ) THEN
    RAISE EXCEPTION 'A cotação direta exige data de envio da solicitação e prazo de resposta compatível.';
  END IF;
  IF NEW.source_type='fornecedor' AND (
    NULLIF(pg_catalog.btrim(NEW.source_contact_name),'') IS NULL
    OR NULLIF(pg_catalog.btrim(NEW.source_contact_email),'') IS NULL
    OR NULLIF(pg_catalog.btrim(NEW.source_contact_phone),'') IS NULL
    OR NULLIF(pg_catalog.btrim(NEW.source_address),'') IS NULL
  ) THEN
    RAISE EXCEPTION 'A proposta formal exige responsável, e-mail, telefone e endereço do fornecedor.';
  END IF;

  IF NEW.evidence_storage_path IS NOT NULL AND (
    split_part(NEW.evidence_storage_path,'/',1) IS DISTINCT FROM NEW.tenant_id::text
    OR split_part(NEW.evidence_storage_path,'/',2) IS DISTINCT FROM 'procurement-quotes'
    OR split_part(NEW.evidence_storage_path,'/',3) IS DISTINCT FROM NEW.procurement_item_id::text
    OR split_part(NEW.evidence_storage_path,'/',4) IS DISTINCT FROM NEW.id::text
    OR NEW.evidence_storage_path !~* '[.](pdf|doc|docx|xls|xlsx|jpg|jpeg|png)$'
  ) THEN
    RAISE EXCEPTION 'O comprovante precisa estar vinculado à Secretaria, ao item e à cotação corretos.';
  END IF;

  IF NEW.source_type='nota_fiscal_eletronica'
    AND (NULLIF(pg_catalog.btrim(NEW.reference_identifier),'') IS NULL OR NEW.accessed_at IS NULL) THEN
    RAISE EXCEPTION 'Informe a identificação da nota fiscal e a data/hora da consulta.';
  END IF;

  IF NEW.source_type='outro' AND NULLIF(pg_catalog.btrim(NEW.reference_identifier),'') IS NULL
    AND NULLIF(pg_catalog.btrim(NEW.reference_url),'') IS NULL AND NULLIF(pg_catalog.btrim(NEW.notes),'') IS NULL THEN
    RAISE EXCEPTION 'Identifique a fonte ou registre observação que permita rastrear a consulta.';
  END IF;
  RETURN NEW;
END;
$function$;
