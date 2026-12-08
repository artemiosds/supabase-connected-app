import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export interface SyncContractQuotesParams {
  supabase: SupabaseClient<Database>;
  tenantId: string;
  contractId: string;
  processId: string;
  supplierId: string;
  userId: string;
}

export interface SyncContractQuotesResult {
  success: boolean;
  linkedCount: number;
  errorMessage?: string;
}

const PAGE_SIZE = 500;
const BATCH_SIZE = 100;

export async function syncContractQuotes(
  params: SyncContractQuotesParams,
): Promise<SyncContractQuotesResult> {
  const { supabase, tenantId, contractId, processId, supplierId, userId } = params;
  let linkedCount = 0;
  const failure = (errorMessage: string): SyncContractQuotesResult => ({
    success: false,
    linkedCount,
    errorMessage,
  });

  if (![tenantId, contractId, processId, supplierId, userId].every((id) => id.trim())) {
    return failure("Identificação do contrato, processo, fornecedor ou sessão incompleta.");
  }

  try {
    // Confirma o vínculo gravado, não os valores ainda não salvos no formulário.
    const { data: contract, error: contractError } = await supabase
      .from("contracts")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("id", contractId)
      .eq("process_id", processId)
      .eq("supplier_id", supplierId)
      .maybeSingle();

    if (contractError) return failure(contractError.message);
    if (!contract) {
      return failure(
        "Contrato ou vínculos não encontrados nesta Secretaria. Salve e reabra a edição.",
      );
    }

    // A paginação evita perder itens por causa do limite padrão da API.
    const itemIds: string[] = [];
    for (let start = 0; ; start += PAGE_SIZE) {
      const { data: processItems, error: itemError } = await supabase
        .from("procurement_items")
        .select("id")
        .eq("tenant_id", tenantId)
        .eq("process_id", processId)
        .order("id")
        .range(start, start + PAGE_SIZE - 1);

      if (itemError) return failure(itemError.message);
      const page = processItems ?? [];
      itemIds.push(...page.map((item) => item.id));
      if (page.length < PAGE_SIZE) break;
    }

    // Lotes pequenos evitam URLs excessivas; somente cotações sem contrato são alteradas.
    for (let start = 0; start < itemIds.length; start += BATCH_SIZE) {
      const {
        data: linked,
        error: linkError,
        count,
      } = await supabase
        .from("procurement_price_quotes")
        .update({ contract_id: contractId, updated_by: userId }, { count: "exact" })
        .eq("tenant_id", tenantId)
        .eq("supplier_id", supplierId)
        .eq("selected_for_estimate", true)
        .eq("is_active", true)
        .in("procurement_item_id", itemIds.slice(start, start + BATCH_SIZE))
        .is("contract_id", null)
        .select("id");

      if (linkError) return failure(linkError.message);
      linkedCount += count ?? linked?.length ?? 0;
    }

    return { success: true, linkedCount };
  } catch (err) {
    return failure(
      err instanceof Error ? err.message : "Erro desconhecido ao sincronizar cotações.",
    );
  }
}
