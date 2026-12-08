import { supabase } from "@/integrations/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

// The generator cannot infer nullable PostgreSQL function arguments. Keep the
// generated schema intact and refine only the two SQL-supported null values.
type WorkflowTemplateRpc = Database["public"]["Functions"]["save_workflow_template_atomic"];
type AppDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Omit<Database["public"]["Functions"], "save_workflow_template_atomic"> & {
      save_workflow_template_atomic: Omit<WorkflowTemplateRpc, "Args"> & {
        Args: Omit<WorkflowTemplateRpc["Args"], "p_template_id" | "p_description"> & {
          p_template_id: string | null;
          p_description: string | null;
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
