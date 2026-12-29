import { useEffect, useState } from "react";
import { db, getContractCapabilities } from "@/lib/db";
import {
  capabilitiesFromDocumentCapabilities,
  NO_CONTRACT_CAPABILITIES,
  type ContractCapabilities,
} from "@/lib/contract-permissions";
import { isMissingSchemaError } from "@/lib/schema-fallback";

export type ContractCapabilitiesState = {
  /** null enquanto carrega ou se a consulta falhou: a tela não esconde ação
   * por incerteza; quem rejeita de fato é o backend (RLS/RPC). */
  capabilities: ContractCapabilities | null;
  /** "rpc" = permissões próprias; "fallback" = migration da Fase 2 ainda não
   * aplicada, capacidades derivadas de documents:* pela equivalência. */
  fonte: "rpc" | "fallback" | null;
};

/**
 * Capacidades de contratos do usuário na Secretaria selecionada, para
 * esconder/desabilitar ações negadas. É só UX: a autorização final é do
 * banco. Sem a migration da Fase 2, degrada para get_document_capabilities
 * (comportamento anterior) em vez de quebrar a tela.
 */
export function useContractCapabilities(
  tenantId: string | null | undefined,
): ContractCapabilitiesState {
  const [state, setState] = useState<ContractCapabilitiesState>({
    capabilities: null,
    fonte: null,
  });

  useEffect(() => {
    let ativo = true;
    setState({ capabilities: null, fonte: null });
    if (!tenantId) return;

    const carregar = async () => {
      const { data, error } = await getContractCapabilities(tenantId);
      if (!ativo) return;
      if (!error) {
        const row = data?.[0];
        setState({
          fonte: "rpc",
          capabilities: row
            ? {
                contractsView: row.can_view_contracts,
                contractsCreate: row.can_create_contracts,
                contractsUpdate: row.can_update_contracts,
                contractsDelete: row.can_delete_contracts,
                amendmentsCreate: row.can_create_amendments,
                amendmentsUpdate: row.can_update_amendments,
                commitmentsCreate: row.can_create_commitments,
                documentsGenerate: row.can_generate_documents,
                documentsUpdate: row.can_update_documents,
                reportsExport: row.can_export_reports,
              }
            : NO_CONTRACT_CAPABILITIES,
        });
        return;
      }
      if (!isMissingSchemaError(error, ["get_contract_capabilities"])) return;
      const { data: documentos, error: erroDocumentos } = await db.rpc(
        "get_document_capabilities",
        { p_tenant_id: tenantId },
      );
      if (!ativo || erroDocumentos) return;
      const row = documentos?.[0];
      setState({
        fonte: "fallback",
        capabilities: row ? capabilitiesFromDocumentCapabilities(row) : NO_CONTRACT_CAPABILITIES,
      });
    };

    void carregar().catch(() => {
      // Falha inesperada: capacidades desconhecidas, tela não quebra e o
      // backend continua rejeitando ação negada.
    });
    return () => {
      ativo = false;
    };
  }, [tenantId]);

  return state;
}
