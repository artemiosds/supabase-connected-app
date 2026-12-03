-- Armazenamento cifrado (AES-GCM) da chave da FiscalAPI por Secretaria.
-- A leitura e escrita desta coluna são restritas às Edge Functions via service_role.
ALTER TABLE public.tenant_integration_settings
  ADD COLUMN IF NOT EXISTS fiscalapi_api_key_ciphertext text;

COMMENT ON COLUMN public.tenant_integration_settings.fiscalapi_api_key_ciphertext IS
  'Chave da FiscalAPI criptografada com AES-GCM no servidor; leitura e escrita restritas às Edge Functions com service_role.';
