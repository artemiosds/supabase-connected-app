-- Migration: 20261208170000_enable_r2_storage_provider.sql
-- Habilita 'r2' em supplier_documents.storage_provider preservando validação de metadados,
-- regex canônico de storage_path e imutabilidade de arquivos privados.

BEGIN;

ALTER TABLE public.supplier_documents
  DROP CONSTRAINT IF EXISTS supplier_documents_provider_valid;

ALTER TABLE public.supplier_documents
  ADD CONSTRAINT supplier_documents_provider_valid
    CHECK (storage_provider IN ('google_drive', 'external_link', 'supabase_storage', 'r2'));

ALTER TABLE public.supplier_documents
  DROP CONSTRAINT IF EXISTS supplier_documents_private_file_metadata_valid;

ALTER TABLE public.supplier_documents
  ADD CONSTRAINT supplier_documents_private_file_metadata_valid CHECK (
    (
      storage_provider IN ('supabase_storage', 'r2')
      AND storage_path IS NOT NULL
      AND file_name IS NOT NULL
      AND length(file_name) BETWEEN 1 AND 255
      AND mime_type IN (
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'image/jpeg',
        'image/png'
      )
      AND file_size IS NOT NULL
      AND external_url IS NULL
      AND drive_file_id IS NULL
    )
    OR (
      storage_provider IN ('google_drive', 'external_link')
      AND storage_path IS NULL
      AND file_name IS NULL
      AND mime_type IS NULL
      AND file_size IS NULL
    )
  );

CREATE OR REPLACE FUNCTION public.fn_guard_supplier_document_storage_metadata()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.storage_provider IN ('supabase_storage', 'r2')
       AND ROW(NEW.storage_provider, NEW.storage_path, NEW.file_name, NEW.mime_type, NEW.file_size)
           IS DISTINCT FROM
           ROW(OLD.storage_provider, OLD.storage_path, OLD.file_name, OLD.mime_type, OLD.file_size) THEN
      RAISE EXCEPTION 'O arquivo privado e seus metadados sao imutaveis; cadastre uma nova versao documental.';
    END IF;

    IF OLD.storage_provider NOT IN ('supabase_storage', 'r2')
       AND NEW.storage_provider IN ('supabase_storage', 'r2') THEN
      RAISE EXCEPTION 'Para anexar arquivo privado, crie um novo registro documental.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

COMMIT;
