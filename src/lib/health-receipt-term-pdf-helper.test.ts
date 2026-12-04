import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import type { DadosTermoRecebimentoSaude } from "./health-receipt-term-helper";
import { gerarPdfTermoRecebimentoBytes } from "./health-receipt-term-pdf-helper";

vi.mock("@/lib/document-branding", async () => {
  const { DEFAULT_BRANDING } = await import("@/lib/docx-engine");
  return {
    carregarTimbradoSecretaria: vi.fn().mockResolvedValue({
      ...DEFAULT_BRANDING,
      orgao: "Fundo Municipal de Saúde de Oriximiná",
    }),
  };
});

function buildSamplePayload(
  termoType: DadosTermoRecebimentoSaude["termoType"],
): DadosTermoRecebimentoSaude {
  return {
    termoType,
    termNumber: termoType === "provisorio" ? "TRP-2026/001" : "TRD-2026/001",
    issueDate: "2026-12-04",
    contractNumber: "042/2026-FMS",
    processNumber: "2026.04.0112",
    supplyOrderNumber: "OF-2026/188",
    supplierName: "Distribuidora Norte Saúde Ltda",
    supplierCnpj: "12.345.678/0001-90",
    invoiceNumber: "NF-e 000.451.920",
    invoiceDate: "2026-12-03",
    invoiceTotalValue: 48500.75,
    healthUnitName: "Farmácia Central de Oriximiná",
    blockFns: "FarmaciaBasica",
    items: [
      {
        itemNumber: 1,
        description: "Insulina Humana NPH 100UI/mL",
        unit: "frasco",
        quantityOrdered: 100,
        quantityDelivered: 100,
        lotNumber: "INS-2026A",
        expirationDate: "2028-06-30",
        anvisaRegistration: "1029384750011",
        storageCondition: "refrigerado_2_a_8",
        temperatureObserved: 4.5,
        conformsSpecification: true,
      },
    ],
    fiscalName: "Maria Clara Souza",
    fiscalRegistration: "MAT-4481-PA",
    conclusionText: "Conferência realizada em conformidade com o Art. 140 da Lei nº 14.133/2021.",
    isApproved: true,
  };
}

describe("health-receipt-term-pdf-helper", () => {
  it("gera buffer Uint8Array válido com cabeçalho %PDF para Termo Provisório (Art. 140)", async () => {
    const bytes = await gerarPdfTermoRecebimentoBytes(buildSamplePayload("provisorio"), {
      tenantId: "tenant-1",
      tenantName: "Fundo Municipal de Saúde de Oriximiná",
    });

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBeGreaterThan(500);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");

    const pdfDoc = await PDFDocument.load(bytes);
    expect(pdfDoc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(pdfDoc.getTitle()).toContain("Termo de Recebimento Provisório");
  });

  it("gera buffer Uint8Array válido com título e metadados para Termo Definitivo (Art. 140)", async () => {
    const bytes = await gerarPdfTermoRecebimentoBytes(buildSamplePayload("definitivo"), {
      tenantId: "tenant-1",
      tenantName: "Fundo Municipal de Saúde de Oriximiná",
    });

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");

    const pdfDoc = await PDFDocument.load(bytes);
    expect(pdfDoc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(pdfDoc.getTitle()).toContain("Termo de Recebimento Definitivo");
  });
});
