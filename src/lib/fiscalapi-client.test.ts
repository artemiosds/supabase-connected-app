import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  consultarCertidaoFiscalApi,
  formatarCnpjFiscalApi,
  limparCnpjFiscalApi,
  normalizarRespostaFiscalApi,
  obterChaveFiscalApi,
  removerChaveLegadaFiscalApi,
  salvarChaveFiscalApi,
} from "./fiscalapi-client";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("fiscalapi-client", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("normaliza corretamente uma resposta de CNDT negativa (regular) com validade e link do PDF", () => {
    const res = normalizarRespostaFiscalApi("cndt", {
      data: {
        situacao: "NEGATIVA",
        regular: true,
        numero_certidao: "CNDT-998877/2026",
        data_emissao: "2026-12-01",
        data_validade: "2027-05-30",
        pdf_url: "https://cdn.fiscalapi.com.br/certidoes/cndt-998877.pdf",
      },
    });

    expect(res).toEqual({
      sucesso: true,
      tipo: "cndt",
      fonte: "tst_cndt",
      fonteRotulo: "CNDT (Tribunal Superior do Trabalho)",
      status: "regular",
      situacaoTexto: "NEGATIVA",
      numeroCertidao: "CNDT-998877/2026",
      emissaoData: "2026-12-01",
      validadeData: "2027-05-30",
      pdfDownloadUrl: "https://cdn.fiscalapi.com.br/certidoes/cndt-998877.pdf",
      mensagem: "CNDT (Tribunal Superior do Trabalho): situação regular confirmada.",
    });
  });

  it("normaliza certidão com débitos ou restrição como irregular", () => {
    const res = normalizarRespostaFiscalApi("federal", {
      situacao: "POSITIVA COM DÉBITOS",
      regular: false,
      numero_certidao: "RFB-001122",
      data_validade: null,
      pdf_url: "https://cdn.fiscalapi.com.br/certidoes/rfb-001122.pdf",
    });

    expect(res.status).toBe("irregular");
    expect(res.fonte).toBe("rfb_cnpj");
    expect(res.numeroCertidao).toBe("RFB-001122");
  });

  it("retorna de forma graciosa na ausência de chave sem lançar exceção", async () => {
    const res = await consultarCertidaoFiscalApi({
      tenantId: "tenant-sem-chave",
      cnpj: "11.222.333/0001-81",
      tipo: "fgts",
    });

    expect(res.sucesso).toBe(false);
    expect(res.status).toBe("pending_review");
    expect(res.pdfDownloadUrl).toContain("caixa.gov.br");
    expect(res.mensagem).toContain("Chave da FiscalAPI não configurada");
  });

  it("limpa e formata CNPJ de entrada com 14 dígitos", () => {
    expect(limparCnpjFiscalApi("11.222.333/0001-81")).toBe("11222333000181");
    expect(formatarCnpjFiscalApi("11222333000181")).toBe("11.222.333/0001-81");
  });

  it("lê e salva a chave de API isolada por tenantId", () => {
    expect(obterChaveFiscalApi("secretaria-a")).toBeNull();
    salvarChaveFiscalApi("secretaria-a", "  fapi_chave_segreta_a  ");
    salvarChaveFiscalApi("secretaria-b", "fapi_chave_segreta_b");

    expect(obterChaveFiscalApi("secretaria-a")).toBe("fapi_chave_segreta_a");
    expect(obterChaveFiscalApi("secretaria-b")).toBe("fapi_chave_segreta_b");

    salvarChaveFiscalApi("secretaria-a", "");
    expect(obterChaveFiscalApi("secretaria-a")).toBeNull();
    expect(obterChaveFiscalApi("secretaria-b")).toBe("fapi_chave_segreta_b");
  });

  it("interpreta positiva_com_efeitos_de_negativa como regular e nao_contribuinte como pending_review", () => {
    const positivaComEfeitos = normalizarRespostaFiscalApi("federal", {
      situacao: "positiva_com_efeitos_de_negativa",
      numero_certidao: "RFB-2026-88",
    });
    expect(positivaComEfeitos.status).toBe("regular");

    const naoContribuinte = normalizarRespostaFiscalApi("estadual", {
      situacao: "nao_contribuinte",
    });
    expect(naoContribuinte.status).toBe("pending_review");
  });

  it("consulta o endpoint oficial /api/consultar-cndt enviando X-API-Key", async () => {
    salvarChaveFiscalApi("tenant-real", "fapi_real_123456");
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          situacao: "negativa",
          numero_certidao: "CNDT-2026-001",
          data_validade: "2027-06-01",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await consultarCertidaoFiscalApi({
      tenantId: "tenant-real",
      cnpj: "11.222.333/0001-81",
      tipo: "cndt",
      fetcher: mockFetch as unknown as typeof fetch,
    });

    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.fiscalapi.com.br/api/consultar-cndt?cnpj=11222333000181",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({ "X-API-Key": "fapi_real_123456" }),
      }),
    );
    expect(res.sucesso).toBe(true);
    expect(res.status).toBe("regular");

    removerChaveLegadaFiscalApi("tenant-real");
    expect(obterChaveFiscalApi("tenant-real")).toBeNull();
  });

  it("normaliza consulta de Simples Nacional / SIMEI retornada pela FiscalAPI", () => {
    const res = normalizarRespostaFiscalApi("simples", {
      situacao: "Optante pelo Simples Nacional",
      regular: true,
    });
    expect(res.tipo).toBe("simples");
    expect(res.fonte).toBe("rfb_cnpj");
    expect(res.status).toBe("regular");
  });
});
