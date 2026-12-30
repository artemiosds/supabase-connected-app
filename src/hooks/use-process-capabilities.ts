import { useEffect, useState } from "react";
import { db, getProcessCapabilities } from "@/lib/db";
import {
  NO_PROCESS_CAPABILITIES,
  processCapabilitiesFromDocumentCapabilities,
  type ProcessCapabilities,
} from "@/lib/process-permissions";
import { isMissingSchemaError } from "@/lib/schema-fallback";

export type ProcessCapabilitiesState = {
  /** null enquanto carrega/falha: a tela não esconde ação por incerteza. */
  capabilities: ProcessCapabilities | null;
  /** "rpc" = permissões próprias no banco; "fallback" = migration da Fase 5
   * ainda não aplicada, capacidades derivadas de documents:*. */
  fonte: "rpc" | "fallback" | null;
};

/**
 * Capacidades de processo do usuário na Secretaria selecionada, para
 * esconder/desabilitar ação negada com motivo. Só UX: autorização final é
 * do banco (guard/RPC). Sem a migration, degrada para documents:*.
 */
export function useProcessCapabilities(
  tenantId: string | null | undefined,
): ProcessCapabilitiesState {
  const [state, setState] = useState<ProcessCapabilitiesState>({
    capabilities: null,
    fonte: null,
  });

  useEffect(() => {
    let ativo = true;
    setState({ capabilities: null, fonte: null });
    if (!tenantId) return;

    const carregar = async () => {
      const { data, error } = await getProcessCapabilities(tenantId);
      if (!ativo) return;
      if (!error) {
        const row = data?.[0];
        setState({
          fonte: "rpc",
          capabilities: row
            ? {
                create: row.can_create,
                transition: row.can_transition,
                opinion: row.can_opinion,
                authorize: row.can_authorize,
              }
            : NO_PROCESS_CAPABILITIES,
        });
        return;
      }
      if (!isMissingSchemaError(error, ["get_process_capabilities"])) return;
      const { data: documentos, error: erroDocumentos } = await db.rpc(
        "get_document_capabilities",
        { p_tenant_id: tenantId },
      );
      if (!ativo || erroDocumentos) return;
      const row = documentos?.[0];
      setState({
        fonte: "fallback",
        capabilities: row
          ? processCapabilitiesFromDocumentCapabilities(row)
          : NO_PROCESS_CAPABILITIES,
      });
    };

    void carregar().catch(() => {
      // Capacidades desconhecidas: tela não quebra, backend decide.
    });
    return () => {
      ativo = false;
    };
  }, [tenantId]);

  return state;
}
