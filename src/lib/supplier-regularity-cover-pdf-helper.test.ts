import { describe, expect, it } from "vitest";
import { buildSupplierRegularityCoverText } from "./supplier-regularity-cover-pdf-helper";
import type { SupplierRegularityCheck } from "./supplier-regularity";

function criarCheck(overrides: Partial<SupplierRegularityCheck>): SupplierRegularityCheck {
  return {
    id: "chk-1",
    tenant_id: "t-1",
    supplier_id: "s-1",
    source: "tst_cndt",
    source_label: "CNDT (Tribunal Superior do Trabalho)",
    checked_at: "2026-12-01T10:00:00Z",
    status: "regular",
    certificate_number: "CNDT-123/2026",
    valid_until: "2027-05-30",
    evidence_url: "https://cndt-certidao.tst.jus.br",
    evidence_storage_path: null,
    notes: "Nada consta",
    requires_action: false,
    created_by: "u-1",
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

describe("supplier-regularity-cover-pdf-helper", () => {
  it("gera a capa consolidada com identificação de filial, resumo e assinaturas", () => {
    const texto = buildSupplierRegularityCoverText({
      tenantName: "Secretaria Municipal de Saúde",
      supplierName: "DISTRIBUIDORA HOSPITALAR SUL LTDA",
      supplierCnpj: "00000000000272",
      generatedAt: new Date(2026, 11, 2, 15, 0),
      referenceDateIso: "2026-12-02",
      checks: [
        criarCheck({ id: "1" }),
        criarCheck({
          id: "2",
          source: "caixa_fgts",
          source_label: "FGTS / CRF (Caixa Econômica)",
          status: "irregular",
          requires_action: true,
          valid_until: "2026-11-01",
          certificate_number: "CRF-99",
          notes: "Certidão vencida",
        }),
      ],
    });

    expect(texto).toContain("CAPA CONSOLIDADA DE REGULARIDADE FISCAL, SOCIAL E TRABALHISTA");
    expect(texto).toContain("DISTRIBUIDORA HOSPITALAR SUL LTDA");
    expect(texto).toContain("00.000.000/0002-72");
    expect(texto).toContain("Matriz vinculada para CND Federal RFB/PGFN: 00.000.000/0001-91");
    expect(texto).toContain("Total de Fontes/Certidões Registradas: 2");
    expect(texto).toContain("Regulares / Nada Consta: 1");
    expect(texto).toContain("Irregulares ou Exigem Providência: 1");
    expect(texto).toContain("Certidões com Validade Expirada (ref. 02/12/2026): 1");
    expect(texto).toContain("(VENCIDA)");
    expect(texto).toContain("Gestor / Fiscal de Contratos");
  });

  it("trata lista vazia de verificações com mensagem amigável", () => {
    const texto = buildSupplierRegularityCoverText({
      tenantName: "SMS Teste",
      supplierName: "MATRIZ TESTE SA",
      supplierCnpj: "00000000000191",
      checks: [],
    });

    expect(texto).toContain("Enquadramento Estabelecimento: Matriz");
    expect(texto).toContain(
      "Nenhuma verificação oficial foi registrada até o momento para este fornecedor.",
    );
  });
});
