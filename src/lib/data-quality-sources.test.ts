import { afterEach, describe, expect, it, vi } from "vitest";
import { loadDataQualityExtraSources } from "./db";

const TENANT_ID = "22222222-2222-4222-8222-222222222222";

function urlDaChamada(input: unknown): URL {
  if (typeof input === "string") return new URL(input);
  if (input instanceof URL) return input;
  return new URL((input as Request).url);
}

function respostaJson(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function mockFontes(sobrescrever?: (tabela: string, chamadaDaTabela: number) => Response | null) {
  const chamadasPorTabela = new Map<string, number>();
  const urls: URL[] = [];
  const fetchMock = vi.fn(async (input: unknown) => {
    const url = urlDaChamada(input);
    urls.push(url);
    const tabela = url.pathname.split("/").at(-1) ?? "";
    const chamada = (chamadasPorTabela.get(tabela) ?? 0) + 1;
    chamadasPorTabela.set(tabela, chamada);
    const sobrescrita = sobrescrever?.(tabela, chamada);
    if (sobrescrita) return sobrescrita;
    if (tabela === "contract_items") {
      return respostaJson([
        {
          id: "item-1",
          contract_id: "contrato-1",
          description: "Item de exemplo",
          quantity_total: 10,
          unit_value: 100,
          total_value: 1000,
        },
      ]);
    }
    if (tabela === "contract_renewal_followups") {
      return respostaJson([{ contract_id: "contrato-1", started_at: "2026-12-01T10:00:00Z" }]);
    }
    return respostaJson([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, urls, chamadasPorTabela };
}

afterEach(() => vi.unstubAllGlobals());

describe("fontes extras da qualidade de dados", () => {
  it("carrega as três fontes; providências ordenam pela chave real, sem coluna id", async () => {
    const { urls } = mockFontes();

    const fontes = await loadDataQualityExtraSources(TENANT_ID);

    expect(fontes.itens).toHaveLength(1);
    expect(fontes.movimentacoes).toEqual([]);
    expect(fontes.providencias).toEqual([
      { contract_id: "contrato-1", started_at: "2026-12-01T10:00:00Z" },
    ]);
    const urlProvidencias = urls.find((url) =>
      url.pathname.endsWith("/contract_renewal_followups"),
    );
    expect(urlProvidencias?.searchParams.get("order")).toBe("contract_id.asc");
  });

  it("falha transitória de uma fonte é repetida uma vez e não deixa cálculo parcial", async () => {
    const { chamadasPorTabela } = mockFontes((tabela, chamada) =>
      tabela === "contract_renewal_followups" && chamada === 1
        ? respostaJson({ code: "503", message: "temporarily unavailable" }, 503)
        : null,
    );

    const fontes = await loadDataQualityExtraSources(TENANT_ID);

    expect(fontes.providencias).toHaveLength(1);
    expect(chamadasPorTabela.get("contract_renewal_followups")).toBe(2);
  });

  it("erro permanente volta null só na fonte afetada, sem repetir nem derrubar as demais", async () => {
    const { chamadasPorTabela } = mockFontes((tabela) =>
      tabela === "contract_renewal_followups"
        ? respostaJson(
            { code: "42703", message: "column contract_renewal_followups.id does not exist" },
            400,
          )
        : null,
    );

    const fontes = await loadDataQualityExtraSources(TENANT_ID);

    expect(fontes.providencias).toBeNull();
    expect(fontes.itens).toHaveLength(1);
    expect(fontes.movimentacoes).toEqual([]);
    expect(chamadasPorTabela.get("contract_renewal_followups")).toBe(1);
  });
});
