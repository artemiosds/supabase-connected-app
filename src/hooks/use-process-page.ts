import { useQuery } from "@tanstack/react-query";
import { db, carregarTodasAsPaginas } from "@/lib/db";
import { ETAPAS, type EtapaId } from "@/lib/contratacao";
import {
  resumirProcessoWorkflow,
  type ProcessBoardRow,
  type ProcessBoardSource,
} from "@/lib/process-workflow-board";

const stages = ETAPAS.map((stage) => stage.id);

export type ProcessSummary = ProcessBoardRow;

/**
 * Carrega os resumos de workflow de todos os processos da Secretaria em
 * páginas de 500. Filtros rápidos (comigo, atrasado, parado), ordenação e
 * gargalo dependem do checklist da etapa atual; com a coleção completa as
 * contagens fecham com a lista e a exportação, sem consulta por cartão.
 */
export function useProcessSummaries(tenant: string, user: string, revision: number) {
  return useQuery({
    queryKey: ["process-workflow-board", tenant, user, revision],
    enabled: Boolean(tenant && user && revision > 0),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }): Promise<ProcessSummary[]> => {
      const rows = await carregarTodasAsPaginas<ProcessBoardSource>(async (from, to) => {
        const response = await db
          .from("procurement_processes")
          .select(
            "id,number,title,modality,stage,status,priority,requesting_unit,responsible_name,responsible_user_id,estimated_value,due_date,updated_at,process_items(stage,title,is_done,sort_order,responsible_name,responsible_user_id,due_date,updated_at)",
          )
          .eq("tenant_id", tenant)
          .neq("status", "arquivado")
          .in("stage", stages)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to)
          .abortSignal(signal);
        if (response.error) throw response.error;
        return {
          data: (response.data ?? []).map((row) => ({
            ...row,
            stage: row.stage as EtapaId,
          })),
          error: null,
        };
      });
      const agora = new Date();
      return rows.map((row) => resumirProcessoWorkflow(row, agora));
    },
  });
}
