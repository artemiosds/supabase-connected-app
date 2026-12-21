BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT extensions.plan(4);

SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_index i
    WHERE i.indexrelid = 'public.suppliers_tenant_cnpj_unique'::regclass
      AND i.indisunique AND i.indisvalid AND i.indpred IS NOT NULL
  ),
  'supplier CNPJ uniqueness applies only to informed values'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_attrdef d
    JOIN pg_catalog.pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
    WHERE a.attrelid = 'public.suppliers'::regclass AND a.attname = 'cnpj'
      AND pg_catalog.pg_get_expr(d.adbin, d.adrelid) = (pg_catalog.quote_literal('') || '::text')
  ),
  'omitted CNPJ defaults to empty string'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.suppliers'::regclass AND conname = 'suppliers_cnpj_normalized'
      AND pg_catalog.pg_get_constraintdef(oid) LIKE '%OR%is_valid_cnpj%'
  ),
  'informed CNPJ retains validation'
);
SELECT extensions.ok(
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'public.suppliers'::regclass AND relrowsecurity AND relforcerowsecurity
  ),
  'supplier RLS and forced RLS preserved'
);
SELECT * FROM extensions.finish();
ROLLBACK;
