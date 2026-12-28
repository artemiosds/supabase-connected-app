-- Migration: 20261228190000_official_letters_control.sql
-- Controle pratico de oficios expedidos: sequencia anual por Secretaria/setor,
-- numero atribuido atomicamente somente na emissao e historico sem exclusao.
--
-- DOWN/rollback (manual, somente antes do uso operacional ou apos exportar e
-- preservar integralmente os registros; nunca apagar historico em producao):
--   DROP FUNCTION IF EXISTS public.update_official_letter_status(uuid, uuid, text, text, text);
--   DROP FUNCTION IF EXISTS public.issue_official_letter(uuid, text, text, text, text, date);
--   DROP TABLE IF EXISTS public.official_letters;
--   DROP TABLE IF EXISTS public.official_letter_sequences;
--   DROP FUNCTION IF EXISTS app_auth.normalize_official_letter_sector(text);

BEGIN;

-- Normalizacao estavel para nao criar sequencias distintas para variacoes como
-- "Planejamento", " PLANEJAMENTO " e "Planejámento".
CREATE OR REPLACE FUNCTION app_auth.normalize_official_letter_sector(p_sector text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT pg_catalog.btrim(
    pg_catalog.regexp_replace(
      pg_catalog.translate(
        pg_catalog.lower(pg_catalog.btrim(COALESCE(p_sector, ''))),
        'áàâãäéèêëíìîïóòôõöúùûüçñ',
        'aaaaaeeeeiiiiooooouuuucn'
      ),
      '[^a-z0-9]+',
      '-',
      'g'
    ),
    '-'
  );
$$;

REVOKE ALL ON FUNCTION app_auth.normalize_official_letter_sector(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE public.official_letter_sequences (
  tenant_id    uuid        NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  sector_key   text        NOT NULL,
  sector_name  text        NOT NULL,
  year         integer     NOT NULL,
  last_number  integer     NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at   timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT pk_official_letter_sequences
    PRIMARY KEY (tenant_id, sector_key, year),
  CONSTRAINT ux_official_letter_sequences_tenant_sector_year
    UNIQUE (tenant_id, sector_key, year),
  CONSTRAINT ck_official_letter_sequences_sector_key CHECK (
    pg_catalog.char_length(sector_key) BETWEEN 2 AND 80
    AND sector_key = app_auth.normalize_official_letter_sector(sector_name)
  ),
  CONSTRAINT ck_official_letter_sequences_sector_name CHECK (
    pg_catalog.char_length(pg_catalog.btrim(sector_name)) BETWEEN 2 AND 100
  ),
  CONSTRAINT ck_official_letter_sequences_year CHECK (year BETWEEN 2020 AND 2100),
  CONSTRAINT ck_official_letter_sequences_last_number CHECK (last_number >= 0)
);

CREATE TABLE public.official_letters (
  id                    uuid        NOT NULL DEFAULT pg_catalog.gen_random_uuid(),
  tenant_id             uuid        NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  number                integer     NOT NULL,
  year                  integer     NOT NULL,
  sector_key            text        NOT NULL,
  sector_name           text        NOT NULL,
  subject               text        NOT NULL,
  recipient             text        NOT NULL,
  related_reference     text,
  response_due_date     date,
  status                text        NOT NULL DEFAULT 'issued',
  issued_by             uuid        NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  issued_at             timestamptz NOT NULL DEFAULT pg_catalog.now(),
  sent_at               timestamptz,
  delivery_method       text,
  responded_at          timestamptz,
  cancelled_at          timestamptz,
  cancelled_by          uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  cancellation_reason   text,
  status_updated_by     uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  status_updated_at     timestamptz,
  created_at            timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at            timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT pk_official_letters PRIMARY KEY (id),
  CONSTRAINT ux_official_letters_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT ux_official_letters_number
    UNIQUE (tenant_id, sector_key, year, number),
  CONSTRAINT fk_official_letters_sequence
    FOREIGN KEY (tenant_id, sector_key, year)
    REFERENCES public.official_letter_sequences (tenant_id, sector_key, year)
    ON DELETE RESTRICT,
  CONSTRAINT ck_official_letters_number CHECK (number > 0),
  CONSTRAINT ck_official_letters_year CHECK (year BETWEEN 2020 AND 2100),
  CONSTRAINT ck_official_letters_sector_key CHECK (
    pg_catalog.char_length(sector_key) BETWEEN 2 AND 80
    AND sector_key = app_auth.normalize_official_letter_sector(sector_name)
  ),
  CONSTRAINT ck_official_letters_sector_name CHECK (
    pg_catalog.char_length(pg_catalog.btrim(sector_name)) BETWEEN 2 AND 100
  ),
  CONSTRAINT ck_official_letters_subject CHECK (
    pg_catalog.char_length(pg_catalog.btrim(subject)) BETWEEN 3 AND 300
  ),
  CONSTRAINT ck_official_letters_recipient CHECK (
    pg_catalog.char_length(pg_catalog.btrim(recipient)) BETWEEN 2 AND 200
  ),
  CONSTRAINT ck_official_letters_related_reference CHECK (
    related_reference IS NULL
    OR pg_catalog.char_length(pg_catalog.btrim(related_reference)) BETWEEN 1 AND 300
  ),
  CONSTRAINT ck_official_letters_status CHECK (
    status IN ('issued', 'sent', 'awaiting_response', 'responded', 'cancelled')
  ),
  CONSTRAINT ck_official_letters_delivery_method CHECK (
    delivery_method IS NULL
    OR pg_catalog.char_length(pg_catalog.btrim(delivery_method)) BETWEEN 2 AND 100
  ),
  CONSTRAINT ck_official_letters_cancellation CHECK (
    (status = 'cancelled'
      AND cancelled_at IS NOT NULL
      AND cancellation_reason IS NOT NULL
      AND pg_catalog.char_length(pg_catalog.btrim(cancellation_reason)) BETWEEN 3 AND 500)
    OR
    (status <> 'cancelled'
      AND cancelled_at IS NULL
      AND cancelled_by IS NULL
      AND cancellation_reason IS NULL)
  ),
  CONSTRAINT ck_official_letters_sent_state CHECK (
    status = 'issued'
    OR status = 'cancelled'
    OR sent_at IS NOT NULL
  ),
  CONSTRAINT ck_official_letters_responded_state CHECK (
    (status = 'responded' AND responded_at IS NOT NULL)
    OR (status <> 'responded' AND responded_at IS NULL)
  )
);

CREATE INDEX idx_official_letters_tenant_year_sector_number
  ON public.official_letters (tenant_id, year DESC, sector_key, number DESC);

CREATE INDEX idx_official_letters_tenant_status_due
  ON public.official_letters (tenant_id, status, response_due_date)
  WHERE status IN ('sent', 'awaiting_response');

CREATE INDEX idx_official_letters_tenant_issued_at
  ON public.official_letters (tenant_id, issued_at DESC);

DROP TRIGGER IF EXISTS trg_official_letter_sequences_updated_at
  ON public.official_letter_sequences;
CREATE TRIGGER trg_official_letter_sequences_updated_at
  BEFORE UPDATE ON public.official_letter_sequences
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_official_letters_updated_at
  ON public.official_letters;
CREATE TRIGGER trg_official_letters_updated_at
  BEFORE UPDATE ON public.official_letters
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

ALTER TABLE public.official_letter_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.official_letter_sequences FORCE ROW LEVEL SECURITY;
ALTER TABLE public.official_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.official_letters FORCE ROW LEVEL SECURITY;

CREATE POLICY p_official_letter_sequences_select
  ON public.official_letter_sequences
  FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:view'))
    OR (SELECT app_auth.is_platform_admin())
  );

CREATE POLICY p_official_letters_select
  ON public.official_letters
  FOR SELECT TO authenticated
  USING (
    (SELECT app_auth.has_tenant_data_permission(tenant_id, 'documents:view'))
    OR (SELECT app_auth.is_platform_admin())
  );

REVOKE ALL ON TABLE public.official_letter_sequences FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.official_letters FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.official_letter_sequences TO authenticated;
GRANT SELECT ON TABLE public.official_letters TO authenticated;

CREATE OR REPLACE FUNCTION public.issue_official_letter(
  p_tenant_id uuid,
  p_sector_name text,
  p_subject text,
  p_recipient text,
  p_related_reference text DEFAULT NULL,
  p_response_due_date date DEFAULT NULL
)
RETURNS public.official_letters
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_sector_name text := pg_catalog.btrim(COALESCE(p_sector_name, ''));
  v_sector_key text;
  v_subject text := pg_catalog.btrim(COALESCE(p_subject, ''));
  v_recipient text := pg_catalog.btrim(COALESCE(p_recipient, ''));
  v_related_reference text := NULLIF(pg_catalog.btrim(COALESCE(p_related_reference, '')), '');
  v_year integer := pg_catalog.date_part(
    'year', pg_catalog.now() AT TIME ZONE 'America/Sao_Paulo'
  )::integer;
  v_number integer;
  v_letter public.official_letters%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sessao invalida.' USING ERRCODE = '42501';
  END IF;

  IF NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:create')
     OR NOT app_auth.is_tenant_in_good_standing(p_tenant_id)
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'documentos') THEN
    RAISE EXCEPTION 'Sem permissao para emitir oficios nesta Secretaria.'
      USING ERRCODE = '42501';
  END IF;

  v_sector_key := app_auth.normalize_official_letter_sector(v_sector_name);

  IF pg_catalog.char_length(v_sector_name) NOT BETWEEN 2 AND 100
     OR pg_catalog.char_length(v_sector_key) NOT BETWEEN 2 AND 80 THEN
    RAISE EXCEPTION 'Informe um setor valido.';
  END IF;
  IF pg_catalog.char_length(v_subject) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Informe o assunto do oficio.';
  END IF;
  IF pg_catalog.char_length(v_recipient) NOT BETWEEN 2 AND 200 THEN
    RAISE EXCEPTION 'Informe o destinatario do oficio.';
  END IF;
  IF v_related_reference IS NOT NULL
     AND pg_catalog.char_length(v_related_reference) > 300 THEN
    RAISE EXCEPTION 'A referencia relacionada e muito longa.';
  END IF;
  IF p_response_due_date IS NOT NULL
     AND p_response_due_date < (pg_catalog.now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    RAISE EXCEPTION 'O prazo de resposta nao pode estar no passado.';
  END IF;

  INSERT INTO public.official_letter_sequences (
    tenant_id, sector_key, sector_name, year, last_number
  ) VALUES (
    p_tenant_id, v_sector_key, v_sector_name, v_year, 1
  )
  ON CONFLICT (tenant_id, sector_key, year)
  DO UPDATE SET last_number = public.official_letter_sequences.last_number + 1
  RETURNING last_number INTO v_number;

  INSERT INTO public.official_letters (
    tenant_id, number, year, sector_key, sector_name, subject, recipient,
    related_reference, response_due_date, status, issued_by
  ) VALUES (
    p_tenant_id, v_number, v_year, v_sector_key, v_sector_name, v_subject,
    v_recipient, v_related_reference, p_response_due_date, 'issued', v_actor
  )
  RETURNING * INTO v_letter;

  INSERT INTO public.audit_events (
    tenant_id, actor_id, action, entity, entity_id, details
  ) VALUES (
    p_tenant_id,
    v_actor,
    'OFFICIAL_LETTER_ISSUED',
    'official_letters',
    v_letter.id::text,
    pg_catalog.jsonb_build_object(
      'number', v_letter.number,
      'year', v_letter.year,
      'sector_key', v_letter.sector_key,
      'status', v_letter.status
    )
  );

  RETURN v_letter;
END;
$$;

REVOKE ALL ON FUNCTION public.issue_official_letter(uuid, text, text, text, text, date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_official_letter(uuid, text, text, text, text, date)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.update_official_letter_status(
  p_tenant_id uuid,
  p_letter_id uuid,
  p_status text,
  p_delivery_method text DEFAULT NULL,
  p_cancellation_reason text DEFAULT NULL
)
RETURNS public.official_letters
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_status text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_status, '')));
  v_delivery_method text := NULLIF(pg_catalog.btrim(COALESCE(p_delivery_method, '')), '');
  v_cancellation_reason text := NULLIF(
    pg_catalog.btrim(COALESCE(p_cancellation_reason, '')), ''
  );
  v_letter public.official_letters%ROWTYPE;
  v_previous_status text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sessao invalida.' USING ERRCODE = '42501';
  END IF;

  IF NOT app_auth.has_tenant_data_permission(p_tenant_id, 'documents:update')
     OR NOT app_auth.is_tenant_in_good_standing(p_tenant_id)
     OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'documentos') THEN
    RAISE EXCEPTION 'Sem permissao para movimentar oficios nesta Secretaria.'
      USING ERRCODE = '42501';
  END IF;

  IF v_status NOT IN ('sent', 'awaiting_response', 'responded', 'cancelled') THEN
    RAISE EXCEPTION 'Situacao de oficio invalida.';
  END IF;

  SELECT *
    INTO v_letter
    FROM public.official_letters
   WHERE tenant_id = p_tenant_id
     AND id = p_letter_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Oficio nao encontrado.';
  END IF;

  v_previous_status := v_letter.status;

  IF v_previous_status IN ('responded', 'cancelled') THEN
    RAISE EXCEPTION 'Este oficio ja esta encerrado e nao pode ser movimentado.';
  END IF;
  IF v_previous_status = v_status THEN
    RAISE EXCEPTION 'O oficio ja esta nesta situacao.';
  END IF;
  IF v_status = 'responded' AND v_previous_status = 'issued' THEN
    RAISE EXCEPTION 'Registre o envio antes de marcar como respondido.';
  END IF;
  IF v_status IN ('sent', 'awaiting_response')
     AND v_letter.sent_at IS NULL
     AND v_delivery_method IS NULL THEN
    RAISE EXCEPTION 'Informe o meio de envio.';
  END IF;
  IF v_delivery_method IS NOT NULL
     AND pg_catalog.char_length(v_delivery_method) NOT BETWEEN 2 AND 100 THEN
    RAISE EXCEPTION 'Informe um meio de envio valido.';
  END IF;
  IF v_status = 'cancelled'
     AND (v_cancellation_reason IS NULL
       OR pg_catalog.char_length(v_cancellation_reason) NOT BETWEEN 3 AND 500) THEN
    RAISE EXCEPTION 'Informe o motivo do cancelamento.';
  END IF;

  UPDATE public.official_letters
     SET status = v_status,
         sent_at = CASE
           WHEN v_status IN ('sent', 'awaiting_response')
             THEN COALESCE(sent_at, pg_catalog.now())
           ELSE sent_at
         END,
         delivery_method = CASE
           WHEN v_status IN ('sent', 'awaiting_response')
             THEN COALESCE(v_delivery_method, delivery_method)
           ELSE delivery_method
         END,
         responded_at = CASE
           WHEN v_status = 'responded' THEN pg_catalog.now()
           ELSE responded_at
         END,
         cancelled_at = CASE
           WHEN v_status = 'cancelled' THEN pg_catalog.now()
           ELSE NULL
         END,
         cancelled_by = CASE
           WHEN v_status = 'cancelled' THEN v_actor
           ELSE NULL
         END,
         cancellation_reason = CASE
           WHEN v_status = 'cancelled' THEN v_cancellation_reason
           ELSE NULL
         END,
         status_updated_by = v_actor,
         status_updated_at = pg_catalog.now()
   WHERE tenant_id = p_tenant_id
     AND id = p_letter_id
  RETURNING * INTO v_letter;

  INSERT INTO public.audit_events (
    tenant_id, actor_id, action, entity, entity_id, details
  ) VALUES (
    p_tenant_id,
    v_actor,
    CASE
      WHEN v_status = 'cancelled' THEN 'OFFICIAL_LETTER_CANCELLED'
      ELSE 'OFFICIAL_LETTER_STATUS_UPDATED'
    END,
    'official_letters',
    v_letter.id::text,
    pg_catalog.jsonb_build_object(
      'number', v_letter.number,
      'year', v_letter.year,
      'sector_key', v_letter.sector_key,
      'previous_status', v_previous_status,
      'status', v_letter.status
    )
  );

  RETURN v_letter;
END;
$$;

REVOKE ALL ON FUNCTION public.update_official_letter_status(uuid, uuid, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_official_letter_status(uuid, uuid, text, text, text)
  TO authenticated;

COMMIT;
