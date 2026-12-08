import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { syncContractQuotes } from "@/lib/contract-quote-sync";

const ids = {
  tenantId: "tenant-1",
  contractId: "contract-1",
  processId: "process-1",
  supplierId: "supplier-1",
  userId: "user-1",
};

function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function setup(
  options: {
    items?: { id: string }[];
    itemError?: string;
    linkError?: string;
    contractExists?: boolean;
    linked?: { id: string }[];
    failBatch?: number;
  } = {},
) {
  let batches = 0;
  const requests: { url: URL; method: string; body: unknown }[] = [];
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? "GET";
    const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    requests.push({ url, method, body });

    if (url.pathname.endsWith("/contracts")) {
      return json(options.contractExists === false ? [] : [{ id: ids.contractId }]);
    }
    if (url.pathname.endsWith("/procurement_items")) {
      if (options.itemError) return json({ message: options.itemError }, 400);
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 500);
      return json((options.items ?? []).slice(offset, offset + limit));
    }
    if (url.pathname.endsWith("/procurement_price_quotes")) {
      batches++;
      if (options.linkError || batches === options.failBatch) {
        return json({ message: options.linkError ?? "Falha no lote" }, 400);
      }
      const linked = options.linked ?? [{ id: "quote-1" }, { id: "quote-2" }];
      return json(linked, 200);
    }
    throw new Error("Consulta inesperada");
  });
  const supabase = createClient<Database>("https://example.supabase.co", "test-key", {
    global: { fetch: fetcher },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return {
    requests,
    execute: () => syncContractQuotes({ supabase, ...ids }),
  };
}

describe("syncContractQuotes", () => {
  it("retorna sucesso sem atualizar quando o processo não tem itens", async () => {
    const { execute, requests } = setup();
    expect(await execute()).toEqual({ success: true, linkedCount: 0 });
    expect(requests).toHaveLength(2);
    expect(requests.every((request) => request.method === "GET")).toBe(true);
  });

  it("vincula apenas cotações elegíveis e ainda não vinculadas na Secretaria", async () => {
    const { execute, requests } = setup({ items: [{ id: "item-1" }, { id: "item-2" }] });
    expect(await execute()).toEqual({ success: true, linkedCount: 2 });

    const [contract, items, update] = requests;
    expect(contract?.url.searchParams.get("tenant_id")).toBe("eq.tenant-1");
    expect(contract?.url.searchParams.get("process_id")).toBe("eq.process-1");
    expect(contract?.url.searchParams.get("supplier_id")).toBe("eq.supplier-1");
    expect(items?.url.searchParams.get("tenant_id")).toBe("eq.tenant-1");
    expect(items?.url.searchParams.get("process_id")).toBe("eq.process-1");
    expect(update?.method).toBe("PATCH");
    expect(update?.url.searchParams.get("tenant_id")).toBe("eq.tenant-1");
    expect(update?.url.searchParams.get("supplier_id")).toBe("eq.supplier-1");
    expect(update?.url.searchParams.get("selected_for_estimate")).toBe("eq.true");
    expect(update?.url.searchParams.get("is_active")).toBe("eq.true");
    expect(update?.url.searchParams.get("procurement_item_id")).toBe("in.(item-1,item-2)");
    expect(update?.url.searchParams.get("contract_id")).toBe("is.null");
    expect(update?.body).toEqual({ contract_id: "contract-1", updated_by: "user-1" });
  });

  it("propaga erro da consulta de itens e não altera cotações", async () => {
    const { execute, requests } = setup({ itemError: "Falha ao consultar itens" });
    expect(await execute()).toEqual({
      success: false,
      linkedCount: 0,
      errorMessage: "Falha ao consultar itens",
    });
    expect(requests.some((request) => request.method === "PATCH")).toBe(false);
  });

  it("propaga erro da atualização de cotações", async () => {
    const { execute } = setup({ items: [{ id: "item-1" }], linkError: "Acesso negado" });
    expect(await execute()).toEqual({
      success: false,
      linkedCount: 0,
      errorMessage: "Acesso negado",
    });
  });

  it("não vincula quando o contrato não corresponde aos vínculos gravados", async () => {
    const { execute, requests } = setup({ contractExists: false });
    expect(await execute()).toMatchObject({ success: false, linkedCount: 0 });
    expect(requests).toHaveLength(1);
  });

  it("permite nova sincronização sem sobrescrever vínculos já realizados", async () => {
    const { execute, requests } = setup({ items: [{ id: "item-1" }], linked: [] });
    expect(await execute()).toEqual({ success: true, linkedCount: 0 });
    expect(await execute()).toEqual({ success: true, linkedCount: 0 });
    expect(
      requests
        .filter((request) => request.method === "PATCH")
        .every((request) => request.url.searchParams.get("contract_id") === "is.null"),
    ).toBe(true);
  });

  it("preserva a contagem parcial quando um lote posterior falha", async () => {
    const { execute } = setup({
      items: Array.from({ length: 101 }, (_, index) => ({ id: `item-${index}` })),
      failBatch: 2,
    });
    expect(await execute()).toEqual({
      success: false,
      linkedCount: 2,
      errorMessage: "Falha no lote",
    });
  });
});
