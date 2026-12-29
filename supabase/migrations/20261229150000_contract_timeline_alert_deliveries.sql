-- Fase 3 das prioridades: linha do tempo única do contrato.
-- A linha do tempo é agregação somente leitura no cliente sobre contrato,
-- aditivos, minutas, empenhos, ordens (movimentações), certidões do
-- fornecedor e auditoria — nenhuma tabela nova copia esses dados e a
-- auditoria append-only não é tocada.
--
-- Única lacuna de leitura: os alertas de vencimento enviados vivem na outbox
-- privada expiry_notification_deliveries (somente service_role, por desenho).
-- Esta migration expõe apenas os envios já realizados de UM contrato, para
-- quem tem contracts:view (Fase 2) na Secretaria, sem endereço de e-mail nem
-- conteúdo da mensagem: marco, vencimento, data do envio, destinatário
-- (usuário/papel) e leitura/ação quando existirem. A outbox continua sem
-- grant nem policy para authenticated; escrita segue só das Edge Functions.
--
-- Ordem de aplicação: depois das migrations das Fases 1 e 2
-- (20261229130000 e 20261229140000). Sem a Fase 1, recipient_role/read_at/
-- action_at retornam nulos (colunas lidas via to_jsonb) e a tela degrada o
-- resumo do alerta; sem esta migration, a tela marca a fonte de alertas
-- como indisponível e mostra o restante da linha do tempo.
--
-- DOWN (manual, somente após backup; não apaga nenhum dado):
--   DROP FUNCTION IF EXISTS
--     public.list_contract_expiry_alert_deliveries(uuid, uuid);
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE OR REPLACE FUNCTION public.list_contract_expiry_alert_deliveries(
  p_tenant_id uuid,
  p_contract_id uuid
)
RETURNS TABLE(
  id uuid,
  alert_level text,
  due_on date,
  sent_at timestamptz,
  recipient_user_id uuid,
  recipient_role text,
  read_at timestamptz,
  action_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária para consultar alertas do contrato.'
      USING ERRCODE = '42501';
  END IF;
  IF NOT app_auth.is_platform_admin()
     AND (
       NOT app_auth.is_tenant_in_good_standing(p_tenant_id)
       OR NOT app_auth.is_tenant_module_enabled(p_tenant_id, 'contratos')
       OR NOT app_auth.has_tenant_data_permission(p_tenant_id, 'contracts:view')
     ) THEN
    RAISE EXCEPTION 'Sem permissão para consultar alertas deste contrato.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT d.id,
         d.alert_level,
         d.due_on,
         d.sent_at,
         d.recipient_user_id,
         -- Colunas da Fase 1: nulas enquanto aquela migration não foi aplicada.
         pg_catalog.to_jsonb(d) ->> 'recipient_role',
         (pg_catalog.to_jsonb(d) ->> 'read_at')::timestamptz,
         (pg_catalog.to_jsonb(d) ->> 'action_at')::timestamptz
  FROM public.expiry_notification_deliveries d
  WHERE d.tenant_id = p_tenant_id
    AND d.entity_type = 'contract'
    AND d.entity_id = p_contract_id
    AND d.status = 'sent'
    AND d.sent_at IS NOT NULL
  ORDER BY d.sent_at DESC, d.id DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_contract_expiry_alert_deliveries(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_contract_expiry_alert_deliveries(uuid, uuid)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.list_contract_expiry_alert_deliveries(uuid, uuid) IS
  'Alertas de vencimento já enviados de um contrato (Fase 3, linha do tempo). Somente leitura, exige contracts:view; a outbox permanece privada.';

COMMIT;
