import { supabase } from "@/integrations/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

// The generator cannot infer nullable PostgreSQL function arguments. Keep the
// generated schema intact and refine only the SQL-supported null values.
type WorkflowTemplateRpc = Database["public"]["Functions"]["save_workflow_template_atomic"];
type IssueOfficialLetterRpc = Database["public"]["Functions"]["issue_official_letter"];
type UpdateOfficialLetterStatusRpc =
  Database["public"]["Functions"]["update_official_letter_status"];
type AppDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Omit<
      Database["public"]["Functions"],
      "save_workflow_template_atomic" | "issue_official_letter" | "update_official_letter_status"
    > & {
      save_workflow_template_atomic: Omit<WorkflowTemplateRpc, "Args"> & {
        Args: Omit<WorkflowTemplateRpc["Args"], "p_template_id" | "p_description"> & {
          p_template_id: string | null;
          p_description: string | null;
        };
      };
      issue_official_letter: Omit<IssueOfficialLetterRpc, "Args"> & {
        Args: Omit<
          IssueOfficialLetterRpc["Args"],
          "p_related_reference" | "p_response_due_date"
        > & {
          p_related_reference?: string | null;
          p_response_due_date?: string | null;
        };
      };
      update_official_letter_status: Omit<UpdateOfficialLetterStatusRpc, "Args"> & {
        Args: Omit<
          UpdateOfficialLetterStatusRpc["Args"],
          "p_delivery_method" | "p_cancellation_reason"
        > & {
          p_delivery_method?: string | null;
          p_cancellation_reason?: string | null;
        };
      };
    };
  };
};

export const db = supabase as SupabaseClient<AppDatabase>;

/**
 * Fetches every row in deterministic pages instead of silently truncating at
 * the PostgREST max_rows limit. Callers must provide a stable ordering.
 */
export async function carregarTodasAsPaginas<T>(
  consultar: (
    inicio: number,
    fim: number,
  ) => PromiseLike<{
    data: T[] | null;
    error: { message: string } | null;
  }>,
): Promise<T[]> {
  const registros: T[] = [];
  const tamanhoPagina = 500;

  for (let inicio = 0; ; inicio += tamanhoPagina) {
    const { data, error } = await consultar(inicio, inicio + tamanhoPagina - 1);
    if (error) throw error;
    const pagina = data ?? [];
    registros.push(...pagina);
    if (pagina.length < tamanhoPagina) return registros;
  }
}

// Detecta o erro típico de estrutura ausente durante implantação controlada.
export function bancoNaoConfigurado(mensagem: string | null | undefined): boolean {
  if (!mensagem) return false;
  const m = mensagem.toLowerCase();
  return (
    m.includes("does not exist") ||
    m.includes("schema cache") ||
    m.includes("pgrst20") ||
    m.includes("pgrst205") ||
    m.includes("relation")
  );
}
