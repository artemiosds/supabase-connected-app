import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { carregarTodasAsPaginas, db } from "@/lib/db";
import type { Tables } from "@/integrations/supabase/types";

type Option = Pick<Tables<"suppliers">, "id" | "legal_name" | "trade_name" | "cnpj" | "city">;

export function useSupplierOptions(userId: string | undefined) {
  const client = useQueryClient();
  const loadOptions = useCallback(
    (tenantId: string) => {
      if (!userId) throw new Error("Sessão indisponível.");
      return client.fetchQuery({
        queryKey: ["supplier-options", tenantId, userId],
        staleTime: 20_000,
        gcTime: 60_000,
        retry: false,
        queryFn: ({ signal }) =>
          carregarTodasAsPaginas<Option>((inicio, fim) =>
            db
              .from("suppliers")
              .select("id,legal_name,trade_name,cnpj,city")
              .eq("tenant_id", tenantId)
              .order("legal_name")
              .order("id")
              .range(inicio, fim)
              .abortSignal(signal),
          ),
      });
    },
    [client, userId],
  );
  const clearOptions = (tenantId: string) =>
    client.removeQueries({ queryKey: ["supplier-options", tenantId] });
  return { loadOptions, clearOptions };
}
